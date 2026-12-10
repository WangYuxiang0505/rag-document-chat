/**
 * 调用方能看懂的失败，例如类型不对、文件是空的。
 * 中间件按 status 把 message 原样返回；没包进 AppError 的异常仍是 500，不把堆栈给浏览器。
 */
export class AppError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'AppError'
    this.status = status
  }
}
