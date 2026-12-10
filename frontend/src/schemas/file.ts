import { z } from 'zod'

/** 与 backend/src/schemas/file.ts 对齐。抽公共包留到接口稳定之后。 */
export const fileSummarySchema = z.object({
  id: z.string().uuid(),
  originalName: z.string().min(1),
  extension: z.enum(['txt', 'md', 'pdf']),
  sizeBytes: z.number().int().nonnegative(),
  charCount: z.number().int().nonnegative(),
  createdAt: z.string().datetime(),
})

export type FileSummary = z.infer<typeof fileSummarySchema>

export const vectorStatusSchema = z.object({
  indexed: z.boolean(),
  chunkCount: z.number().int().nonnegative(),
  indexError: z.string().min(1).optional(),
})

export const uploadFileResponseSchema = fileSummarySchema
  .extend({
    sessionId: z.string().uuid(),
    mimeType: z.string().min(1),
    preview: z.string().min(1),
  })
  .merge(vectorStatusSchema)

export const vectorIndexResponseSchema = z
  .object({
    fileId: z.string().uuid(),
  })
  .merge(vectorStatusSchema)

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
