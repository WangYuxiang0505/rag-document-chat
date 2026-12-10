import { getConfig } from '../config.js'
import { createChatClient } from '../llm/chat-client.js'
import type { RetrieveRequest } from '../schemas/retrieve.js'
import { sseSourcesSchema, type SseSource } from '../schemas/sse.js'
import { AppError } from '../utils/app-error.js'
import { logger } from '../utils/logger.js'
import { getOwnedFileName } from './file.service.js'
import { prepareRagContext } from './retrieve.service.js'

export interface StreamRagOptions {
  signal: AbortSignal
  /** 文字开始之前把引用切片交给路由，由路由写成 SSE。 */
  onSources: (hits: SseSource[]) => void
  onText: (text: string) => void
}

/**
 * 检索之后把提示词流式发给模型。
 * 服务层不碰 Response。断线和超时都靠 signal，模型连接会一起停。
 */
export async function streamRagAnswer(sessionId: string, input: RetrieveRequest, options: StreamRagOptions): Promise<void> {
  const chatClient = createChatClient(getConfig())
  if (!chatClient) {
    const keyName = getConfig().embeddingProvider === 'qwen' ? 'QWEN_API_KEY' : 'DOUBAO_API_KEY'
    throw new AppError(503, `未配置 ${keyName}，还不能检索和调用模型`)
  }

  const prepared = await prepareRagContext(sessionId, input, options.signal)
  const sources = await citeSources(sessionId, prepared.hits)
  logger.info(
    'chat',
    [
      `session=${sessionId} topK=${prepared.topK} hits=${sources.length}`,
      ...sources.map((hit) => `  ${hit.originalName} 片段 ${hit.chunkIndex} distance=${hit.distance.toFixed(4)}`),
      'RAG 提示词：',
      prepared.prompt,
    ].join('\n'),
  )

  if (options.signal.aborted) {
    if (options.signal.reason === 'timeout') throw new AppError(504, '流式输出超时')
    const aborted = new Error('客户端断开')
    aborted.name = 'AbortError'
    throw aborted
  }

  options.onSources(sources)
  const answer = await chatClient.stream(prepared.prompt, options.onText, options.signal)
  logger.info(
    'chat',
    `模型输出已通过 SSE 推送。provider=${chatClient.provider} model=${chatClient.model}\n${answer}`,
  )
}

/** 同一个文档的多段切片只查一次文件名。查不到就标成未知文档，不让引用块缺字段。 */
async function citeSources(sessionId: string, hits: Awaited<ReturnType<typeof prepareRagContext>>['hits']): Promise<SseSource[]> {
  const names = new Map<string, string>()
  for (const hit of hits) {
    if (names.has(hit.documentId)) continue
    names.set(hit.documentId, (await getOwnedFileName(sessionId, hit.documentId)) ?? '未知文档')
  }
  return sseSourcesSchema.parse({
    hits: hits.map((hit) => ({
      ...hit,
      originalName: names.get(hit.documentId) ?? '未知文档',
    })),
  }).hits
}
