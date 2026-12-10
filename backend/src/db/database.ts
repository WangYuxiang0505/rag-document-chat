import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { getConfig } from '../config.js'
import { logger } from '../utils/logger.js'
import { withRetry } from '../utils/retry.js'

let database: DatabaseSync | undefined

/**
 * 打开本地 SQLite。用 Node 自带的 node:sqlite，不再装 better-sqlite3，
 * Windows 上就不用额外的编译工具，npm install 之后可以直接跑。
 */
export function initDatabase(): DatabaseSync {
  if (database) return database

  const { dataDir } = getConfig()
  fs.mkdirSync(path.join(dataDir, 'uploads'), { recursive: true })
  const file = path.join(dataDir, 'app.sqlite')
  const db = new DatabaseSync(file)
  db.exec('PRAGMA journal_mode = WAL')
  db.exec('PRAGMA foreign_keys = ON')
  db.exec(`
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS files (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL REFERENCES sessions(id),
      original_name TEXT NOT NULL,
      extension TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      stored_name TEXT NOT NULL,
      char_count INTEGER NOT NULL,
      text_content TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_files_session_created
      ON files(session_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS chunks (
      id TEXT PRIMARY KEY,
      file_id TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
      chunk_index INTEGER NOT NULL,
      start_offset INTEGER NOT NULL,
      end_offset INTEGER NOT NULL,
      content TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_chunks_file ON chunks(file_id, chunk_index);
  `)

  database = db
  logger.info('db', `SQLite 已打开 ${file}`)
  return db
}

export function getDatabase(): DatabaseSync {
  return database ?? initDatabase()
}

/**
 * SQLite 同一时刻只有一个写者。演示里偶发 database is locked 时短重试，
 * 其它错误（约束、SQL）立刻抛出。
 */
export async function withSqliteRetry<T>(task: () => T): Promise<T> {
  return withRetry(async () => task(), {
    retries: 2,
    delayMs: 30,
    shouldRetry: isSqliteBusy,
  })
}

function isSqliteBusy(error: unknown): boolean {
  if (typeof error === 'object' && error !== null && 'errcode' in error) {
    const errcode = error.errcode
    // SQLITE_BUSY = 5，SQLITE_LOCKED = 6
    if (errcode === 5 || errcode === 6) return true
  }
  return error instanceof Error && /database is locked|database is busy/i.test(error.message)
}
