import type { RetrieveHit } from '../schemas/retrieve.js'

/**
 * 把命中的原文和问题拼成一条提示词。
 * 指令放在同一条里，调用模型时整段作为 user 消息，日志里看到的就是实际发出去的内容。
 */
export function buildRagPrompt(question: string, hits: RetrieveHit[]): string {
  const sources =
    hits.length === 0
      ? '（没有检索到相关原文）'
      : hits
          .map((hit, index) => {
            const label = index + 1
            return `【资料 ${label}】文档 ${hit.documentId}，片段 ${hit.chunkIndex}（第 ${hit.start}–${hit.end} 个字符）\n${hit.text}`
          })
          .join('\n\n')

  return [
    '你是文档知识库助手。只根据下面的资料回答问题。资料里没有的内容要直接说明不知道，不要编造。',
    '',
    '资料：',
    sources,
    '',
    `问题：${question}`,
  ].join('\n')
}
