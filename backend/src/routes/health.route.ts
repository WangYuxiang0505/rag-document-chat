import { Router } from 'express'
import { healthResponseSchema } from '../schemas/health.js'

export const healthRouter = Router()

/**
 * 存活检查。页面上的「检查后端」打这个接口，用来和 SSE 故障分开看。
 */
healthRouter.get('/health', (_req, res) => {
  const body = healthResponseSchema.parse({
    ok: true,
    service: 'rag-backend',
    now: new Date().toISOString(),
  })
  res.json(body)
})
