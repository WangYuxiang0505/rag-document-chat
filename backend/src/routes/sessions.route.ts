import { Router } from 'express'
import { z } from 'zod'
import { asyncHandler } from '../middlewares/async-handler.js'
import { deleteSession } from '../services/session.service.js'
import { AppError } from '../utils/app-error.js'
import { requireSessionId } from '../utils/session.js'

export const sessionsRouter = Router()

const sessionParamSchema = z.object({
  id: z.string().uuid('会话 ID 不是合法的 UUID'),
})

/**
 * 删除当前会话的文档、向量和对话对应的服务端记录。
 * 路径里的 ID 必须和请求头一致，避免用一个会话头去删另一个会话。
 */
sessionsRouter.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const sessionId = requireSessionId(req.header('x-session-id'))
    const parsed = sessionParamSchema.safeParse(req.params)
    if (!parsed.success) {
      throw new AppError(400, parsed.error.issues[0]?.message ?? '会话 ID 不合法')
    }
    if (parsed.data.id !== sessionId) {
      throw new AppError(400, '只能删除请求头里的这个会话')
    }
    const body = await deleteSession(sessionId)
    res.json(body)
  }),
)
