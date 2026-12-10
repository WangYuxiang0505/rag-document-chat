export interface TextChunk {
  index: number
  text: string
  /** 窗口在原文码点序列里的起点，含。trim 掉的空白也算在这个区间里。 */
  start: number
  /** 窗口终点，不含。 */
  end: number
}

const BREAK_CHARS = new Set(['\n', '。', '！', '？', '；', '.', '!', '?', ';'])

/**
 * 重叠滑动窗口。
 * 优先在句号、问号或换行处收口，避免把一句话切成两截；收口点不能早于窗口的一半，否则块会过碎。
 * 下一窗从「本窗终点 - overlap」开始，所以相邻块共享 overlap 个码点。
 */
export function chunkText(text: string, size: number, overlap: number): TextChunk[] {
  if (size <= 0) {
    throw new Error('分块长度必须大于 0')
  }
  if (overlap < 0 || overlap >= size) {
    throw new Error('重叠长度必须小于分块长度')
  }

  const chars = Array.from(text)
  const chunks: TextChunk[] = []
  let start = 0
  let index = 0

  while (start < chars.length) {
    const windowEnd = Math.min(start + size, chars.length)
    const end = windowEnd === chars.length ? windowEnd : snapToBreak(chars, start, windowEnd)
    const trimmed = chars.slice(start, end).join('').trim()
    if (trimmed) {
      chunks.push({ index, text: trimmed, start, end })
      index += 1
    }
    if (end >= chars.length) break
    // 至少前进一个码点，防止标点收口后和重叠一起把起点推回去，造成死循环。
    const next = end - overlap
    start = next > start ? next : end
  }

  return chunks
}

/** 从窗口末尾往前找断句符。找不到就保持原窗口，保证块长仍接近 size。 */
function snapToBreak(chars: string[], start: number, windowEnd: number): number {
  const min = start + Math.floor((windowEnd - start) / 2)
  for (let i = windowEnd - 1; i >= min; i -= 1) {
    const ch = chars[i]
    if (ch && BREAK_CHARS.has(ch)) return i + 1
  }
  return windowEnd
}
