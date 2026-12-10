import {
  fileListResponseSchema,
  uploadFileResponseSchema,
  vectorDeleteResponseSchema,
  vectorIndexResponseSchema,
  type FileListResponse,
  type UploadFileResponse,
  type VectorDeleteResponse,
  type VectorIndexResponse,
} from '../schemas/file'
import { apiUrl, readErrorMessage } from './http'
import { sessionHeaders } from './session'

/** 拉指定会话的文件。会话 ID 来自 Pinia，不能让后端再另发一个。 */
export async function listFiles(sessionId: string, signal?: AbortSignal): Promise<FileListResponse> {
  const response = await fetch(apiUrl('/api/files'), {
    headers: sessionHeaders(sessionId),
    signal,
  })
  if (!response.ok) {
    throw new Error(await readErrorMessage(response))
  }
  const body: unknown = await response.json()
  const parsed = fileListResponseSchema.safeParse(body)
  if (!parsed.success) {
    throw new Error('文件列表响应不符合约定')
  }
  return parsed.data
}

/**
 * 上传一个文档。不要手写 Content-Type，否则浏览器不会带上 multipart 边界。
 */
export async function uploadFile(sessionId: string, file: File, signal?: AbortSignal): Promise<UploadFileResponse> {
  const form = new FormData()
  form.append('file', file)
  const response = await fetch(apiUrl('/api/files'), {
    method: 'POST',
    headers: sessionHeaders(sessionId),
    body: form,
    signal,
  })
  if (!response.ok) {
    throw new Error(await readErrorMessage(response))
  }
  const body: unknown = await response.json()
  const parsed = uploadFileResponseSchema.safeParse(body)
  if (!parsed.success) {
    throw new Error('上传响应不符合约定')
  }
  return parsed.data
}

/**
 * 按当前配置重新切片并请求 embedding。上传时没配密钥，配好后可以再打一次。
 */
export async function indexFile(sessionId: string, fileId: string, signal?: AbortSignal): Promise<VectorIndexResponse> {
  const response = await fetch(apiUrl(`/api/files/${fileId}/vectors`), {
    method: 'POST',
    headers: sessionHeaders(sessionId),
    signal,
  })
  if (!response.ok) throw new Error(await readErrorMessage(response))
  const body: unknown = await response.json()
  const parsed = vectorIndexResponseSchema.safeParse(body)
  if (!parsed.success) throw new Error('向量写入响应不符合约定')
  return parsed.data
}

/** 按文档 ID 删除 Chroma 里的向量，不删 SQLite 里的正文和切片。 */
export async function deleteFileVectors(
  sessionId: string,
  fileId: string,
  signal?: AbortSignal,
): Promise<VectorDeleteResponse> {
  const response = await fetch(apiUrl(`/api/files/${fileId}/vectors`), {
    method: 'DELETE',
    headers: sessionHeaders(sessionId),
    signal,
  })
  if (!response.ok) throw new Error(await readErrorMessage(response))
  const body: unknown = await response.json()
  const parsed = vectorDeleteResponseSchema.safeParse(body)
  if (!parsed.success) throw new Error('删除向量响应不符合约定')
  return parsed.data
}

/** 点开列表里的一项时再取预览，列表本身不带正文。 */
export async function getFile(sessionId: string, fileId: string, signal?: AbortSignal): Promise<UploadFileResponse> {
  const response = await fetch(apiUrl(`/api/files/${fileId}`), {
    headers: sessionHeaders(sessionId),
    signal,
  })
  if (!response.ok) {
    throw new Error(await readErrorMessage(response))
  }
  const body: unknown = await response.json()
  const parsed = uploadFileResponseSchema.safeParse(body)
  if (!parsed.success) {
    throw new Error('文件详情响应不符合约定')
  }
  return parsed.data
}
