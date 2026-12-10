import { sleep } from './sleep.js'

export interface RetryOptions {
  /** 失败后最多再试几次，不含第一次。 */
  retries: number
  /** 两次尝试之间的等待。 */
  delayMs: number
  signal?: AbortSignal
  /**
   * 返回 false 时立刻失败。
   * SQLite 只对 database is locked 重试；解析失败、参数错误不能靠重试变好。
   */
  shouldRetry?: (error: unknown) => boolean
}

/**
 * 对可能瞬时失败的异步操作做有限次重试。
 * 整段可以重做的调用才用它，例如抢到 SQLite 写锁。
 * 已经开始往外推的 SSE 不要套它，否则前半段回答会再打一遍。
 */
export async function withRetry<T>(
  task: (attempt: number) => Promise<T>,
  options: RetryOptions,
): Promise<T> {
  let lastError: unknown
  const attempts = options.retries + 1

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    if (options.signal?.aborted) {
      throw abortedError(options.signal)
    }

    try {
      return await task(attempt)
    } catch (error) {
      lastError = error
      const retryable = options.shouldRetry?.(error) ?? true
      const hasNext = retryable && attempt < attempts
      if (!hasNext) break
      await sleep(options.delayMs, options.signal)
    }
  }

  throw lastError instanceof Error ? lastError : new Error('重试后仍然失败')
}

/** AbortSignal.reason 不一定是 Error，收成统一的异常方便上层判断。 */
function abortedError(signal: AbortSignal): Error {
  if (signal.reason instanceof Error) return signal.reason
  return new Error('操作已取消')
}
