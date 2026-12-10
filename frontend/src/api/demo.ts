import type { ZodType } from 'zod'
import { sseChunkSchema, sseDoneSchema, sseErrorSchema } from '../schemas/sse'
import { readSse } from '../utils/sse'
import { apiUrl, readErrorMessage } from './http'

export interface DemoStreamHandlers {
  onChunk: (text: string) => void
  onDone: () => void
  /** 服务端在流里主动报告的失败，例如超时。连接层的断开由函数自己抛出。 */
  onServerError: (message: string) => void
}

/**
 * 请求演示 SSE，并把 chunk / done / error 事件交给页面。
 * 流结束却没有 done 或 error，视为中途断开。
 */
export async function startDemoStream(
  message: string | undefined,
  handlers: DemoStreamHandlers,
  signal: AbortSignal,
): Promise<void> {
  const params = new URLSearchParams()
  if (message) params.set('message', message)
  const query = params.toString()
  const response = await fetch(apiUrl(`/api/sse/demo${query ? `?${query}` : ''}`), {
    method: 'GET',
    headers: { Accept: 'text/event-stream' },
    signal,
  })

  if (!response.ok) {
    throw new Error(await readErrorMessage(response))
  }

  let finished = false
  await readSse(
    response,
    (event) => {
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

/**
 * 先解析 JSON，再用和后端一致的 zod 模式收口。
 * 模型或中间层一旦吐了脏数据，页面上显示约定错误，而不是把半截字符串拼进回答。
 */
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
