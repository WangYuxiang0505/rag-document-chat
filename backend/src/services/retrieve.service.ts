import { getConfig } from '../config.js'
import { createChatClient } from '../llm/chat-client.js'
import { createEmbeddingClient } from '../llm/embedding-client.js'
import {
  retrieveResponseSchema,
  type RetrieveRequest,
  type RetrieveResponse,
} from '../schemas/retrieve.js'
import { AppError } from '../utils/app-error.js'
import { logger } from '../utils/logger.js'
import { buildRagPrompt } from '../utils/rag-prompt.js'
import { querySimilarChunks } from '../vector/chroma-store.js'
import { assertFileOwned } from './file.service.js'

export interface PreparedRag {
  question: string
  topK: number
  prompt: string
  hits: RetrieveResponse['hits']
}

/**
 * 提问 → 向量化 → 只在当前会话里取 top-k → 组装提示词。
 * 调试接口和流式问答共用这一步，避免两条链路的检索条件不一致。
 * signal 在客户端断开或整段超时时打断 embedding，避免白打一笔。
 */
export async function prepareRagContext(
  sessionId: string,
  input: RetrieveRequest,
  signal?: AbortSignal,
): Promise<PreparedRag> {
  const config = getConfig()
  const embeddingClient = createEmbeddingClient(config)
  if (!embeddingClient) {
    const keyName = config.embeddingProvider === 'qwen' ? 'QWEN_API_KEY' : 'DOUBAO_API_KEY'
    throw new AppError(503, `未配置 ${keyName}，还不能检索和调用模型`)
  }

  if (input.fileId) {
    await assertFileOwned(sessionId, input.fileId)
  }

  const topK = input.topK ?? config.retrieveTopK
  const vectors = await embeddingClient.embed([input.question], signal)
  const embedding = vectors[0]
  if (!embedding) {
    throw new AppError(502, '问题没有生成向量')
  }

  const hits = await querySimilarChunks({
    embedding,
    sessionId,
    topK,
    documentId: input.fileId,
  })
  const prompt = buildRagPrompt(input.question, hits)
  return { question: input.question, topK, prompt, hits }
}

/**
 * 调试用：把提示词发给模型，但响应里只留片段和提示词。模型正文写在日志里。
 */
export async function retrieveForPrompt(sessionId: string, input: RetrieveRequest): Promise<RetrieveResponse> {
  const chatClient = createChatClient(getConfig())
  if (!chatClient) {
    const keyName = getConfig().embeddingProvider === 'qwen' ? 'QWEN_API_KEY' : 'DOUBAO_API_KEY'
    throw new AppError(503, `未配置 ${keyName}，还不能检索和调用模型`)
  }

  const prepared = await prepareRagContext(sessionId, input)
  const { topK, prompt, hits } = prepared

  logger.info(
    'retrieve',
    [
      `session=${sessionId} topK=${topK} hits=${hits.length}`,
      ...hits.map(
        (hit) =>
          `  文档 ${hit.documentId} 片段 ${hit.chunkIndex} distance=${hit.distance.toFixed(4)} ${hit.start}-${hit.end}`,
      ),
      'RAG 提示词：',
      prompt,
    ].join('\n'),
  )

  let modelCalled = false
  let modelError: string | undefined
  try {
    const answer = await chatClient.complete(prompt)
    modelCalled = true
    // 回答留在日志，响应结构里没有这个字段，避免页面把调试结果当成正式回答。
    logger.info(
      'llm',
      `模型输出仅记日志，不返回给调用方。provider=${chatClient.provider} model=${chatClient.model}\n${answer}`,
    )
  } catch (error) {
    modelError = error instanceof AppError ? error.message : '大模型调用失败'
    logger.error('llm', `提示词已组装，但模型调用失败：${modelError}`)
  }

  return retrieveResponseSchema.parse({
    question: prepared.question,
    topK,
    prompt,
    hits,
    modelCalled,
    modelError,
  })
}
