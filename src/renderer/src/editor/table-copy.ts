/** Rendered table helpers: DOM table and selection → Markdown source or plain text. */
import { md } from '@renderer/markdown/parser'
import { parseTableSource, serializeTable } from '@renderer/markdown/table-source'

/** 单元格内联 DOM → Markdown，保留常见行内格式 */
function inlineToMd(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return (node.nodeValue ?? '').replace(/\|/g, '\\|').replace(/\s+/g, ' ')
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return ''
  const el = node as HTMLElement
  const inner = Array.from(el.childNodes).map(inlineToMd).join('')
  switch (el.tagName) {
    case 'STRONG':
    case 'B':
      return inner.trim() ? `**${inner.trim()}**` : inner
    case 'EM':
    case 'I':
      return inner.trim() ? `*${inner.trim()}*` : inner
    case 'DEL':
    case 'S':
    case 'STRIKE':
      return inner.trim() ? `~~${inner.trim()}~~` : inner
    case 'CODE':
      return `\`${(el.textContent ?? '').replace(/\|/g, '\\|')}\``
    case 'BR':
      return '<br>'
    case 'A': {
      const href = el.getAttribute('href') ?? ''
      return `[${inner.trim() || href}](${href})`
    }
    case 'IMG':
      return `![${el.getAttribute('alt') ?? ''}](${el.getAttribute('src') ?? ''})`
    case 'SUB':
      return `<sub>${inner}</sub>`
    case 'SUP':
      return `<sup>${inner}</sup>`
    case 'MARK':
      return `<mark>${inner}</mark>`
    case 'KBD':
      return `<kbd>${inner}</kbd>`
    default:
      return inner
  }
}

/** 从源码分隔行解析对齐标记，序列化时沿用 */
function tableAligns(source: string): string[] {
  const delim = source.split('\n')[1]?.trim()
  if (!delim || !delim.includes('-')) return []
  return delim
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => {
      const text = cell.trim()
      const left = text.startsWith(':')
      const right = text.endsWith(':')
      return left && right ? ':---:' : right ? '---:' : left ? ':---' : '---'
    })
}

function cellMarkdown(cell: HTMLTableCellElement): string {
  return Array.from(cell.childNodes)
    .map(inlineToMd)
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
}

/** DOM 表格 → Markdown 源码，列数与对齐方式沿用原源码 */
export function tableToMarkdown(table: HTMLTableElement, source: string): string {
  const rows = Array.from(table.rows).map((row) =>
    Array.from(row.cells).map((cell) => cellMarkdown(cell as HTMLTableCellElement))
  )
  if (rows.length === 0) return source
  const aligns = tableAligns(source)
  const cols = Math.max(aligns.length, ...rows.map((row) => row.length), 1)
  const fit = (cells: string[]): string[] => {
    const out = cells.slice(0, cols)
    while (out.length < cols) out.push('')
    return out
  }
  const line = (cells: string[]): string => `| ${cells.join(' | ')} |`
  const separator = fit(aligns.length ? aligns : new Array(cols).fill('---'))
  const body = rows.slice(1).map(fit)
  return [line(fit(rows[0])), line(separator), ...body.map(line)].join('\n')
}

/** 单元格的可见纯文本（多格复制用：空白折叠成单个空格） */
function cellPlainText(cell: HTMLTableCellElement): string {
  return (cell.textContent ?? '').replace(/\s+/g, ' ').trim()
}

/**
 * 多格选区 → 制表符分隔的纯文本（每行一行，列按选区覆盖的列区间对齐）。
 * 不再生成 Markdown 表格源码，避免把表头行和 `| --- |` 一起带走。
 */
function tableSelectionToText(table: HTMLTableElement, range: Range): string | null {
  const rows = Array.from(table.rows)
  const picked: HTMLTableRowElement[] = []
  const colSet = new Set<number>()
  for (const row of rows) {
    let hit = false
    Array.from(row.cells).forEach((cell, index) => {
      if (!range.intersectsNode(cell)) return
      hit = true
      colSet.add(index)
    })
    if (hit) picked.push(row)
  }
  if (picked.length === 0) return null
  const min = Math.min(...Array.from(colSet))
  const max = Math.max(...Array.from(colSet))
  const lines = picked.map((row) => {
    const cells: string[] = []
    for (let i = min; i <= max; i++) {
      const cell = row.cells[i]
      cells.push(cell ? cellPlainText(cell) : '')
    }
    return cells.join('\t')
  })
  return lines.join('\n')
}

