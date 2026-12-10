import { z } from 'zod'

/** 检索入参。topK 不传就用配置里的默认值。fileId 用来把检索收窄到一个文档。 */
export const retrieveRequestSchema = z.object({
  question: z.string().trim().min(1, '请输入问题').max(500, '问题最长 500 字'),
  topK: z.number().int().min(1).max(8).optional(),
  fileId: z.string().uuid('文件 ID 不是合法的 UUID').optional(),
})

export type RetrieveRequest = z.infer<typeof retrieveRequestSchema>

/**
 * 返回给页面的是命中片段和组装好的提示词。
 * 故意没有模型回答字段：这一步只确认提示词，模型正文写在服务端日志里。
 */
export const retrieveHitSchema = z.object({
  documentId: z.string().uuid(),
  chunkIndex: z.number().int().nonnegative(),
  start: z.number().int().nonnegative(),
  end: z.number().int().nonnegative(),
  text: z.string(),
  distance: z.number(),
})

export const retrieveResponseSchema = z.object({
  question: z.string(),
  topK: z.number().int().positive(),
  prompt: z.string().min(1),
  hits: z.array(retrieveHitSchema),
  /** true 表示提示词已经发给模型，回复只在日志里。 */
  modelCalled: z.boolean(),
  modelError: z.string().min(1).optional(),
})

export type RetrieveHit = z.infer<typeof retrieveHitSchema>
export type RetrieveResponse = z.infer<typeof retrieveResponseSchema>
