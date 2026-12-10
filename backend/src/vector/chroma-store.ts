import {
  ChromaClient,
  registerEmbeddingFunction,
  type Collection,
  type EmbeddingFunction,
  type Where,
} from 'chromadb'
import { z } from 'zod'
import { getConfig } from '../config.js'
import type { RetrieveHit } from '../schemas/retrieve.js'
import { AppError } from '../utils/app-error.js'
import type { TextChunk } from '../utils/chunk-text.js'

const COLLECTION_NAME = 'rag_chunks'

/**
 * 向量在调用 Chroma 之前已经由通义 / 豆包算好。
 * 做成可注册的 embedding function，是为了让客户端不要去加载默认的本地模型。
 * 只声明 cosine，和下面集合的 hnsw:space 保持一致。
 */
class ExternalEmbedding implements EmbeddingFunction {
  readonly name = 'external-api'

  generate(): Promise<number[][]> {
    return Promise.reject(new Error('向量由 Embedding 接口预先算好'))
  }

  getConfig(): Record<string, never> {
    return {}
  }

  static buildFromConfig(): EmbeddingFunction {
    return new ExternalEmbedding()
  }

  defaultSpace(): 'cosine' {
    return 'cosine'
  }

  supportedSpaces(): Array<'cosine'> {
    return ['cosine']
  }
}

registerEmbeddingFunction('external-api', ExternalEmbedding)

const externalEmbedding = new ExternalEmbedding()

export interface StoredChunk {
  documentId: string
  sessionId: string
  chunk: TextChunk
  embedding: number[]
}

let collectionPromise: Promise<Collection> | undefined

export async function upsertDocumentChunks(rows: StoredChunk[]): Promise<void> {
  if (rows.length === 0) return
  const collection = await getCollection()
  await collection.upsert({
    ids: rows.map((row) => chunkId(row.documentId, row.chunk.index)),
    embeddings: rows.map((row) => row.embedding),
    documents: rows.map((row) => row.chunk.text),
    metadatas: rows.map((row) => ({
      documentId: row.documentId,
      sessionId: row.sessionId,
      chunkIndex: row.chunk.index,
      start: row.chunk.start,
      end: row.chunk.end,
    })),
  })
}

/**
 * 按文档 ID 删掉该文档的全部分片。
 * 分片 ID 都带这个文档 ID，metadata.documentId 再做一次过滤，避免误删别的文档。
 */
export async function deleteDocumentChunks(documentId: string): Promise<number> {
  const collection = await getCollection()
  const result = await collection.delete({ where: { documentId } })
  return typeof result === 'object' && result !== null && 'deleted' in result && typeof result.deleted === 'number'
    ? result.deleted
    : 0
}

const chunkMetadataSchema = z.object({
  documentId: z.string().uuid(),
  sessionId: z.string().uuid(),
  chunkIndex: z.number().int().nonnegative(),
  start: z.number().int().nonnegative(),
  end: z.number().int().nonnegative(),
})

export interface SimilarQuery {
  embedding: number[]
  /** 只检索这个会话写进去的切片，避免演示时串到别的浏览器。 */
  sessionId: string
  topK: number
  documentId?: string
}

/**
 * 用问题向量取 top-k。距离沿用 Chroma 的 cosine distance，越小越近。
 * 会话条件是必须的；传了文档 ID 再收窄到那一篇。
 */
export async function querySimilarChunks(query: SimilarQuery): Promise<RetrieveHit[]> {
  const collection = await getCollection()
  const where: Where = query.documentId
    ? { $and: [{ sessionId: query.sessionId }, { documentId: query.documentId }] }
    : { sessionId: query.sessionId }

  let result: Awaited<ReturnType<Collection['query']>>
  try {
    result = await collection.query({
      queryEmbeddings: [query.embedding],
      nResults: query.topK,
      where,
      include: ['documents', 'metadatas', 'distances'],
    })
  } catch (error) {
    const detail = error instanceof Error ? error.message : '向量检索失败'
    throw new AppError(503, `向量检索失败：${detail}`)
  }

  const ids = result.ids[0] ?? []
  const documents = result.documents?.[0] ?? []
  const metadatas = result.metadatas?.[0] ?? []
  const distances = result.distances?.[0] ?? []
  const hits: RetrieveHit[] = []

  for (let index = 0; index < ids.length; index += 1) {
    const text = documents[index]
    const metadata = chunkMetadataSchema.safeParse(metadatas[index])
    const distance = distances[index]
    if (typeof text !== 'string' || !metadata.success || typeof distance !== 'number') {
      throw new AppError(502, '检索结果缺少原文或文档 ID')
    }
    hits.push({
      documentId: metadata.data.documentId,
      chunkIndex: metadata.data.chunkIndex,
      start: metadata.data.start,
      end: metadata.data.end,
      text,
      distance,
    })
  }

  return hits
}

export async function countDocumentChunks(documentId: string): Promise<number> {
  const collection = await getCollection()
  const existing = await collection.get({ where: { documentId } })
  return existing.ids.length
}

async function getCollection(): Promise<Collection> {
  collectionPromise ??= openCollection()
  return collectionPromise.catch((error: unknown) => {
    collectionPromise = undefined
    throw error
  })
}

async function openCollection(): Promise<Collection> {
  const { chromaPort, embeddingDimensions } = getConfig()
  const client = new ChromaClient({ host: '127.0.0.1', port: chromaPort })
  const collection = await client.getOrCreateCollection({
    name: COLLECTION_NAME,
    embeddingFunction: externalEmbedding,
    metadata: {
      'hnsw:space': 'cosine',
      embeddingDimensions,
    },
  })

  const stored = collection.metadata?.embeddingDimensions
  if (typeof stored === 'number' && stored !== embeddingDimensions) {
    throw new AppError(
      409,
      `Chroma 集合维度是 ${stored}，当前配置是 ${embeddingDimensions}。请换回原来的模型，或删掉 backend/data/chroma 后重启。`,
    )
  }
  return collection
}

function chunkId(documentId: string, index: number): string {
  return `${documentId}:${index}`
}
