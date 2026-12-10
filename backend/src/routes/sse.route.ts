import { Router } from 'express'
import { getConfig } from '../config.js'
import { asyncHandler } from '../middlewares/async-handler.js'
import { errorBodySchema } from '../schemas/error.js'
import { sseChunkSchema, sseDemoQuerySchema, sseDoneSchema, sseErrorSchema } from '../schemas/sse.js'
import { streamDemoText } from '../services/sse-demo.service.js'
import { logger } from '../utils/logger.js'
import { firstQueryString } from '../utils/query.js'
import { initSse, writeSseEvent } from '../utils/sse.js'

export const sseRouter = Router()

type StopReason = 'client' | 'timeout'

/**
 * GET /api/sse/demo
 * 用 GET 是为了 curl 和浏览器都能直接看流。正式提问会改成 POST，读流方式不变。
 * 断线：请求 close 且响应还没写完，就 abort，服务层的循环会停。
 * 超时：到点 abort，并尽力补一条 error 事件，让页面知道不是自己断的。
 */
sseRouter.get(
  '/demo',
  asyncHandler(async (req, res) => {
    const parsed = sseDemoQuerySchema.safeParse({
      message: firstQueryString(req.query.message),
    })
    if (!parsed.success) {
      const message = parsed.error.issues[0]?.message ?? '参数不合法'
      res.status(400).json(errorBodySchema.parse({ message }))
      return
    }

    const config = getConfig()
    initSse(res)

    const controller = new AbortController()
    const timer = setTimeout(() => {
      abort(controller, 'timeout')
    }, config.sseTimeoutMs)

    const onClose = (): void => {
      // 正常 end() 之后 writableEnded 已是 true，这里只把「对端提前断开」当成断线。
      if (!res.writableEnded) abort(controller, 'client')
    }
    req.on('close', onClose)

    logger.info('sse', `开始推送${parsed.data.message ? `，问题长度 ${parsed.data.message.length}` : ''}`)

    try {
      await streamDemoText({
        message: parsed.data.message,
        delayMs: config.sseChunkDelayMs,
        signal: controller.signal,
        onText: (text) => {
          const payload = sseChunkSchema.parse({ text })
          const wrote = writeSseEvent(res, 'chunk', payload)
          if (!wrote) abort(controller, 'client')
        },
      })

      if (controller.signal.reason === 'timeout') {
        writeSseEvent(res, 'error', sseErrorSchema.parse({ message: '流式输出超时' }))
        logger.info('sse', '推送超时')
      } else if (!controller.signal.aborted) {
        writeSseEvent(res, 'done', sseDoneSchema.parse({ ok: true }))
        logger.info('sse', '推送完成')
      } else {
        logger.info('sse', '客户端断开，已停止推送')
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : '流式输出失败'
      logger.error('sse', message)
      writeSseEvent(res, 'error', sseErrorSchema.parse({ message: '流式输出失败' }))
    } finally {
      clearTimeout(timer)
      req.off('close', onClose)
      if (!res.writableEnded && !res.destroyed) res.end()
    }
  }),
)

/** 重复 abort 会丢掉第一次的原因，所以只在尚未中断时写 reason。 */
function abort(controller: AbortController, reason: StopReason): void {
  if (!controller.signal.aborted) controller.abort(reason)
}
