import type { RequestHandler } from 'express'
import multer from 'multer'
import { getConfig } from '../config.js'

let cached: RequestHandler | undefined

/**
 * 只收字段名 file 的一个文件，先放内存里。
 * 大小上限来自环境变量；超出后 multer 抛错，错误中间件把它收成 400。
 */
export function uploadSingleFile(): RequestHandler {
  cached ??= multer({
    storage: multer.memoryStorage(),
    // 浏览器和 Node 的 FormData 都按 UTF-8 写文件名，但请求头里通常不声明字符集。
    // multer 默认按 latin1 解码，中文文件名会变成乱码。
    defParamCharset: 'utf8',
    limits: {
      files: 1,
      fileSize: getConfig().maxUploadBytes,
    },
  }).single('file')

  return cached
}
