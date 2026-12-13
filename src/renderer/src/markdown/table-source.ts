/** 表格 Markdown 源码的结构化编辑：行列增删、列对齐。 */

export type TableAlign = '---' | ':---' | ':---:' | '---:'

export interface TableData {
  header: string[]
  aligns: TableAlign[]
  rows: string[][]
}

export type TableEdit =
  | { kind: 'insert-row'; index: number }
  | { kind: 'delete-row'; index: number }
  | { kind: 'insert-col'; index: number }
  | { kind: 'delete-col'; index: number }
  | { kind: 'align'; columns: number[]; align: TableAlign }
  /** 把数据行 from 移到插入边界 to（边界按移动前的坐标算，0..rows.length） */
  | { kind: 'move-row'; from: number; to: number }
  /** 把列 from 移到插入边界 to（0..header.length） */
  | { kind: 'move-col'; from: number; to: number }

const SEP_CELL = /^\s*:?-+:?\s*$/

/**
 * 把一行 `|a|b|` 转成完整表格源码（表头 + 分隔行 + 一个空数据行）。
 * 不像表格行时返回 null：必须以竖线开头和结尾、至少两列、至少有单元格非空。
 */
export function tableFromPipeRow(text: string): string | null {
  const trimmed = text.trim()
  if (!trimmed.startsWith('|') || !trimmed.endsWith('|')) return null
  // 至少两个 `|` 才可能是表格（`|a|` 这种单列表不收）
  if ((trimmed.match(/\|/g) ?? []).length < 3) return null
  if (/^\s*\|[\s|:-]*\|\s*$/.test(trimmed)) return null
  const cells = splitRow(trimmed)
  if (cells.length < 2) return null
  if (!cells.some((cell) => cell.length > 0)) return null
  const header = `| ${cells.join(' | ')} |`
  const sep = `| ${cells.map(() => '---').join(' | ')} |`
  const empty = `| ${cells.map(() => '').join(' | ')} |`
  return [header, sep, empty].join('\n')
}

/** 建表后光标应落的位置：表头首格内容的末尾（`| a |` 里 a 的右侧） */
export function tableRowCursorOffset(text: string): number {
  const cells = splitRow(text.trim())
  return 2 + (cells[0] ?? '').length
}

/** 建表弹层允许的行列范围（含表头行） */
export const TABLE_INSERT_MAX_ROWS = 50
export const TABLE_INSERT_MAX_COLS = 20

function clampSize(value: number, max: number): number {
  if (!Number.isFinite(value)) return 1
  return Math.min(max, Math.max(1, Math.round(value)))
}

/** 按行列数生成空表格源码：表头行 + 分隔行 +（rows - 1）个空数据行 */
export function buildTableSource(rows: number, cols: number): string {
  const rowCount = clampSize(rows, TABLE_INSERT_MAX_ROWS)
  const colCount = clampSize(cols, TABLE_INSERT_MAX_COLS)
  const blank = (): string[] => new Array(colCount).fill('')
  const data = Array.from({ length: rowCount - 1 }, blank)
  return serializeTable({ header: blank(), aligns: blank().map(() => '---'), rows: data })
}

export interface TableInsertPlan {
  /** 插到选区前的内容（用来和上方段落隔开一个空行） */
  prefix: string
  source: string
  /** 插到选区后的内容（和下方内容隔开） */
  suffix: string
  /** 表格首字符在文档里的位置 */
  tableFrom: number
  /** 表头首格内容起点的位置（建表后光标放这里） */
  cellFrom: number
}

/** 计算在 [from, to) 处插入表格的贴补：只在需要时补空行，别把已有空行叠成两行 */
export function planTableInsert(
  doc: string,
  from: number,
  to: number,
  rows: number,
  cols: number
): TableInsertPlan {
  const before = doc.slice(0, from)
  const after = doc.slice(to)
  const prefix = before === '' ? '' : before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n'
  const suffix = after === '' ? '' : after.startsWith('\n\n') ? '' : after.startsWith('\n') ? '\n' : '\n\n'
  const source = buildTableSource(rows, cols)
  const tableFrom = from + prefix.length
  // 空表头只有 `| ` 两个字符，光标落在首格内容位置（下一格前）
  return { prefix, source, suffix, tableFrom, cellFrom: tableFrom + 2 }
}

