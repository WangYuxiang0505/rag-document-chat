import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import fs from 'node:fs/promises'
import path from 'node:path'
import { getConfig } from '../config.js'
import { getDatabase, withSqliteRetry } from '../db/database.js'
import {
  fileListResponseSchema,
  fileRowSchema,
  fileSummaryRowSchema,
  fileSummarySchema,
  storedFileSchema,
  type FileListResponse,
  type FileSummary,
  type StoredFile,
} from '../schemas/file.js'
import { AppError } from '../utils/app-error.js'
import type { DocumentExtension } from '../utils/document-kind.js'
import { isDocumentExtension } from '../utils/document-kind.js'
import { extractDocumentText } from '../utils/document-parser.js'
import { logger } from '../utils/logger.js'
import { buildPreview, cleanExtractedText, countChars } from '../utils/text-clean.js'
import { withTimeout } from '../utils/timeout.js'

/** 浏览器有时不给 markdown 正确的 MIME，空值和 octet-stream 按扩展名放行。 */
const allowedMimeTypes: Record<DocumentExtension, ReadonlySet<string>> = {
  txt: new Set(['text/plain', 'application/octet-stream', '']),
  md: new Set(['text/markdown', 'text/x-markdown', 'text/plain', 'application/octet-stream', '']),
  pdf: new Set(['application/pdf', 'application/x-pdf', 'application/octet-stream', '']),
}

export interface IncomingUpload {
  /** 已经校验过的会话 ID。没有则在保存成功时新建。 */
  sessionId: string | undefined
  originalName: string
  mimeType: string
  data: Buffer
}

/**
 * 校验、解析、清洗，然后把原文件和元信息一起留下。
 * 解析失败或正文为空时不写库。库写入失败时删掉刚落下的原文件，避免磁盘上出现没有记录的文件。
 */
export async function saveUploadedFile(input: IncomingUpload): Promise<StoredFile> {
  if (input.data.length === 0) {
    throw new AppError(400, '文件是空的')
  }

  const originalName = sanitizeFileName(input.originalName)
  const extension = readExtension(originalName)
  assertMime(extension, input.mimeType)

  const config = getConfig()
  const rawText = await withTimeout(
    extractDocumentText(extension, input.data),
    config.parseTimeoutMs,
    '文档解析超时',
  )
  const text = cleanExtractedText(rawText, extension)
  if (!text) {
    throw new AppError(400, '没有从文件里解析出文本')
  }

  const sessionId = input.sessionId ?? randomUUID()
  const id = randomUUID()
  const createdAt = new Date().toISOString()
  const storedName = `${id}.${extension}`
  const storedPath = path.join(config.dataDir, 'uploads', storedName)

  await fs.writeFile(storedPath, input.data)

  try {
    await withSqliteRetry(() => {
      insertFile({
        id,
        sessionId,
        originalName,
        extension,
        mimeType: input.mimeType || 'application/octet-stream',
        sizeBytes: input.data.length,
        storedName,
        charCount: countChars(text),
        text,
        createdAt,
      })
    })
  } catch (error) {
    await fs.rm(storedPath, { force: true })
    throw error
  }

  logger.info('file', `已保存 ${id} ${extension} ${input.data.length} 字节，${countChars(text)} 字`)

  return storedFileSchema.parse({
    id,
    sessionId,
    originalName,
    extension,
    mimeType: input.mimeType || 'application/octet-stream',
    sizeBytes: input.data.length,
    charCount: countChars(text),
    preview: buildPreview(text),
    createdAt,
  })
}

/**
 * 列出这个会话的文件，不含正文。
 * 会话不存在时也会先建一行，这样页面第一次打开就能拿到稳定的会话 ID。
 */
export async function listSessionFiles(sessionId: string): Promise<FileListResponse> {
  const createdAt = new Date().toISOString()
  const rows = await withSqliteRetry(() => {
    const db = getDatabase()
    db.prepare(
      'INSERT INTO sessions (id, created_at) VALUES (?, ?) ON CONFLICT(id) DO NOTHING',
    ).run(sessionId, createdAt)
    return db
      .prepare(
        `SELECT id, original_name, extension, size_bytes, char_count, created_at
         FROM files
         WHERE session_id = ?
         ORDER BY created_at DESC, rowid DESC`,
      )
      .all(sessionId)
  })

  const files = rows.map((row) => toSummary(row))
  return fileListResponseSchema.parse({ sessionId, files })
}

/**
 * 按会话取一份文件的预览。
 * 会话对不上时也返回「不存在」，避免用文件 ID 试出别人的文档在不在。
 */
