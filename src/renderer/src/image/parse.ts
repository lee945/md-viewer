export interface ParsedImageMarkdown {
  alt: string
  src: string
}

const PATTERN =
  /^!\[([^\]]*)\]\(\s*(?:<([^<>\r\n]*)>|([^()\s]+))(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)$/

/**
 * 解析「一整段就是一张图片」的 Markdown 文本。
 *
 * 用途：即时渲染里点图片会选中整段源码，此时 Ctrl+C 应当复制图片位图，
 * 而不是 `![说明](路径)` 这样的文本。只接受整段恰好是一张图片，别的情况返回 null，
 * 保证普通文字复制不受影响。
 */
export function parseImageMarkdown(text: string): ParsedImageMarkdown | null {
  const value = text.trim()
  if (!value.startsWith('![') || value.length > 4000 || /[\r\n]/.test(value)) return null

  const match = PATTERN.exec(value)
  if (!match) return null
  const src = match[2] ?? match[3] ?? ''
  if (!src) return null
  return { alt: match[1], src }
}
