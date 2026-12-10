import { Router } from 'express'
import { asyncHandler } from '../middlewares/async-handler.js'
import { retrieveRequestSchema } from '../schemas/retrieve.js'
import { retrieveForPrompt } from '../services/retrieve.service.js'
import { AppError } from '../utils/app-error.js'
import { requireSessionId } from '../utils/session.js'

export const retrieveRouter = Router()

/**
 * 检索并组装 RAG 提示词，同时把提示词发给模型。
 * 响应里只有命中片段和提示词。模型回复看后端日志。
 */
retrieveRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    const sessionId = requireSessionId(req.header('x-session-id'))
    const parsed = retrieveRequestSchema.safeParse(req.body)
    if (!parsed.success) {
      throw new AppError(400, parsed.error.issues[0]?.message ?? '检索参数不合法')
    }
    const body = await retrieveForPrompt(sessionId, parsed.data)
    res.json(body)
  }),
)
