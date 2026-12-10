import { z } from 'zod'

/** 与 backend/src/schemas/health.ts 对齐。 */
export const healthResponseSchema = z.object({
  ok: z.literal(true),
  service: z.string().min(1),
  now: z.string().datetime(),
})

export type HealthResponse = z.infer<typeof healthResponseSchema>
