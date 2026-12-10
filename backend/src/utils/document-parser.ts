import { extractText } from 'unpdf'
import { AppError } from './app-error.js'
import type { DocumentExtension } from './document-kind.js'
import { logger } from './logger.js'

/**
 * 按扩展名抽出纯文本。
 * txt / md 只接受 UTF-8；pdf 交给 unpdf（内置 PDF.js），不另起解析进程。
 */
export async function extractDocumentText(extension: DocumentExtension, data: Buffer): Promise<string> {
  if (extension === 'pdf') return extractPdfText(data)
  return decodeUtf8Text(data)
}

/**
 * 文本文件拒绝二进制和「改了扩展名的 PDF」。
 * fatal UTF-8 解码失败就直接退回，不把乱码写进库。
 */
function decodeUtf8Text(data: Buffer): string {
  if (data.includes(0)) {
    throw new AppError(400, '文件内容不像纯文本')
  }
  if (looksLikePdf(data)) {
    throw new AppError(400, '扩展名是文本，但内容是 PDF')
  }

  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data)
  } catch {
    throw new AppError(400, '文本文件不是有效的 UTF-8')
  }
}

async function extractPdfText(data: Buffer): Promise<string> {
  if (!looksLikePdf(data)) {
    throw new AppError(400, '文件扩展名是 pdf，但内容不是 PDF')
  }

  try {
    // 拷贝一份再解析。PDF.js 会 detach 传入的 ArrayBuffer，原 buffer 还要落盘。
    const copy = Uint8Array.from(data)
    const extracted = await extractText(copy, { mergePages: true })
    return extracted.text
  } catch (error) {
    if (error instanceof AppError) throw error
    const detail = error instanceof Error ? error.message : '未知错误'
    logger.error('parse', `PDF 解析失败: ${detail}`)
    if (/password/i.test(detail)) {
      throw new AppError(400, 'PDF 有密码，暂时不能解析')
    }
    throw new AppError(400, 'PDF 无法解析，可能已损坏')
  }
}

function looksLikePdf(data: Buffer): boolean {
  return data.subarray(0, 5).toString('latin1').startsWith('%PDF')
}
