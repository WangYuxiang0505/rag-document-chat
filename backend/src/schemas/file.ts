import { z } from 'zod'
import { documentExtensions } from '../utils/document-kind.js'

export const fileSummarySchema = z.object({
  id: z.string().uuid(),
  originalName: z.string().min(1),
  extension: z.enum(documentExtensions),
  sizeBytes: z.number().int().nonnegative(),
  charCount: z.number().int().nonnegative(),
  createdAt: z.string().datetime(),
})

export type FileSummary = z.infer<typeof fileSummarySchema>

/** 这一次有没有把切片写进 Chroma。没配密钥时 indexed 为 false，切片仍在 SQLite。 */
export const vectorStatusSchema = z.object({
  indexed: z.boolean(),
  chunkCount: z.number().int().nonnegative(),
  indexError: z.string().min(1).optional(),
})

export type VectorStatus = z.infer<typeof vectorStatusSchema>

/** 文件本身的元信息。向量状态由向量服务补上，避免解析层依赖 Chroma。 */
export const storedFileSchema = fileSummarySchema.extend({
  sessionId: z.string().uuid(),
  mimeType: z.string().min(1),
  preview: z.string().min(1),
})

export type StoredFile = z.infer<typeof storedFileSchema>

/** 上传成功和单文件查询共用。preview 只是正文开头，完整文本在库里。 */
export const uploadFileResponseSchema = storedFileSchema.merge(vectorStatusSchema)

export const vectorIndexResponseSchema = z.object({
  fileId: z.string().uuid(),
}).merge(vectorStatusSchema)

export type VectorIndexResponse = z.infer<typeof vectorIndexResponseSchema>

export const vectorDeleteResponseSchema = z.object({
  fileId: z.string().uuid(),
  deletedCount: z.number().int().nonnegative(),
})

export type VectorDeleteResponse = z.infer<typeof vectorDeleteResponseSchema>

export type UploadFileResponse = z.infer<typeof uploadFileResponseSchema>

export const fileListResponseSchema = z.object({
  sessionId: z.string().uuid(),
  files: z.array(fileSummarySchema),
})

export type FileListResponse = z.infer<typeof fileListResponseSchema>

export const fileIdParamSchema = z.object({
  id: z.string().uuid('文件 ID 不是合法的 UUID'),
})

/** 从 SQLite 读出的一行。字段名保持表结构，出接口前再改成驼峰。 */
export const fileRowSchema = z.object({
  id: z.string().uuid(),
  session_id: z.string().uuid(),
  original_name: z.string(),
  extension: z.enum(documentExtensions),
  mime_type: z.string(),
  size_bytes: z.coerce.number().int().nonnegative(),
  char_count: z.coerce.number().int().nonnegative(),
  text_content: z.string(),
  created_at: z.string().datetime(),
})

export const fileSummaryRowSchema = fileRowSchema.omit({ text_content: true, mime_type: true, session_id: true })
