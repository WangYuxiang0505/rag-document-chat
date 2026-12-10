import { getConfig } from '../config.js'
import { getDatabase, withSqliteRetry } from '../db/database.js'
import {
  vectorDeleteResponseSchema,
  vectorIndexResponseSchema,
  type VectorDeleteResponse,
  type VectorIndexResponse,
} from '../schemas/file.js'
import { createEmbeddingClient } from '../llm/embedding-client.js'
import { AppError } from '../utils/app-error.js'
import { chunkText } from '../utils/chunk-text.js'
import { logger } from '../utils/logger.js'
import { assertFileOwned, getOwnedFileText } from './file.service.js'
import { countDocumentChunks, deleteDocumentChunks, upsertDocumentChunks } from '../vector/chroma-store.js'

/**
 * 用全文重新切片，写入 SQLite，再调用 embedding 写入 Chroma。
 * 同一文档的切片 metadata.documentId 都是这个文件 ID。
 * 没配密钥时只保留切片，indexed 为 false，方便之后补跑。
 */
export async function indexFileVectors(sessionId: string, fileId: string): Promise<VectorIndexResponse> {
  const text = await getOwnedFileText(sessionId, fileId)
  const { chunkSize, chunkOverlap } = getConfig()
  const chunks = chunkText(text, chunkSize, chunkOverlap)
  if (chunks.length === 0) {
    return vectorIndexResponseSchema.parse({
      fileId,
      indexed: false,
      chunkCount: 0,
      indexError: '没有可分块的文本',
    })
  }

  await withSqliteRetry(() => replaceChunkRows(fileId, chunks))

  const client = createEmbeddingClient(getConfig())
  if (!client) {
    const keyName = getConfig().embeddingProvider === 'qwen' ? 'QWEN_API_KEY' : 'DOUBAO_API_KEY'
    return vectorIndexResponseSchema.parse({
      fileId,
      indexed: false,
      chunkCount: chunks.length,
      indexError: `未配置 ${keyName}，切片已写入 SQLite，向量尚未生成`,
    })
  }

  try {
    await deleteDocumentChunks(fileId)
    const embeddings = await client.embed(chunks.map((chunk) => chunk.text))
    if (embeddings.length !== chunks.length) {
      throw new AppError(502, 'Embedding 返回条数和切片不一致')
    }
    await upsertDocumentChunks(
      chunks.map((chunk, index) => {
        const embedding = embeddings[index]
        if (!embedding) throw new AppError(502, 'Embedding 返回缺少对应切片')
        return {
          documentId: fileId,
          sessionId,
          chunk,
          embedding,
        }
      }),
    )
    logger.info('vector', `${fileId} 写入 ${chunks.length} 条向量`)
    return vectorIndexResponseSchema.parse({
      fileId,
      indexed: true,
      chunkCount: chunks.length,
    })
  } catch (error) {
    await deleteDocumentChunks(fileId).catch(() => {
      // 写入失败后的清理再失败时，保留原来的错误给调用方。
    })
    const message = error instanceof AppError ? error.message : '向量写入失败'
    logger.error('vector', `${fileId} ${message}`)
    return vectorIndexResponseSchema.parse({
      fileId,
      indexed: false,
      chunkCount: chunks.length,
      indexError: message,
    })
  }
}

/**
 * 只删 Chroma 里的向量，SQLite 里的切片保留。
 * 会话对不上时按文件不存在处理。
 */
export async function deleteFileVectors(sessionId: string, fileId: string): Promise<VectorDeleteResponse> {
  await assertFileOwned(sessionId, fileId)
  const deletedCount = await deleteDocumentChunks(fileId)
  logger.info('vector', `${fileId} 删除 ${deletedCount} 条向量`)
  return vectorDeleteResponseSchema.parse({ fileId, deletedCount })
}

/** 给文件详情用：切片数看 SQLite，是否已向量化看 Chroma。 */
export async function describeFileVectors(
  sessionId: string,
  fileId: string,
): Promise<{ indexed: boolean; chunkCount: number }> {
  await assertFileOwned(sessionId, fileId)
  const chunkCount = await withSqliteRetry(() => countChunkRows(fileId))
  try {
    const vectorCount = await countDocumentChunks(fileId)
    return { indexed: vectorCount > 0, chunkCount }
  } catch (error) {
    const message = error instanceof Error ? error.message : '读取向量失败'
    logger.error('vector', message)
    return { indexed: false, chunkCount }
  }
}

function countChunkRows(fileId: string): number {
  const row = getDatabase().prepare('SELECT COUNT(*) AS total FROM chunks WHERE file_id = ?').get(fileId)
  const parsed = typeof row === 'object' && row !== null && 'total' in row ? Number(row.total) : 0
  return Number.isFinite(parsed) ? parsed : 0
}

function replaceChunkRows(fileId: string, chunks: ReturnType<typeof chunkText>): void {
  const db = getDatabase()
  const now = new Date().toISOString()
  const insert = db.prepare(
    `INSERT INTO chunks (id, file_id, chunk_index, start_offset, end_offset, content, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  )
  db.exec('BEGIN IMMEDIATE')
  try {
    db.prepare('DELETE FROM chunks WHERE file_id = ?').run(fileId)
    for (const chunk of chunks) {
      insert.run(`${fileId}:${chunk.index}`, fileId, chunk.index, chunk.start, chunk.end, chunk.text, now)
    }
    db.exec('COMMIT')
  } catch (error) {
    try {
      db.exec('ROLLBACK')
    } catch {
      // 事务没开始时回滚会再抛一次，留下原来的错误。
    }
    throw error
  }
}
