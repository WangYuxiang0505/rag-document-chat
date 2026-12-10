import { z } from 'zod'
import { apiUrl, readErrorMessage } from './http'
import { sessionHeaders } from './session'

const deleteSessionResponseSchema = z.object({
  sessionId: z.string().uuid(),
  deletedFiles: z.number().int().nonnegative(),
})

/** 删除这个会话在服务端的文档和向量。页面上的对话记录由 Pinia 自己清。 */
export async function deleteSession(sessionId: string, signal?: AbortSignal): Promise<void> {
  const response = await fetch(apiUrl(`/api/sessions/${sessionId}`), {
    method: 'DELETE',
    headers: sessionHeaders(sessionId),
    signal,
  })
  if (!response.ok) {
    throw new Error(await readErrorMessage(response))
  }
  const body: unknown = await response.json()
  const parsed = deleteSessionResponseSchema.safeParse(body)
  if (!parsed.success) {
    throw new Error('删除会话响应不符合约定')
  }
}
