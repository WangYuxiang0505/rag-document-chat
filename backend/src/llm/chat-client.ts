import { z } from 'zod'
import type { AppConfig } from '../config.js'
import { AppError } from '../utils/app-error.js'
import { withRetry } from '../utils/retry.js'

/** 非流式回复。调试检索仍走这条，问答接口改用下面的 delta。 */
/** 流式帧里 delta.content 可能缺席，例如只带 role 的第一包。 */
const chatDeltaSchema = z.object({
  choices: z
    .array(
      z.object({
        delta: z
          .object({
            content: z.string().nullable().optional(),
          })
          .optional(),
      }),
    )
    .optional(),
})

const chatResponseSchema = z.object({
  choices: z
    .array(
      z.object({
        message: z.object({
          content: z.string().nullable(),
        }),
      }),
    )
    .min(1),
})

export interface ChatClient {
  readonly provider: 'qwen' | 'doubao'
  readonly model: string
  complete(prompt: string): Promise<string>
  /**
   * 流式读取模型增量。onDelta 每到一段就回调，返回值是拼好的全文，只给日志用。
   * 已经开始往外吐字之后不再重试，避免同一段回答出现两遍。
   */
  stream(prompt: string, onDelta: (text: string) => void, signal: AbortSignal): Promise<string>
}

/**
 * 对话和向量用同一家供应商、同一把密钥。
 * 没配密钥时返回 undefined，检索接口会明确告诉调用方还不能问模型。
 */
export function createChatClient(config: AppConfig): ChatClient | undefined {
  if (config.embeddingProvider === 'qwen') {
    if (!config.qwenApiKey) return undefined
    return new HttpChatClient({
      provider: 'qwen',
      apiKey: config.qwenApiKey,
      url: `${trimSlash(config.qwenEmbeddingBaseUrl)}/chat/completions`,
      model: config.qwenChatModel,
      timeoutMs: config.chatTimeoutMs,
    })
  }

  if (!config.doubaoApiKey) return undefined
  return new HttpChatClient({
    provider: 'doubao',
    apiKey: config.doubaoApiKey,
    url: `${trimSlash(config.doubaoEmbeddingBaseUrl)}/chat/completions`,
    model: config.doubaoChatModel,
    timeoutMs: config.chatTimeoutMs,
  })
}

interface HttpChatOptions {
  provider: 'qwen' | 'doubao'
  apiKey: string
  url: string
  model: string
  timeoutMs: number
}

class HttpChatClient implements ChatClient {
  readonly provider: 'qwen' | 'doubao'
  readonly model: string
  private readonly options: HttpChatOptions

  constructor(options: HttpChatOptions) {
    this.provider = options.provider
    this.model = options.model
    this.options = options
  }

  /**
   * 把已经组装好的 RAG 提示词整段发给模型。
   * 只重试 429 和 503。401 重试只会把无效密钥再打一遍。
   */
  complete(prompt: string): Promise<string> {
    return withRetry(() => this.request(prompt), {
      retries: 2,
      delayMs: 400,
      shouldRetry: (error) => error instanceof AppError && (error.status === 429 || error.status === 503),
    })
  }

  async stream(prompt: string, onDelta: (text: string) => void, signal: AbortSignal): Promise<string> {
    const response = await withRetry(() => this.openStream(prompt, signal), {
      retries: 2,
      delayMs: 400,
      signal,
      shouldRetry: (error) => error instanceof AppError && (error.status === 429 || error.status === 503),
    })
    return this.readStream(response, onDelta, signal)
  }

