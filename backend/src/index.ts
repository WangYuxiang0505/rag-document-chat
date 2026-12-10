import { ZodError } from 'zod'
import { createApp } from './app.js'
import { getConfig } from './config.js'
import { initDatabase } from './db/database.js'
import { logger } from './utils/logger.js'
import { ensureChromaServer, stopChromaServer } from './vector/chroma-server.js'

/** 启动顺序固定为配置、SQLite、本地 Chroma，Chroma 没就绪前不对外提供接口。 */
async function main(): Promise<void> {
  const config = getConfig()
  initDatabase()
  await ensureChromaServer()
  const app = createApp()
  const server = app.listen(config.port, '127.0.0.1', () => {
    logger.info('http', `后端已启动 http://127.0.0.1:${config.port}`)
  })

  server.on('error', (error: NodeJS.ErrnoException) => {
    if (error.code === 'EADDRINUSE') {
      logger.error('http', `端口 ${config.port} 已被占用`)
    } else {
      logger.error('http', error.message)
    }
    process.exit(1)
  })

  const shutdown = (): void => {
    stopChromaServer()
    server.close(() => process.exit(0))
  }
  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
}

main().catch((error: unknown) => {
  if (error instanceof ZodError) {
    logger.error('config', `环境变量不合法: ${error.issues.map((issue) => issue.message).join('; ')}`)
    process.exit(1)
  }
  const message = error instanceof Error ? error.stack ?? error.message : '启动失败'
  logger.error('http', message)
  process.exit(1)
})
