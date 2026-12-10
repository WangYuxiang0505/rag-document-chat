import fs from 'node:fs/promises'
import path from 'node:path'
import { z } from 'zod'
import { getConfig } from '../config.js'
import { getDatabase, withSqliteRetry } from '../db/database.js'
import { deleteSessionResponseSchema, type DeleteSessionResponse } from '../schemas/session.js'
import { logger } from '../utils/logger.js'
import { deleteDocumentChunks } from '../vector/chroma-store.js'

const storedFileSchema = z.object({
  id: z.string().uuid(),
  stored_name: z.string().min(1),
})

/**
 * 删掉一个演示会话。
 * 先按文档 ID 清 Chroma，再删上传原文件和 SQLite。向量没有外键，库记录先删就对不上了。
 * 会话还没上传过文件时也返回成功，方便页面丢掉一个空会话。
 */
export async function deleteSession(sessionId: string): Promise<DeleteSessionResponse> {
  const rows = await withSqliteRetry(() =>
    getDatabase().prepare('SELECT id, stored_name FROM files WHERE session_id = ?').all(sessionId),
  )
  const files = z.array(storedFileSchema).parse(rows)
  const uploadDir = path.join(getConfig().dataDir, 'uploads')

  for (const file of files) {
    try {
      await deleteDocumentChunks(file.id)
    } catch (error) {
      const message = error instanceof Error ? error.message : '未知错误'
      logger.error('session', `文档 ${file.id} 的向量没删掉：${message}`)
    }
    await fs.rm(path.join(uploadDir, path.basename(file.stored_name)), { force: true })
  }

  await withSqliteRetry(() => {
    const db = getDatabase()
    db.exec('BEGIN IMMEDIATE')
    try {
      db.prepare('DELETE FROM files WHERE session_id = ?').run(sessionId)
      db.prepare('DELETE FROM sessions WHERE id = ?').run(sessionId)
      db.exec('COMMIT')
    } catch (error) {
      try {
        db.exec('ROLLBACK')
      } catch {
        // 事务没开始就失败时，回滚本身也会报错，保留原来的异常。
      }
      throw error
    }
  })

  logger.info('session', `已删除会话 ${sessionId}，文档 ${files.length} 个`)
  return deleteSessionResponseSchema.parse({ sessionId, deletedFiles: files.length })
}
