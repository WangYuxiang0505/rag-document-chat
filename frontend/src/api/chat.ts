import type { ZodType } from 'zod'
import { sseChunkSchema, sseDoneSchema, sseErrorSchema, sseSourcesSchema, type SseSource } from '../schemas/sse'
import { readSse } from '../utils/sse'
import { apiUrl, readErrorMessage } from './http'
import { sessionHeaders } from './session'

export interface ChatStreamHandlers {
  onSources: (hits: SseSource[]) => void
  onChunk: (text: string) => void
  onDone: () => void
  onServerError: (message: string) => void
}

/**
 * 提问走 SSE。sources 是引用切片，chunk 是模型增量。
 * 检索还没开始推流时，失败是普通 JSON，这里直接抛给页面。
 */
export async function startChatStream(
  sessionId: string,
  question: string,
  handlers: ChatStreamHandlers,
  signal: AbortSignal,
): Promise<void> {
  const headers = sessionHeaders(sessionId)
  headers.set('Content-Type', 'application/json')
  headers.set('Accept', 'text/event-stream')
  const response = await fetch(apiUrl('/api/chat'), {
    method: 'POST',
    headers,
    body: JSON.stringify({ question }),
    signal,
  })

  const contentType = response.headers.get('content-type') ?? ''
  if (!response.ok || !contentType.includes('text/event-stream')) {
    throw new Error(await readErrorMessage(response))
  }

  let finished = false
  await readSse(
    response,
    (event) => {
      if (event.event === 'sources') {
        handlers.onSources(readPayload(sseSourcesSchema, event.data).hits)
        return
      }
      if (event.event === 'chunk') {
        handlers.onChunk(readPayload(sseChunkSchema, event.data).text)
        return
      }
      if (event.event === 'done') {
        readPayload(sseDoneSchema, event.data)
        finished = true
        handlers.onDone()
        return
      }
      if (event.event === 'error') {
        finished = true
        handlers.onServerError(readPayload(sseErrorSchema, event.data).message)
      }
    },
    signal,
  )

  if (!finished && !signal.aborted) {
    throw new Error('连接已断开，未收到结束标记')
  }
}

function readPayload<T>(schema: ZodType<T>, raw: string): T {
  let json: unknown
  try {
    json = JSON.parse(raw)
  } catch {
    throw new Error('流数据不是合法 JSON')
  }
  const parsed = schema.safeParse(json)
  if (!parsed.success) {
    throw new Error('流数据不符合约定')
  }
  return parsed.data
}
