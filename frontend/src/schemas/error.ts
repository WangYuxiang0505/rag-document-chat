import { z } from 'zod'

/** 与 backend/src/schemas/error.ts 对齐。抽公共包留到接口变多之后。 */
export const errorBodySchema = z.object({
  message: z.string().min(1),
})

export type ErrorBody = z.infer<typeof errorBodySchema>
