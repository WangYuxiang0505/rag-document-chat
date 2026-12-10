import { z } from 'zod'

/** 删除会话的结果。向量和磁盘文件一并清掉，所以只返回删了多少个文档。 */
export const deleteSessionResponseSchema = z.object({
  sessionId: z.string().uuid(),
  deletedFiles: z.number().int().nonnegative(),
})

export type DeleteSessionResponse = z.infer<typeof deleteSessionResponseSchema>
