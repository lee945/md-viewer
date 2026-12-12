/** 文内目录（[toc]）的标题模型与 HTML 生成，预览、即时渲染、导出共用 */

export const TOC_MARKER = '[toc]'

export interface TocHeading {
  level: number
  text: string
  id: string
}

/** 段落内容是否为目录占位符（允许两侧空白与引用前缀） */
export function isTocMarker(text: string): boolean {
  return text.replace(/^(?:[ \t]*>[ \t]?)+/, '').trim().toLowerCase() === TOC_MARKER
}

/** 去掉标题里的行内标记，得到纯文本标题（与编辑器大纲、锚点 id 保持一致） */
export function stripHeadingMarks(text: string): string {
  return text
    .replace(/^\s{0,3}#{1,6}\s*/, '')
    .replace(/\s+#+\s*$/, '')
    .replace(/[*_`~[\]]/g, '')
    .trim()
}

interface TocNode extends TocHeading {
  children: TocNode[]
}

function buildTree(headings: TocHeading[]): TocNode[] {
  const roots: TocNode[] = []
  const stack: TocNode[] = []
  for (const heading of headings) {
    const level = Math.min(Math.max(heading.level, 1), 6)
    const node: TocNode = { ...heading, level, children: [] }
    while (stack.length > 0 && stack[stack.length - 1].level >= level) stack.pop()
    if (stack.length > 0) stack[stack.length - 1].children.push(node)
    else roots.push(node)
    stack.push(node)
  }
  return roots
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function renderList(nodes: TocNode[]): string {
  const items = nodes.map((node) => {
    const label = escapeHtml(node.text) || '&nbsp;'
    const children = node.children.length > 0 ? renderList(node.children) : ''
    return `<li><a href="#${escapeHtml(node.id)}">${label}</a>${children}</li>`
  })
  return `<ul>${items.join('')}</ul>`
}

/** 生成目录 HTML；没有标题时返回空字符串 */
export function buildTocHtml(headings: TocHeading[]): string {
  const usable = headings.filter((heading) => heading.text.trim().length > 0 && heading.id.length > 0)
  if (usable.length === 0) return ''
  return `<nav class="markdown-toc">${renderList(buildTree(usable))}</nav>`
}
