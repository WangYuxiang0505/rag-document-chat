import { Router } from 'express'
import { chatRouter } from './chat.route.js'
import { filesRouter } from './files.route.js'
import { healthRouter } from './health.route.js'
import { retrieveRouter } from './retrieve.route.js'
import { sessionsRouter } from './sessions.route.js'
import { sseRouter } from './sse.route.js'

/** 业务路由都挂在 /api 下，和 Vite 代理的前缀对齐。 */
export const apiRouter = Router()

apiRouter.use(healthRouter)
apiRouter.use('/sse', sseRouter)
apiRouter.use('/files', filesRouter)
apiRouter.use('/sessions', sessionsRouter)
apiRouter.use('/retrieve', retrieveRouter)
apiRouter.use('/chat', chatRouter)
