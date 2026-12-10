import { AppError } from './app-error.js'

/**
 * 给一段异步工作加超时。
 * 到点后接口会失败；底层解析可能还在跑，但调用方不再等待，也不会把结果写入数据库。
 */
export async function withTimeout<T>(work: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new AppError(408, message)), ms)
  })

  try {
    return await Promise.race([work, timeout])
  } finally {
    if (timer) clearTimeout(timer)
  }
}
