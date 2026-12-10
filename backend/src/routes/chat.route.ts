import { Router } from 'express'
import { getConfig } from '../config.js'
import { asyncHandler } from '../middlewares/async-handler.js'
import { retrieveRequestSchema } from '../schemas/retrieve.js'
import { sseChunkSchema, sseDoneSchema, sseErrorSchema, sseSourcesSchema } from '../schemas/sse.js'
import { streamRagAnswer } from '../services/chat.service.js'
import { AppError } from '../utils/app-error.js'
import { logger } from '../utils/logger.js'
import { requireSessionId } from '../utils/session.js'
import { initSse, writeSseEvent } from '../utils/sse.js'

export const chatRouter = Router()

type StopReason = 'client' | 'timeout'

/**
 * POST /api/chat
 * 先检索，检索失败时还是普通 JSON。检索成功后改成 SSE：
 * sources 带引用切片，chunk 是模型增量，done / error 结束。
 * 客户端断开或到达 CHAT_TIMEOUT_MS 时 abort，模型那边的请求一并取消。
 */
chatRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    const sessionId = requireSessionId(req.header('x-session-id'))
    const parsed = retrieveRequestSchema.safeParse(req.body)
    if (!parsed.success) {
      throw new AppError(400, parsed.error.issues[0]?.message ?? '问题不合法')
    }

    const config = getConfig()
    const controller = new AbortController()
    const timer = setTimeout(() => abort(controller, 'timeout'), config.chatTimeoutMs)
    // 听响应而不是请求。POST 的请求体读完就会触发 req close，那时候页面还在等流。
    const onClose = (): void => {
      if (!res.writableEnded) abort(controller, 'client')
    }
    res.on('close', onClose)

    let started = false
    try {
      await streamRagAnswer(sessionId, parsed.data, {
        signal: controller.signal,
        onSources: (hits) => {
          // 引用块到了才切 SSE。在这之前的失败仍然走 JSON，页面能直接显示原因。
          if (!started) {
            initSse(res)
            started = true
          }
          const wrote = writeSseEvent(res, 'sources', sseSourcesSchema.parse({ hits }))
          if (!wrote) abort(controller, 'client')
        },
        onText: (text) => {
          const wrote = writeSseEvent(res, 'chunk', sseChunkSchema.parse({ text }))
          if (!wrote) abort(controller, 'client')
        },
      })

      if (!started) return
      if (controller.signal.reason === 'timeout') {
        writeSseEvent(res, 'error', sseErrorSchema.parse({ message: '流式输出超时' }))
        logger.info('chat', '推送超时')
      } else if (!controller.signal.aborted) {
        writeSseEvent(res, 'done', sseDoneSchema.parse({ ok: true }))
        logger.info('chat', '推送完成')
      } else {
        logger.info('chat', '客户端断开，已停止推送')
      }
    } catch (error) {
      if (isClientAbort(error)) {
        logger.info('chat', '客户端断开，已停止推送')
        return
      }
      if (!started) throw error
      const message = error instanceof AppError ? error.message : '流式回答失败'
      logger.error('chat', message)
      writeSseEvent(res, 'error', sseErrorSchema.parse({ message }))
    } finally {
      clearTimeout(timer)
      res.off('close', onClose)
      if (started && !res.writableEnded && !res.destroyed) res.end()
    }
  }),
)

function abort(controller: AbortController, reason: StopReason): void {
  if (!controller.signal.aborted) controller.abort(reason)
}

function isClientAbort(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError'
}
