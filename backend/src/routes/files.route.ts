import { randomUUID } from 'node:crypto'
import { Router } from 'express'
import { asyncHandler } from '../middlewares/async-handler.js'
import { uploadSingleFile } from '../middlewares/upload.js'
import { fileIdParamSchema, uploadFileResponseSchema } from '../schemas/file.js'
import { getSessionFile, listSessionFiles, saveUploadedFile } from '../services/file.service.js'
import { deleteFileVectors, describeFileVectors, indexFileVectors } from '../services/vector.service.js'
import { AppError } from '../utils/app-error.js'
import { readSessionHeader, requireSessionId } from '../utils/session.js'

export const filesRouter = Router()

/**
 * 当前会话的文件列表。第一次不带会话头时发一个新 ID，页面存下来即可。
 */
filesRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const sessionId = readSessionHeader(req.header('x-session-id')) ?? randomUUID()
    const body = await listSessionFiles(sessionId)
    res.json(body)
  }),
)

/**
 * 上传一个文档。字段名必须是 file。
 * 保存后立刻分块；配了密钥就会把向量写入 Chroma，否则只留下切片。
 */
filesRouter.post(
  '/',
  uploadSingleFile(),
  asyncHandler(async (req, res) => {
    if (!req.file) {
      throw new AppError(400, '请上传文件，字段名是 file')
    }

    const saved = await saveUploadedFile({
      sessionId: readSessionHeader(req.header('x-session-id')),
      originalName: req.file.originalname,
      mimeType: req.file.mimetype,
      data: req.file.buffer,
    })
    const status = await indexFileVectors(saved.sessionId, saved.id)
    res.status(201).json(uploadFileResponseSchema.parse({ ...saved, ...status }))
  }),
)

/**
 * 读取单个文件的元信息、预览和向量状态。必须带同一个会话头。
 */
filesRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const sessionId = requireSessionId(req.header('x-session-id'))
    const fileId = requireFileId(req.params)
    const file = await getSessionFile(sessionId, fileId)
    const status = await describeFileVectors(sessionId, fileId)
    res.json(uploadFileResponseSchema.parse({ ...file, ...status }))
  }),
)

/**
 * 按当前分块配置重新切片并写入向量。上传时没配密钥的话，配好后打这个接口即可。
 */
filesRouter.post(
  '/:id/vectors',
  asyncHandler(async (req, res) => {
    const status = await indexFileVectors(requireSessionId(req.header('x-session-id')), requireFileId(req.params))
    res.json(status)
  }),
)

/**
 * 按文档 ID 删除 Chroma 里的向量。SQLite 里的正文和切片还在。
 */
filesRouter.delete(
  '/:id/vectors',
  asyncHandler(async (req, res) => {
    const result = await deleteFileVectors(requireSessionId(req.header('x-session-id')), requireFileId(req.params))
    res.json(result)
  }),
)

function requireFileId(params: unknown): string {
  const parsed = fileIdParamSchema.safeParse(params)
  if (!parsed.success) {
    throw new AppError(400, parsed.error.issues[0]?.message ?? '文件 ID 不合法')
  }
  return parsed.data.id
}