/**
 * 复制渲染表格里的选区。
 * 只选中一个单元格（或格内一段文字）时返回选中的纯文本；
 * 跨多个单元格时返回制表符分隔的纯文本（可直接粘进 Excel / 文本编辑器）。
 * 返回 null 表示本次不是可处理的表格选区。
 */
export function tableSelectionCopy(table: HTMLTableElement, range: Range): string | null {
  const rows = Array.from(table.rows)
  if (rows.length === 0) return null
  let selected = 0
  let only: HTMLTableCellElement | null = null
  for (const row of rows) {
    for (const cell of Array.from(row.cells)) {
      if (!range.intersectsNode(cell)) continue
      selected++
      only = cell
    }
  }
  if (selected === 0) return null
  if (selected === 1 && only !== null) {
    const text = range.toString()
    if (text.trim() !== '') return text
    // 选区里没有可读文字（例如图片单元格）时保留原 Markdown，避免复制成空内容
    return cellMarkdown(only) || null
  }
  return tableSelectionToText(table, range)
}

/** 会受写法影响渲染结果的字符：只有这些单元格才值得渲染一遍再比较 */
const MARKUP_CHARS = new Set(['<', '[', '*', '_', '`', '~', '&', '!', '\\'])

function collapse(text: string): string {
  return text.trim().replace(/\s+/g, ' ')
}

function hasMarkup(text: string): boolean {
  for (const ch of text) if (MARKUP_CHARS.has(ch)) return true
  return false
}

/** 单元格源码 → 渲染后的 HTML，作为「内容是否相同」的比较依据 */
function cellHtml(source: string): string {
  return collapse(md.renderInline(source))
}

/**
 * 两个单元格是不是同一份内容。
 * 源码写法可能不同但渲染结果一样：`<url>` / `[url](url)`、`_x_` / `*x*`、裸链接 / 尖括号链接……
 * 这类差异不该被当成内容改动写回文档。
 */
function sameCell(left: string, right: string): boolean {
  const a = collapse(left)
  const b = collapse(right)
  if (a === b) return true
  if (!hasMarkup(a) && !hasMarkup(b)) return false
  return cellHtml(a) === cellHtml(b)
}

/**
 * 两份表格源码的数据是否相同（忽略空格、分隔行写法、行内标记写法这类纯格式差异）。
 * 写回 DOM 前用它判断"是不是真的改了内容"：只改了格式就不该把文档标成已修改。
 */
export function sameTableData(a: string, b: string): boolean {
  const left = parseTableSource(a)
  const right = parseTableSource(b)
  if (!left || !right) return false
  if (serializeTable(left) === serializeTable(right)) return true
  if (left.header.length !== right.header.length || left.rows.length !== right.rows.length) return false
  if (left.aligns.some((align, i) => align !== right.aligns[i])) return false
  const leftRows = [left.header, ...left.rows]
  const rightRows = [right.header, ...right.rows]
  return leftRows.every((row, y) => row.every((cell, x) => sameCell(cell, rightRows[y][x])))
}

/**
 * 把 DOM 往返得到的表格源码贴回原源码：语义没变的单元格沿用原写法。
 * 用户只改一格时，别把整表的 `<url>`、`_x_` 之类写法顺手换掉。
 */
export function refineTableSource(original: string, serialized: string): string {
  const before = parseTableSource(original)
  const after = parseTableSource(serialized)
  if (!before || !after) return serialized
  if (before.header.length !== after.header.length || before.rows.length !== after.rows.length) {
    return serialized
  }
  const pick = (old: string, next: string): string => (sameCell(old, next) ? old : next)
  return serializeTable({
    header: before.header.map((cell, i) => pick(cell, after.header[i])),
    aligns: after.aligns,
    rows: before.rows.map((row, y) => row.map((cell, x) => pick(cell, after.rows[y][x])))
  })
}
