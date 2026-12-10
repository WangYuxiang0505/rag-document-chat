import { sleep } from '../utils/sleep.js'

export interface StreamDemoOptions {
  /** 页面上填的问题。空表示只测通道，不回声。 */
  message: string | undefined
  /** 每个字的间隔，来自环境变量，方便演示时调快慢。 */
  delayMs: number
  signal: AbortSignal
  onText: (text: string) => void
}

/**
 * 生成一段固定说明，并把用户刚输入的话带回去。
 * 还没接模型，用回声证明「页面上的字进了后端，又顺着 SSE 回来了」。
 */
function buildDemoText(message: string | undefined): string {
  const lead = '这是后端推出来的 SSE 测试流。'
  if (!message) {
    return `${lead}这次没有填写问题，只验证流式通道。`
  }
  return `${lead}收到问题「${message}」。正式回答会在接上检索和模型之后从这里流出。`
}

/**
 * 按字推送演示文本。
 * 每轮先看 signal：客户端断开或超时后立刻返回，不再往已关闭的连接上写。
 */
export async function streamDemoText(options: StreamDemoOptions): Promise<void> {
  const text = buildDemoText(options.message)

  for (const char of Array.from(text)) {
    if (options.signal.aborted) return
    options.onText(char)
    await sleep(options.delayMs, options.signal)
  }
}
