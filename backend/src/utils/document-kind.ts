/** 这一步接受的文档。向量化还没做，扩展名先收在这里，后面分块直接复用。 */
export const documentExtensions = ['txt', 'md', 'pdf'] as const

export type DocumentExtension = (typeof documentExtensions)[number]

export function isDocumentExtension(value: string): value is DocumentExtension {
  return value === 'txt' || value === 'md' || value === 'pdf'
}