  private async request(prompt: string): Promise<string> {
    let response: Response
    try {
      response = await fetch(this.options.url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.options.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: this.options.model,
          temperature: 0.2,
          messages: [{ role: 'user', content: prompt }],
        }),
        signal: AbortSignal.timeout(this.options.timeoutMs),
      })
    } catch (error) {
      if (error instanceof Error && error.name === 'TimeoutError') {
        throw new AppError(504, '大模型请求超时')
      }
      throw new AppError(503, '大模型服务连不上')
    }

    if (!response.ok) {
      throw new AppError(providerStatus(response.status), await readProviderError(response))
    }

    const json: unknown = await response.json()
    const parsed = chatResponseSchema.safeParse(json)
    if (!parsed.success) {
      throw new AppError(502, '大模型响应不符合约定')
    }

    return parsed.data.choices[0]?.message.content ?? ''
  }

  /** 只负责把连接打开。失败可以重试；读到增量之后不能再走这里。 */
  private async openStream(prompt: string, signal: AbortSignal): Promise<Response> {
    throwIfAborted(signal)
    let response: Response
    try {
      response = await fetch(this.options.url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.options.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: this.options.model,
          temperature: 0.2,
          stream: true,
          messages: [{ role: 'user', content: prompt }],
        }),
        signal,
      })
    } catch (error) {
      throwIfAborted(signal)
      if (error instanceof Error && error.name === 'TimeoutError') {
        throw new AppError(504, '大模型请求超时')
      }
      throw new AppError(503, '大模型服务连不上')
    }

    if (!response.ok) {
      throw new AppError(providerStatus(response.status), await readProviderError(response))
    }
    return response
  }

  /**
   * 解析供应商的 SSE。data: [DONE] 表示正常结束。
   * 每一帧都用 zod 看过，避免把非文本增量拼进回答。
   */
  private async readStream(response: Response, onDelta: (text: string) => void, signal: AbortSignal): Promise<string> {
    const reader = response.body?.getReader()
    if (!reader) throw new AppError(502, '大模型没有返回流')
    const decoder = new TextDecoder('utf-8')
    let buffer = ''
    let full = ''

    try {
      while (!signal.aborted) {
        const { value, done } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split('\n')
        buffer = lines.pop() ?? ''
        for (const line of lines) {
          const delta = takeDelta(line)
          if (delta === undefined) continue
          if (delta === null) return full
          if (!delta) continue
          full += delta
          onDelta(delta)
        }
      }
    } catch (error) {
      throwIfAborted(signal)
      throw error instanceof AppError ? error : new AppError(502, '大模型流读取失败')
    } finally {
      reader.cancel().catch(() => {
        // 流已经结束时取消会失败，忽略即可。
      })
    }

    throwIfAborted(signal)
    return full
  }
}

function providerStatus(status: number): number {
  if (status === 401 || status === 403) return 401
  if (status === 429) return 429
  if (status >= 500) return 503
  return 502
}

async function readProviderError(response: Response): Promise<string> {
  try {
    const body: unknown = await response.json()
    const parsed = z
      .object({
        message: z.string().optional(),
        error: z.object({ message: z.string().optional() }).optional(),
      })
      .safeParse(body)
    const message = parsed.success ? parsed.data.error?.message || parsed.data.message : undefined
    if (message) return message
  } catch {
    // 错误体不是 JSON 时用状态码。
  }
  return `大模型请求失败（${response.status}）`
}

function trimSlash(url: string): string {
  return url.replace(/\/$/, '')
}

/** 从一行供应商 SSE 里取出增量。null 表示 [DONE]，undefined 表示这行可以跳过。 */
function takeDelta(line: string): string | null | undefined {
  const trimmed = line.trim()
  if (!trimmed.startsWith('data:')) return undefined
  const data = trimmed.slice('data:'.length).trim()
  if (!data || data.startsWith(':')) return undefined
  if (data === '[DONE]') return null

  let json: unknown
  try {
    json = JSON.parse(data)
  } catch {
    throw new AppError(502, '大模型流不是合法 JSON')
  }
  const parsed = chatDeltaSchema.safeParse(json)
  if (!parsed.success) throw new AppError(502, '大模型流不符合约定')
  return parsed.data.choices?.[0]?.delta?.content ?? ''
}

function throwIfAborted(signal: AbortSignal): void {
  if (!signal.aborted) return
  if (signal.reason === 'timeout') throw new AppError(504, '流式输出超时')
  const error = new Error('客户端断开')
  error.name = 'AbortError'
  throw error
}
