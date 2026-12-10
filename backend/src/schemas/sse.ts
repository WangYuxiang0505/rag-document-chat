import { z } from 'zod'
import { retrieveHitSchema } from './retrieve.js'

/**
 * 演示接口的 query。
 * 空字符串当成没填，这样前端不传和传空白是同一条路径。
 */
export const sseDemoQuerySchema = z.object({
  message: z
    .string()
    .trim()
    .max(200, '问题最长 200 个字符')
    .optional()
    .transform((value) => (value ? value : undefined)),
})

export type SseDemoQuery = z.infer<typeof sseDemoQuerySchema>

/** 一个打字机片段。正式回答也会沿用这个事件，只是 text 改成模型吐出的增量。 */
export const sseChunkSchema = z.object({
  text: z.string(),
})

export type SseChunk = z.infer<typeof sseChunkSchema>

export const sseDoneSchema = z.object({
  ok: z.literal(true),
})

export type SseDone = z.infer<typeof sseDoneSchema>

export const sseErrorSchema = z.object({
  message: z.string().min(1),
})

/** 流式问答先推这一帧，页面可以在文字出来之前就把引用块画上。 */
export const sseSourceSchema = retrieveHitSchema.extend({
  originalName: z.string().min(1),
})

export const sseSourcesSchema = z.object({
  hits: z.array(sseSourceSchema),
})

export type SseSource = z.infer<typeof sseSourceSchema>

export type SseErrorEvent = z.infer<typeof sseErrorSchema>
