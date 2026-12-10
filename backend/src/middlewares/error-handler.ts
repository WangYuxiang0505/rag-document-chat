import type { ErrorRequestHandler } from 'express'
import multer from 'multer'
import { ZodError } from 'zod'
import { getConfig } from '../config.js'
import { errorBodySchema } from '../schemas/error.js'
import { AppError } from '../utils/app-error.js'
import { logger } from '../utils/logger.js'

/**
 * 兜底错误处理。
 * 头已经发出去（多半是 SSE）时不能再改成 JSON，只能结束连接。
 * AppError / 校验失败把说明返回给页面；其它异常只记日志，对外是笼统的 500。
 */
export const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  const resolved = resolveError(error)

  if (resolved.status >= 500) {
    const stack = error instanceof Error ? error.stack ?? error.message : '未知错误'
    logger.error('http', stack)
  } else {
    logger.info('http', `${resolved.status} ${resolved.message}`)
  }

  if (res.headersSent) {
    if (!res.writableEnded) res.end()
    return
  }

  res.status(resolved.status).json(errorBodySchema.parse({ message: resolved.message }))
}

function resolveError(error: unknown): { status: number; message: string } {
  if (error instanceof AppError) {
    return { status: error.status, message: error.message }
  }

  if (error instanceof multer.MulterError) {
    if (error.code === 'LIMIT_FILE_SIZE') {
      return { status: 400, message: `文件不能超过 ${formatBytes(getConfig().maxUploadBytes)}` }
    }
    return { status: 400, message: '请使用 file 字段上传一个文件' }
  }

  if (error instanceof ZodError) {
    return { status: 400, message: '数据校验失败' }
  }

  // body-parser 解析失败时是带 status 的 SyntaxError，这是客户端把 JSON 写坏了。
  if (error instanceof SyntaxError && 'status' in error && error.status === 400) {
    return { status: 400, message: '请求体不是合法的 JSON' }
  }

  return { status: 500, message: '服务器内部错误' }
}

function formatBytes(bytes: number): string {
  const mb = bytes / (1024 * 1024)
  if (mb >= 1) {
    return `${Number.isInteger(mb) ? String(mb) : mb.toFixed(1)}MB`
  }
  return `${Math.ceil(bytes / 1024)}KB`
}