/** 按未转义的竖线拆分行；字面量 `\|` 保留在单元格里 */
function splitRow(line: string): string[] {
  let text = line.trim()
  if (text.startsWith('|')) text = text.slice(1)
  if (text.endsWith('|')) text = text.slice(0, -1)
  const cells: string[] = []
  let cur = ''
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (ch === '\\' && text[i + 1] === '|') {
      cur += '\\|'
      i++
      continue
    }
    if (ch === '|') {
      cells.push(cur.trim())
      cur = ''
      continue
    }
    cur += ch
  }
  cells.push(cur.trim())
  return cells
}

function toAlign(cell: string): TableAlign {
  const text = cell.trim()
  const left = text.startsWith(':')
  const right = text.endsWith(':')
  return left && right ? ':---:' : right ? '---:' : left ? ':---' : '---'
}

export function parseTableSource(source: string): TableData | null {
  const lines = source.split('\n').filter((line) => line.trim() !== '')
  if (lines.length < 2) return null
  const header = splitRow(lines[0])
  const sep = splitRow(lines[1])
  if (!sep.every((cell) => SEP_CELL.test(cell))) return null
  const cols = header.length
  const aligns: TableAlign[] = []
  for (let i = 0; i < cols; i++) aligns.push(sep[i] ? toAlign(sep[i]) : '---')
  const rows = lines.slice(2).map((line) => {
    const cells = splitRow(line).slice(0, cols)
    while (cells.length < cols) cells.push('')
    return cells
  })
  return { header, aligns, rows }
}

export function serializeTable(data: TableData): string {
  const line = (cells: string[]): string => `| ${cells.join(' | ')} |`
  const sep = data.header.map((_, i) => data.aligns[i] ?? '---')
  return [line(data.header), line(sep), ...data.rows.map(line)].join('\n')
}

function clone(data: TableData): TableData {
  return {
    header: [...data.header],
    aligns: [...data.aligns],
    rows: data.rows.map((row) => [...row])
  }
}

export function applyTableEdit(data: TableData, edit: TableEdit): TableData | null {
  const next = clone(data)
  const cols = next.header.length
  switch (edit.kind) {
    case 'insert-row': {
      if (edit.index < 0 || edit.index > next.rows.length) return null
      next.rows.splice(edit.index, 0, new Array(cols).fill(''))
      return next
    }
    case 'delete-row': {
      if (edit.index === -1) {
        // 删除表头：下一行顶上来当表头；没有数据行时不处理
        if (next.rows.length === 0) return null
        next.header = next.rows.shift() as string[]
        return next
      }
      if (edit.index < 0 || edit.index >= next.rows.length) return null
      next.rows.splice(edit.index, 1)
      return next
    }
    case 'insert-col': {
      if (edit.index < 0 || edit.index > cols) return null
      next.header.splice(edit.index, 0, '')
      next.aligns.splice(edit.index, 0, '---')
      for (const row of next.rows) row.splice(edit.index, 0, '')
      return next
    }
    case 'delete-col': {
      if (cols <= 1 || edit.index < 0 || edit.index >= cols) return null
      next.header.splice(edit.index, 1)
      next.aligns.splice(edit.index, 1)
      for (const row of next.rows) row.splice(edit.index, 1)
      return next
    }
    case 'align': {
      let changed = false
      for (const col of edit.columns) {
        if (col < 0 || col >= cols || next.aligns[col] === edit.align) continue
        next.aligns[col] = edit.align
        changed = true
      }
      return changed ? next : null
    }
    case 'move-row': {
      const count = next.rows.length
      if (edit.from < 0 || edit.from >= count) return null
      if (edit.to < 0 || edit.to > count) return null
      // 移到自己原来的位置或紧邻的下一个边界都是原地不动
      if (edit.to === edit.from || edit.to === edit.from + 1) return null
      const [row] = next.rows.splice(edit.from, 1)
      next.rows.splice(edit.to > edit.from ? edit.to - 1 : edit.to, 0, row)
      return next
    }
    case 'move-col': {
      if (edit.from < 0 || edit.from >= cols) return null
      if (edit.to < 0 || edit.to > cols) return null
      if (edit.to === edit.from || edit.to === edit.from + 1) return null
      const target = edit.to > edit.from ? edit.to - 1 : edit.to
      const dragCell = (cells: string[]): void => {
        const [value] = cells.splice(edit.from, 1)
        cells.splice(target, 0, value)
      }
      dragCell(next.header)
      dragCell(next.aligns)
      for (const row of next.rows) dragCell(row)
      return next
    }
  }
}
