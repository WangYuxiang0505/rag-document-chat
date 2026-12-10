import { spawn, type ChildProcess } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { ChromaClient } from 'chromadb'
import { getConfig } from '../config.js'
import { logger } from '../utils/logger.js'
import { sleep } from '../utils/sleep.js'

let ownedChild: ChildProcess | undefined
let starting: Promise<void> | undefined

/**
 * 保证本机 Chroma 可连。
 * 8001 上已经有心跳就直接用，避免 tsx 热重启时再拉起一份把端口占死。
 * 只有这次启动拉起来的进程，才会在主进程退出时关掉。
 */
export function ensureChromaServer(): Promise<void> {
  if (!starting) {
    starting = startChroma().catch((error: unknown) => {
      starting = undefined
      throw error
    })
  }
  return starting
}

export function stopChromaServer(): void {
  if (!ownedChild || ownedChild.killed) return
  ownedChild.kill()
  ownedChild = undefined
}

async function startChroma(): Promise<void> {
  const { chromaPort, dataDir } = getConfig()
  if (await isAlive(chromaPort)) {
    logger.info('chroma', `已连接到 http://127.0.0.1:${chromaPort}`)
    return
  }

  const entry = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../chroma-server-entry.mjs')
  const dataPath = path.join(dataDir, 'chroma')
  const child = spawn(process.execPath, [entry, dataPath, String(chromaPort)], {
    stdio: ['ignore', 'ignore', 'pipe'],
    windowsHide: true,
  })
  ownedChild = child

  let stderr = ''
  child.stderr?.on('data', (chunk: Buffer) => {
    stderr = (stderr + chunk.toString('utf8')).slice(-1500)
  })

  const ready = waitUntilAlive(chromaPort, child)
  const exited = new Promise<never>((_, reject) => {
    child.once('exit', (code) => {
      reject(new Error(`Chroma 进程退出（${code ?? '无退出码'}）${stderr ? `: ${stderr}` : ''}`))
    })
  })

  try {
    await Promise.race([ready, exited])
  } catch (error) {
    stopChromaServer()
    throw error
  }

  logger.info('chroma', `本地引擎已启动 http://127.0.0.1:${chromaPort}，数据在 ${dataPath}`)
}

async function waitUntilAlive(port: number, child: ChildProcess): Promise<void> {
  const deadline = Date.now() + 15_000
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error('Chroma 进程已退出')
    }
    if (await isAlive(port)) return
    await sleep(200)
  }
  throw new Error(`Chroma 在 15 秒内没有开始监听 127.0.0.1:${port}`)
}

async function isAlive(port: number): Promise<boolean> {
  try {
    const client = new ChromaClient({ host: '127.0.0.1', port })
    await client.heartbeat()
    return true
  } catch {
    return false
  }
}
