import { z } from 'zod'
import { retrieveHitSchema } from './retrieve'

/** 与 backend/src/schemas/sse.ts 对齐，页面发出去之前先挡一层。 */
export const sseDemoQuerySchema = z.object({
  message: z
    .string()
    .trim()
    .max(200, '问题最长 200 个字符')
    .optional()
    .transform((value) => (value ? value : undefined)),
})

export type SseDemoQuery = z.infer<typeof sseDemoQuerySchema>

export const sseChunkSchema = z.object({
  text: z.string(),
})

export type SseChunk = z.infer<typeof sseChunkSchema>

export const sseDoneSchema = z.object({
  ok: z.literal(true),
})

export const sseErrorSchema = z.object({
  message: z.string().min(1),
})

export const sseSourceSchema = retrieveHitSchema.extend({
  originalName: z.string().min(1),
})

export const sseSourcesSchema = z.object({
  hits: z.array(sseSourceSchema),
})

export type SseSource = z.infer<typeof sseSourceSchema>
