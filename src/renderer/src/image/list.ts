import { resolveRelative, toAssetUrl } from '@renderer/markdown/paths'
import type { ImageRef } from '@renderer/stores/image.store'

/** 一次扫两种写法：Markdown 图片与原始 HTML 的 <img src> */
const IMAGE =
  /!\[([^\]]*)\]\(\s*(?:<([^<>\r\n]*)>|([^()\s]+))(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)|<img\b[^>]*?\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)')/gi

const FENCE = /^\s{0,3}(?:>\s*)*(`{3,}|~{3,})/

/** 把围栏代码块整段抹掉，免得把示例里的图片也算进来 */
function stripFences(source: string): string {
  const kept: string[] = []
  let fence: string | null = null
  for (const line of source.split('\n')) {
    const match = FENCE.exec(line)
    if (fence) {
      // 只有同字符、长度不短于开围栏的那一行才算收尾
      if (match && match[1][0] === fence[0] && match[1].length >= fence.length) fence = null
      kept.push('')
      continue
    }
    if (match) {
      fence = match[1]
      kept.push('')
      continue
    }
    kept.push(line)
  }
  return kept.join('\n')
}

function toSrc(raw: string, docPath: string | null): string | null {
  if (!raw) return null
  if (/^[a-zA-Z][\w+.-]*:/.test(raw) || raw.startsWith('//')) return raw
  const absolute = docPath ? resolveRelative(docPath, raw) : null
  return absolute ? toAssetUrl(absolute) : null
}

/**
 * 按文档顺序列出所有图片，给查看器的左右切换用。
 *
 * 代码块里当示例写的 `![](...)` 不算；行内图片与原始 HTML 里的 `<img src>` 都认。
 */
export function imageRefsFromSource(source: string, docPath: string | null): ImageRef[] {
  const list: ImageRef[] = []
  for (const match of stripFences(source).matchAll(IMAGE)) {
    const src = toSrc(match[2] ?? match[3] ?? match[4] ?? match[5] ?? '', docPath)
    if (src) list.push({ src, alt: match[1] ?? '' })
  }
  return list
}