export async function getSessionFile(sessionId: string, fileId: string): Promise<StoredFile> {
  const row = await withSqliteRetry(() =>
    getDatabase()
      .prepare(
        `SELECT id, session_id, original_name, extension, mime_type, size_bytes,
                char_count, text_content, created_at
         FROM files
         WHERE id = ? AND session_id = ?`,
      )
      .get(fileId, sessionId),
  )

  if (!row) {
    throw new AppError(404, '文件不存在')
  }

  const parsed = fileRowSchema.safeParse(row)
  if (!parsed.success) {
    throw new Error('文件记录损坏')
  }

  return storedFileSchema.parse({
    id: parsed.data.id,
    sessionId: parsed.data.session_id,
    originalName: parsed.data.original_name,
    extension: parsed.data.extension,
    mimeType: parsed.data.mime_type,
    sizeBytes: parsed.data.size_bytes,
    charCount: parsed.data.char_count,
    preview: buildPreview(parsed.data.text_content),
    createdAt: parsed.data.created_at,
  })
}

interface NewFileRow {
  id: string
  sessionId: string
  originalName: string
  extension: DocumentExtension
  mimeType: string
  sizeBytes: number
  storedName: string
  charCount: number
  text: string
  createdAt: string
}

function insertFile(row: NewFileRow): void {
  const db = getDatabase()
  db.exec('BEGIN IMMEDIATE')
  try {
    db.prepare(
      'INSERT INTO sessions (id, created_at) VALUES (?, ?) ON CONFLICT(id) DO NOTHING',
    ).run(row.sessionId, row.createdAt)
    db.prepare(
      `INSERT INTO files (
         id, session_id, original_name, extension, mime_type, size_bytes,
         stored_name, char_count, text_content, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      row.id,
      row.sessionId,
      row.originalName,
      row.extension,
      row.mimeType,
      row.sizeBytes,
      row.storedName,
      row.charCount,
      row.text,
      row.createdAt,
    )
    db.exec('COMMIT')
  } catch (error) {
    try {
      db.exec('ROLLBACK')
    } catch {
      // 事务还没开始就失败时，回滚本身也会报错，保留原来的异常。
    }
    throw error
  }
}

function toSummary(row: unknown): FileSummary {
  const parsed = fileSummaryRowSchema.safeParse(row)
  if (!parsed.success) {
    throw new Error('文件记录损坏')
  }
  return fileSummarySchema.parse({
    id: parsed.data.id,
    originalName: parsed.data.original_name,
    extension: parsed.data.extension,
    sizeBytes: parsed.data.size_bytes,
    charCount: parsed.data.char_count,
    createdAt: parsed.data.created_at,
  })
}

/**
 * 确认文件属于这个会话。对不上时不说明文件是否存在。
 */
export async function assertFileOwned(sessionId: string, fileId: string): Promise<void> {
  const row = await withSqliteRetry(() =>
    getDatabase().prepare('SELECT id FROM files WHERE id = ? AND session_id = ?').get(fileId, sessionId),
  )
  if (!row) throw new AppError(404, '文件不存在')
}

/**
 * 引用块要显示原文件名。文件不属于这个会话时返回 undefined，不暴露是否存在。
 */
export async function getOwnedFileName(sessionId: string, fileId: string): Promise<string | undefined> {
  const row = await withSqliteRetry(() =>
    getDatabase()
      .prepare('SELECT original_name FROM files WHERE id = ? AND session_id = ?')
      .get(fileId, sessionId),
  )
  const parsed = z.object({ original_name: z.string().min(1) }).safeParse(row)
  return parsed.success ? parsed.data.original_name : undefined
}

/** 取出全文，供分块使用。同样按会话隔离。 */
export async function getOwnedFileText(sessionId: string, fileId: string): Promise<string> {
  const row = await withSqliteRetry(() =>
    getDatabase()
      .prepare('SELECT text_content FROM files WHERE id = ? AND session_id = ?')
      .get(fileId, sessionId),
  )
  if (!row) throw new AppError(404, '文件不存在')
  const parsed = z.object({ text_content: z.string() }).safeParse(row)
  if (!parsed.success) throw new Error('文件记录损坏')
  return parsed.data.text_content
}

/** 只留文件名。客户端可以带上路径，不能让它影响磁盘上的位置。 */
function sanitizeFileName(name: string): string {
  const base = path.basename(name).replace(/[\u0000-\u001F]/g, '').trim()
  return base.slice(0, 180) || '未命名'
}

function readExtension(fileName: string): DocumentExtension {
  const ext = path.extname(fileName).slice(1).toLowerCase()
  if (!isDocumentExtension(ext)) {
    throw new AppError(400, '只支持 txt、md、pdf')
  }
  return ext
}

function assertMime(extension: DocumentExtension, mimeType: string): void {
  const mime = mimeType.toLowerCase()
  if (!allowedMimeTypes[extension].has(mime)) {
    throw new AppError(400, `文件类型和扩展名不一致（${mime || '未知类型'}）`)
  }
}
