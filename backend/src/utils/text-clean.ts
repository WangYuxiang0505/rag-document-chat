import type { DocumentExtension } from './document-kind.js'

/**
 * 解析结果的基础清洗，给后面的分块留一份稳定文本。
 * PDF 里词与词之间常有多余空格，所以只对 PDF 合并连续空白。
 * 不把行尾的连字符拼回去：分不清那是断行还是真的连字符。
 */
export function cleanExtractedText(raw: string, extension: DocumentExtension): string {
  const withoutBom = raw.replace(/^\uFEFF/, '')
  const noControls = withoutBom.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
  const normalized = noControls.replace(/\r\n/g, '\n').replace(/\r/g, '\n')

  const lines = normalized.split('\n').map((line) => {
    const trimmed = line.replace(/[ \t]+$/g, '')
    if (extension !== 'pdf') return trimmed
    return trimmed.replace(/[ \t]{2,}/g, ' ')
  })

  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

/** 按 Unicode 码点计数，中文算一个字，不按 UTF-16 码元。 */
export function countChars(text: string): number {
  return Array.from(text).length
}

/** 接口里只带回开头一段，完整正文留在 SQLite，避免一次响应塞进整份文档。 */
export function buildPreview(text: string, limit = 240): string {
  const chars = Array.from(text)
  if (chars.length <= limit) return text
  return `${chars.slice(0, limit).join('')}…`
}
