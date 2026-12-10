export interface SseEvent {
  event: string
  data: string
}

/**
 * 从一段 SSE 文本里取出已经到齐的事件。
 * 最后一截可能还没遇到空行，原样返回，等下一块数据拼上再解析。
 */
export function drainSseBuffer(buffer: string): { rest: string; events: SseEvent[] } {
  const normalized = buffer.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  const parts = normalized.split('\n\n')
  const rest = parts.pop() ?? ''
  const events: SseEvent[] = []

  for (const part of parts) {
    const event = parseSseBlock(part)
    if (event) events.push(event)
  }

  return { rest, events }
}

/** 解析一个以空行结尾的 SSE 块。注释行（以 : 开头）忽略。 */
function parseSseBlock(block: string): SseEvent | undefined {
  let event = 'message'
  const dataLines: string[] = []

  for (const line of block.split('\n')) {
    if (!line || line.startsWith(':')) continue
    if (line.startsWith('event:')) {
      event = line.slice('event:'.length).trim()
      continue
    }
    if (line.startsWith('data:')) {
      // 规范允许 data: 后面有一个可选空格，只去掉这一个，避免破坏 JSON。
      dataLines.push(line.slice('data:'.length).replace(/^ /, ''))
    }
  }

  if (dataLines.length === 0) return undefined
  return { event, data: dataLines.join('\n') }
}

/**
 * 读取 fetch 返回的 SSE 流。
 * 不用 EventSource：它断线会自动重连，页面无法区分「用户点了停止」和「浏览器自己又连上」。
 * signal 中断时取消 reader，调用方据此显示已停止，而不是当成服务器错误。
 */
export async function readSse(
  response: Response,
  onEvent: (event: SseEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  const body = response.body
  if (!body) {
    throw new Error('响应里没有可读取的流')
  }

  const reader = body.getReader()
  const decoder = new TextDecoder('utf-8')
  let buffer = ''

  const onAbort = (): void => {
    reader.cancel().catch(() => {
      // 流已经结束时 cancel 会失败，忽略即可。
    })
  }
  signal.addEventListener('abort', onAbort)

  try {
    while (!signal.aborted) {
      const { value, done } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const drained = drainSseBuffer(buffer)
      buffer = drained.rest
      for (const event of drained.events) onEvent(event)
    }
  } finally {
    signal.removeEventListener('abort', onAbort)
    try {
      reader.releaseLock()
    } catch {
      // abort 路径上 cancel 已经释放过锁。
    }
  }
}
