import type { NextFunction, Request, RequestHandler, Response } from 'express'

type AsyncRoute = (req: Request, res: Response, next: NextFunction) => Promise<void>

/**
 * Express 4 接不住 async 路由里的 rejection，这里统一交给错误中间件。
 */
export function asyncHandler(handler: AsyncRoute): RequestHandler {
  return (req, res, next) => {
    handler(req, res, next).catch(next)
  }
}
