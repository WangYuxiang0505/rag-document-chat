import { healthResponseSchema, type HealthResponse } from '../schemas/health'
import { apiUrl, readErrorMessage } from './http'

/**
 * 检查后端是否存活。signal 用来加超时，避免后端没启动时按钮一直转。
 */
export async function checkHealth(signal: AbortSignal): Promise<HealthResponse> {
  const response = await fetch(apiUrl('/api/health'), { signal })
  if (!response.ok) {
    throw new Error(await readErrorMessage(response))
  }
  const body: unknown = await response.json()
  const parsed = healthResponseSchema.safeParse(body)
  if (!parsed.success) {
    throw new Error('健康检查响应不符合约定')
  }
  return parsed.data
}
