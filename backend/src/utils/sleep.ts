/**
 * 可中断的等待。
 * signal 触发时立刻结束，不往外抛，调用方在下一轮自己看 signal.aborted。
 * SSE 循环用这种方式停下来，避免把「用户断开」记成一次失败。
 */
export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve()
      return
    }

    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)

    const onAbort = (): void => {
      clearTimeout(timer)
      resolve()
    }

    signal?.addEventListener('abort', onAbort, { once: true })
  })
}
