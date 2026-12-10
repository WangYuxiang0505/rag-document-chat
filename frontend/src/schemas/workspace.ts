import { z } from 'zod'
import { sseSourceSchema, type SseSource } from './sse'

/** 一条对话。引用切片只挂在助手消息上，用户消息没有。 */
export const chatMessageSchema = z.object({
  id: z.string().uuid(),
  role: z.enum(['user', 'assistant']),
  content: z.string(),
  sources: z.array(sseSourceSchema).optional(),
  /** 这条回答还在流式输出。刷新后不再转圈，只保留已经收到的字。 */
  pending: z.boolean().optional(),
  error: z.string().optional(),
})

export const workspaceSessionSchema = z.object({
  id: z.string().uuid(),
  title: z.string().min(1).max(40),
  createdAt: z.string().datetime(),
  messages: z.array(chatMessageSchema),
})

export const workspaceStateSchema = z
  .object({
    currentId: z.string().uuid(),
    sessions: z.array(workspaceSessionSchema).min(1),
  })
  .refine((state) => state.sessions.some((session) => session.id === state.currentId), {
    message: '当前会话不在列表里',
  })

export type ChatMessage = z.infer<typeof chatMessageSchema>
export type WorkspaceSession = z.infer<typeof workspaceSessionSchema>
export type { SseSource }
