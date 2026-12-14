import DOMPurify from 'dompurify'

const ALLOWED_URI =
  /^(?:(?:https?|mailto|tel):|data:image\/(?:png|jpe?g|gif|webp|avif|svg\+xml);base64,|md-asset:|#|[^a-z]|[a-z+.\-]+(?:[^a-z+.\-:]|$))/i

export function sanitizeHtml(html: string): string {
  return DOMPurify.sanitize(html, {
    ALLOWED_URI_REGEXP: ALLOWED_URI,
    ADD_ATTR: ['target', 'rel', 'loading', 'data-line-start', 'data-line-end'],
    FORBID_TAGS: ['style', 'iframe', 'frame', 'object', 'embed', 'form'],
    FORBID_ATTR: ['srcset']
  })
}

/** markdown-it token 的最小结构（只关心类型与子节点） */
export interface MdTokenLike {
  type: string
  children?: MdTokenLike[] | null
}

/**
 * 这段 Markdown 里有没有「原始 HTML」。
 *
 * markdown-it 对正文里的 `<` 会转义，只有 raw HTML 才会产生 html_block / html_inline token；
 * 因此没有这俩 token 时，渲染结果里的标签全部来自 markdown-it 渲染器与插件（KaTeX、Shiki、toc），
 * 都是可信输出，可以跳过 DOMPurify —— 大文档里每个表格/公式块都净化一遍，占打开耗时一成多。
 */
export function hasRawHtmlToken(tokens: MdTokenLike[]): boolean {
  for (const token of tokens) {
    if (token.type === 'html_block' || token.type === 'html_inline') return true
    if (token.children && token.children.length > 0 && hasRawHtmlToken(token.children)) return true
  }
  return false
}

/** 需要时才净化：渲染结果里可能夹带用户原始 HTML 才走 DOMPurify */
export function sanitizeIfRawHtml(html: string, raw: boolean): string {
  return raw ? sanitizeHtml(html) : html
}

