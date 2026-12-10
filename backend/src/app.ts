import cors from 'cors'
import express, { type Express } from 'express'
import { errorHandler } from './middlewares/error-handler.js'
import { errorBodySchema } from './schemas/error.js'
import { apiRouter } from './routes/index.js'

/**
 * 组装 Express，不在这里 listen。
 * 监听放在 index，以后要做不占端口的测试可以直接拿这个实例。
 */
export function createApp(): Express {
  const app = express()
  app.disable('x-powered-by')

  // 演示只放行本地 Vite。走代理时浏览器并不跨域，这条是给直接访问 3000 端口准备的。
  app.use(
    cors({
      origin: ['http://localhost:5173', 'http://127.0.0.1:5173'],
      // 上传和文件列表靠这个头区分演示会话，预检请求要放行它。
      allowedHeaders: ['Content-Type', 'X-Session-Id'],
    }),
  )
  app.use(express.json({ limit: '1mb' }))
  app.use('/api', apiRouter)

  app.use((_req, res) => {
    res.status(404).json(errorBodySchema.parse({ message: '接口不存在' }))
  })
  app.use(errorHandler)
  return app
}
