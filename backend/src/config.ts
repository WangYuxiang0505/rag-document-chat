import dotenv from 'dotenv'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'

/** 编译后文件在 dist/，开发时在 src/，上一级都是 backend 根目录。 */
const backendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const envFile = path.join(backendRoot, '.env')

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(3000),
  SSE_CHUNK_DELAY_MS: z.coerce.number().int().min(0).max(2_000).default(40),
  SSE_TIMEOUT_MS: z.coerce.number().int().positive().max(120_000).default(30_000),
  /** 单个上传文件的字节上限。默认 10MB，演示机器上再大解析也会很慢。 */
  MAX_UPLOAD_BYTES: z.coerce.number().int().positive().max(50 * 1024 * 1024).default(10 * 1024 * 1024),
  /** PDF 解析超时。超时后接口返回，不把半截记录写进库。 */
  PARSE_TIMEOUT_MS: z.coerce.number().int().positive().max(120_000).default(20_000),
  DATA_DIR: z.string().trim().min(1).optional(),
  /** qwen 走通义千问，doubao 走火山方舟。两边的向量维度必须和已有 Chroma 集合一致。 */
  EMBEDDING_PROVIDER: z.enum(['qwen', 'doubao']).default('qwen'),
  EMBEDDING_DIMENSIONS: z.coerce.number().int().positive().max(4096).optional(),
  EMBEDDING_TIMEOUT_MS: z.coerce.number().int().positive().max(120_000).default(30_000),
  QWEN_API_KEY: z.string().trim().optional(),
  QWEN_EMBEDDING_BASE_URL: z.string().trim().url().default('https://dashscope.aliyuncs.com/compatible-mode/v1'),
  QWEN_EMBEDDING_MODEL: z.string().trim().min(1).default('text-embedding-v4'),
  DOUBAO_API_KEY: z.string().trim().optional(),
  DOUBAO_EMBEDDING_BASE_URL: z.string().trim().url().default('https://ark.cn-beijing.volces.com/api/v3'),
  DOUBAO_EMBEDDING_MODEL: z.string().trim().min(1).default('doubao-embedding-text-240515'),
  /** 对话和向量共用供应商。通义默认 qwen-plus；豆包常要填控制台的接入点 ID。 */
  QWEN_CHAT_MODEL: z.string().trim().min(1).default('qwen-plus'),
  DOUBAO_CHAT_MODEL: z.string().trim().min(1).default('doubao-1-5-pro-32k'),
  CHAT_TIMEOUT_MS: z.coerce.number().int().positive().max(120_000).default(30_000),
  RETRIEVE_TOP_K: z.coerce.number().int().min(1).max(8).default(4),
  /** 按 Unicode 码点切，不是 token。默认留了余量，避免顶满模型的上下文。 */
  CHUNK_SIZE: z.coerce.number().int().min(100).max(4_000).default(500),
  CHUNK_OVERLAP: z.coerce.number().int().min(0).max(1_000).default(80),
  CHROMA_PORT: z.coerce.number().int().positive().default(8001),
}).refine((env) => env.CHUNK_OVERLAP < env.CHUNK_SIZE, {
  message: 'CHUNK_OVERLAP 必须小于 CHUNK_SIZE',
})

export interface AppConfig {
  port: number
  sseChunkDelayMs: number
  sseTimeoutMs: number
  maxUploadBytes: number
  parseTimeoutMs: number
  /** SQLite、上传原文件和 Chroma 数据都放这里，默认 backend/data。 */
  dataDir: string
  embeddingProvider: 'qwen' | 'doubao'
  embeddingDimensions: number
  embeddingTimeoutMs: number
  qwenApiKey: string | undefined
  qwenEmbeddingBaseUrl: string
  qwenEmbeddingModel: string
  doubaoApiKey: string | undefined
  doubaoEmbeddingBaseUrl: string
  doubaoEmbeddingModel: string
  qwenChatModel: string
  doubaoChatModel: string
  chatTimeoutMs: number
  retrieveTopK: number
  chunkSize: number
  chunkOverlap: number
  chromaPort: number
}

function emptyToUndefined(value: string | undefined): string | undefined {
  const trimmed = value?.trim()
  return trimmed ? trimmed : undefined
}

let cached: AppConfig | undefined

/**
 * 读取并校验环境变量。
 * 没有 .env 时走默认值，这样克隆下来可以直接 npm run dev。
 * 结果会缓存在当前进程里，改完 .env 需要重启后端才会生效。
 */
export function getConfig(): AppConfig {
  if (cached) return cached

  dotenv.config({ path: envFile })
  const parsed = envSchema.safeParse(process.env)
  if (!parsed.success) {
    throw parsed.error
  }

  cached = {
    port: parsed.data.PORT,
    sseChunkDelayMs: parsed.data.SSE_CHUNK_DELAY_MS,
    sseTimeoutMs: parsed.data.SSE_TIMEOUT_MS,
    maxUploadBytes: parsed.data.MAX_UPLOAD_BYTES,
    parseTimeoutMs: parsed.data.PARSE_TIMEOUT_MS,
    dataDir: parsed.data.DATA_DIR ? path.resolve(parsed.data.DATA_DIR) : path.join(backendRoot, 'data'),
    embeddingProvider: parsed.data.EMBEDDING_PROVIDER,
    embeddingDimensions:
      parsed.data.EMBEDDING_DIMENSIONS ?? (parsed.data.EMBEDDING_PROVIDER === 'doubao' ? 2048 : 1024),
    embeddingTimeoutMs: parsed.data.EMBEDDING_TIMEOUT_MS,
    qwenApiKey: emptyToUndefined(parsed.data.QWEN_API_KEY),
    qwenEmbeddingBaseUrl: parsed.data.QWEN_EMBEDDING_BASE_URL,
    qwenEmbeddingModel: parsed.data.QWEN_EMBEDDING_MODEL,
    doubaoApiKey: emptyToUndefined(parsed.data.DOUBAO_API_KEY),
    doubaoEmbeddingBaseUrl: parsed.data.DOUBAO_EMBEDDING_BASE_URL,
    doubaoEmbeddingModel: parsed.data.DOUBAO_EMBEDDING_MODEL,
    qwenChatModel: parsed.data.QWEN_CHAT_MODEL,
    doubaoChatModel: parsed.data.DOUBAO_CHAT_MODEL,
    chatTimeoutMs: parsed.data.CHAT_TIMEOUT_MS,
    retrieveTopK: parsed.data.RETRIEVE_TOP_K,
    chunkSize: parsed.data.CHUNK_SIZE,
    chunkOverlap: parsed.data.CHUNK_OVERLAP,
    chromaPort: parsed.data.CHROMA_PORT,
  }
  return cached
}
