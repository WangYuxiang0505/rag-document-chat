import { z } from 'zod'

/** 接口失败时的 JSON 体。前端用同一形状读取 message。 */
export const errorBodySchema = z.object({
  message: z.string().min(1),
})

export type ErrorBody = z.infer<typeof errorBodySchema>
