import { z } from 'zod'

/** GET /api/health 的响应。ok 用字面量 true，避免把失败响应当成健康。 */
export const healthResponseSchema = z.object({
  ok: z.literal(true),
  service: z.string().min(1),
  now: z.string().datetime(),
})

export type HealthResponse = z.infer<typeof healthResponseSchema>
