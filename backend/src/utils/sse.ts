import type { Response } from 'express'

/**
 * 把这次 HTTP 响应切成 SSE。
 * X-Accel-Buffering 给反向代理看，避免对方把流攒齐了再一次性下发。
 * setNoDelay 关掉 Nagle，否则几个字会被粘成一包，打字机就变成一截一截跳。
 */
export function initSse(res: Response): void {
  res.status(200)
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8')
  res.setHeader('Cache-Control', 'no-cache, no-transform')
  res.setHeader('Connection', 'keep-alive')
  res.setHeader('X-Accel-Buffering', 'no')
  res.socket?.setNoDelay(true)
  res.flushHeaders()
}

/**
 * 写一条 SSE 事件。连接已经断了就返回 false，调用方应停止继续推。
 * 格式固定为 event + data，前端按空行切帧。
 */
export function writeSseEvent(res: Response, event: string, payload: unknown): boolean {
  if (res.writableEnded || res.destroyed) return false
  res.write(`event: ${event}\n`)
  res.write(`data: ${JSON.stringify(payload)}\n\n`)
  return true
}
