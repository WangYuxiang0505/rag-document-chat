import { errorBodySchema } from '../schemas/error'

/**
 * 拼请求地址。
 * VITE_API_BASE_URL 为空时是相对路径，开发环境由 Vite 代理到 127.0.0.1:3000。
 */
export function apiUrl(path: string): string {
  const configured = import.meta.env.VITE_API_BASE_URL ?? ''
  const base = configured.replace(/\/$/, '')
  return `${base}${path}`
}

/**
 * 读取失败响应里的 message。
 * 体不是 JSON 时退回状态码，避免把代理的 HTML 错误页直接显示出来。
 */
export async function readErrorMessage(response: Response): Promise<string> {
  try {
    const body: unknown = await response.json()
    const parsed = errorBodySchema.safeParse(body)
    if (parsed.success) return parsed.data.message
  } catch {
    // 非 JSON 响应走下面的状态码兜底。
  }
  return `请求失败（${response.status}）`
}
