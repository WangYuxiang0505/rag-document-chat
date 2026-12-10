import { z } from 'zod'

const SESSION_KEY = 'rag-session-id'

/**
 * 读浏览器里记下的演示会话。
 * 只用来区分这台浏览器上传的文件，不是登录态。格式不对就丢掉，下次向后端要一个新的。
 */
export function readSessionId(): string | undefined {
  const raw = localStorage.getItem(SESSION_KEY)
  const parsed = z.string().uuid().safeParse(raw)
  return parsed.success ? parsed.data : undefined
}

export function saveSessionId(sessionId: string): void {
  localStorage.setItem(SESSION_KEY, sessionId)
}

/** 每次请求都带上指定会话。不带头时，文件列表会另发一个新 ID，页面上的会话就对不上了。 */
export function sessionHeaders(sessionId: string): Headers {
  const headers = new Headers()
  headers.set('X-Session-Id', sessionId)
  return headers
}
