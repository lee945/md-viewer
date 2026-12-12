export interface DocStats {
  /** 字数：中日韩字符逐字计数 + 拉丁/数字按词计数 */
  words: number
  /** 字符数（含空格与换行） */
  chars: number
  /** 字符数（不含空白） */
  charsNoSpace: number
  lines: number
  paragraphs: number
}

const CJK_RE = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uac00-\ud7af]/g
const LATIN_RE = /[A-Za-z0-9_@#$%&'’.\-+/]+/g

export function countDocStats(text: string): DocStats {
  if (!text) return { words: 0, chars: 0, charsNoSpace: 0, lines: 0, paragraphs: 0 }
  const cjk = text.match(CJK_RE)
  const latin = text.match(LATIN_RE)
  return {
    words: (cjk?.length ?? 0) + (latin?.length ?? 0),
    chars: text.length,
    charsNoSpace: text.replace(/\s/g, '').length,
    lines: text.split('\n').length,
    paragraphs: text.split(/\n\s*\n/).filter((block) => block.trim().length > 0).length
  }
}
