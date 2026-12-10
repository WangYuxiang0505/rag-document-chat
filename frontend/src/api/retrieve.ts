import { retrieveResponseSchema, type RetrieveResponse } from '../schemas/retrieve'
import { apiUrl, readErrorMessage } from './http'
import { sessionHeaders } from './session'

export interface RetrieveInput {
  question: string
  topK?: number
  fileId?: string
}

/**
 * 用当前会话检索 top-k，并让后端把提示词发给模型。
 * 响应只有原文片段和提示词。模型回复在后端日志，不从这里读。
 */
export async function retrievePrompt(
  sessionId: string,
  input: RetrieveInput,
  signal?: AbortSignal,
): Promise<RetrieveResponse> {
  const headers = sessionHeaders(sessionId)
  headers.set('Content-Type', 'application/json')
  const response = await fetch(apiUrl('/api/retrieve'), {
    method: 'POST',
    headers,
    body: JSON.stringify(input),
    signal,
  })
  if (!response.ok) {
    throw new Error(await readErrorMessage(response))
  }
  const body: unknown = await response.json()
  const parsed = retrieveResponseSchema.safeParse(body)
  if (!parsed.success) {
    throw new Error('检索响应不符合约定')
  }
  return parsed.data
}
