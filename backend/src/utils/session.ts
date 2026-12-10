import { z } from 'zod'
import { AppError } from './app-error.js'

const sessionIdSchema = z.string().uuid('会话 ID 不是合法的 UUID')

/**
 * 读取 X-Session-Id。空头表示还没有会话；格式不对直接 400，避免脏值写进库。
 * 这是演示用的会话区分，不是登录。
 */
export function readSessionHeader(value: string | undefined): string | undefined {
  if (value === undefined || value.trim() === '') return undefined
  const parsed = sessionIdSchema.safeParse(value.trim())
  if (!parsed.success) {
    throw new AppError(400, parsed.error.issues[0]?.message ?? '会话 ID 不合法')
  }
  return parsed.data
}

/** 检索、删除这类操作必须知道是哪个会话，否则会串到别人的文档。 */
export function requireSessionId(value: string | undefined): string {
  const sessionId = readSessionHeader(value)
  if (!sessionId) throw new AppError(400, '这个操作需要带上会话 ID')
  return sessionId
}
