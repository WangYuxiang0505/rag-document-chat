import { z } from 'zod'
import type { AppConfig } from '../config.js'
import { AppError } from '../utils/app-error.js'
import { withRetry } from '../utils/retry.js'

const embeddingResponseSchema = z.object({
  data: z.array(
    z.object({
      index: z.number().int().nonnegative(),
      embedding: z.array(z.number()),
    }),
  ),
})

export interface EmbeddingClient {
  readonly provider: 'qwen' | 'doubao'
  readonly dimensions: number
  /** signal 用来在客户端断开或整段超时时停掉还没回来的请求。 */
  embed(texts: string[], signal?: AbortSignal): Promise<number[][]>
}

/**
 * 按环境变量选出向量接口。没配对应的 Key 时返回 undefined，调用方仍可以先把切片写入 SQLite。
 */
export function createEmbeddingClient(config: AppConfig): EmbeddingClient | undefined {
  if (config.embeddingProvider === 'qwen') {
    if (!config.qwenApiKey) return undefined
    return new HttpEmbeddingClient({
      provider: 'qwen',
      apiKey: config.qwenApiKey,
      url: `${trimSlash(config.qwenEmbeddingBaseUrl)}/embeddings`,
      model: config.qwenEmbeddingModel,
      dimensions: config.embeddingDimensions,
      sendDimensions: true,
      batchSize: 10,
      timeoutMs: config.embeddingTimeoutMs,
    })
  }

  if (!config.doubaoApiKey) return undefined
  return new HttpEmbeddingClient({
    provider: 'doubao',
    apiKey: config.doubaoApiKey,
    url: `${trimSlash(config.doubaoEmbeddingBaseUrl)}/embeddings`,
    model: config.doubaoEmbeddingModel,
    dimensions: config.embeddingDimensions,
    // 豆包文本向量接口不接收 dimensions，维度由模型决定，返回后再核对。
    sendDimensions: false,
    batchSize: 4,
    timeoutMs: config.embeddingTimeoutMs,
  })
}

interface HttpEmbeddingOptions {
  provider: 'qwen' | 'doubao'
  apiKey: string
  url: string
  model: string
  dimensions: number
  sendDimensions: boolean
  batchSize: number
  timeoutMs: number
}

class HttpEmbeddingClient implements EmbeddingClient {
  readonly provider: 'qwen' | 'doubao'
  readonly dimensions: number
  private readonly options: HttpEmbeddingOptions

  constructor(options: HttpEmbeddingOptions) {
    this.provider = options.provider
    this.dimensions = options.dimensions
    this.options = options
  }

  /**
   * 按供应商的单次条数上限分批请求，再用 index 把结果排回原顺序。
   * 只重试 429 和 503。密钥错误重试没有意义。
   */
  async embed(texts: string[], signal?: AbortSignal): Promise<number[][]> {
    if (texts.length === 0) return []
    const vectors: number[][] = []
    for (let offset = 0; offset < texts.length; offset += this.options.batchSize) {
      throwIfAborted(signal)
      const batch = texts.slice(offset, offset + this.options.batchSize)
      const part = await withRetry(() => this.embedBatch(batch, signal), {
        retries: 2,
        delayMs: 400,
        shouldRetry: (error) => error instanceof AppError && (error.status === 429 || error.status === 503),
      })
      vectors.push(...part)
    }
    return vectors
  }

  private async embedBatch(texts: string[], signal?: AbortSignal): Promise<number[][]> {
    const body: Record<string, unknown> = {
      model: this.options.model,
      input: texts,
      encoding_format: 'float',
    }
    if (this.options.sendDimensions) {
      body.dimensions = this.options.dimensions
    }

    let response: Response
    try {
      response = await fetch(this.options.url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.options.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
        signal: combineSignal(signal, this.options.timeoutMs),
      })
    } catch (error) {
      throwIfAborted(signal)
      if (error instanceof Error && error.name === 'TimeoutError') {
        throw new AppError(504, 'Embedding 请求超时')
      }
      throw new AppError(503, 'Embedding 服务连不上')
    }

    if (!response.ok) {
      throw new AppError(providerStatus(response.status), await readProviderError(response))
    }

    const json: unknown = await response.json()
    const parsed = embeddingResponseSchema.safeParse(json)
    if (!parsed.success) {
      throw new AppError(502, 'Embedding 响应不符合约定')
    }

    const ordered = [...parsed.data.data].sort((a, b) => a.index - b.index)
    if (ordered.length !== texts.length) {
      throw new AppError(502, 'Embedding 返回条数和输入不一致')
    }

    return ordered.map((item) => {
      if (item.embedding.length !== this.options.dimensions) {
        throw new AppError(
          502,
          `模型返回 ${item.embedding.length} 维，当前配置是 ${this.options.dimensions} 维`,
        )
      }
      return item.embedding
    })
  }
}

/** 429、503 留给重试；401 直接失败，避免把无效密钥打满。 */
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
  return `Embedding 请求失败（${response.status}）`
}

function trimSlash(url: string): string {
  return url.replace(/\/$/, '')
}

/** 外部的断开/超时和单次请求超时同时生效。没传外部信号时只保留原来的超时。 */
function combineSignal(signal: AbortSignal | undefined, timeoutMs: number): AbortSignal {
  const timeout = AbortSignal.timeout(timeoutMs)
  return signal ? AbortSignal.any([signal, timeout]) : timeout
}

/**
 * 调用方的 AbortSignal 已经响了，就不要再包成「服务连不上」。
 * reason 为 timeout 时是我们自己的计时器，要给页面一句超时，而不是当成用户点了停止。
 */
function throwIfAborted(signal: AbortSignal | undefined): void {
  if (!signal?.aborted) return
  if (signal.reason === 'timeout') throw new AppError(504, '流式输出超时')
  const error = new Error('客户端断开')
  error.name = 'AbortError'
  throw error
}
