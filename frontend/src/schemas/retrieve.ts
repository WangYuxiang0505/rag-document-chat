import { z } from 'zod'

/** 与 backend/src/schemas/retrieve.ts 对齐。响应里没有模型回答。 */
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
  modelCalled: z.boolean(),
  modelError: z.string().min(1).optional(),
})

export type RetrieveHit = z.infer<typeof retrieveHitSchema>
export type RetrieveResponse = z.infer<typeof retrieveResponseSchema>
