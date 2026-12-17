import { describe, expect, it } from 'vitest'
import { sameTableData, tableSelectionCopy } from '@renderer/editor/table-copy'

function makeTable(): HTMLTableElement {
  const table = document.createElement('table')
  table.innerHTML = [
    '<thead><tr><th>项目</th><th>内容</th></tr></thead>',
    '<tbody>',
    '<tr><td>漏洞编号</td><td>V-8</td></tr>',
    '<tr><td>功能模块</td><td>配置备份恢复 + SNMP 配置</td></tr>',
    '</tbody>'
  ].join('')
  return table
}

function cellRange(table: HTMLTableElement, row: number, col: number): Range {
  const cell = table.rows[row].cells[col]
  const range = document.createRange()
  range.selectNodeContents(cell)
  return range
}

function firstText(cell: HTMLTableCellElement): Text {
  return cell.firstChild as Text
}

describe('tableSelectionCopy', () => {
  it('只选一个单元格时复制纯文本，不带表头和 Markdown 分隔行', () => {
    const table = makeTable()
    const range = cellRange(table, 2, 1)
    expect(tableSelectionCopy(table, range)).toBe('配置备份恢复 + SNMP 配置')
  })

  it('格内只框选一段文字时只复制这段文字', () => {
    const table = makeTable()
    const text = firstText(table.rows[2].cells[1])
    const range = document.createRange()
    range.setStart(text, 2)
    range.setEnd(text, 6)
    expect(tableSelectionCopy(table, range)).toBe('备份恢复')
  })

  it('单格里是行内代码时仍复制可见纯文本', () => {
    const table = makeTable()
    const cell = table.rows[1].cells[1]
    cell.innerHTML = '<code>GET /api</code>'
    const range = cellRange(table, 1, 1)
    expect(tableSelectionCopy(table, range)).toBe('GET /api')
  })

  it('跨单元格拖选时输出制表符分隔的纯文本，不带表头和竖线', () => {
    const table = makeTable()
    const row = table.rows[1]
    const range = document.createRange()
    range.setStart(firstText(row.cells[0]), 0)
    range.setEnd(firstText(row.cells[1]), (firstText(row.cells[1]).nodeValue ?? '').length)
    expect(tableSelectionCopy(table, range)).toBe('漏洞编号\tV-8')
  })

  it('跨多行多列时按行输出、Tab 分隔', () => {
    const table = makeTable()
    const range = document.createRange()
    range.setStart(firstText(table.rows[1].cells[0]), 0)
    range.setEnd(firstText(table.rows[2].cells[1]), (firstText(table.rows[2].cells[1]).nodeValue ?? '').length)
    expect(tableSelectionCopy(table, range)).toBe('漏洞编号\tV-8\n功能模块\t配置备份恢复 + SNMP 配置')
  })

  it('整表选中时也是纯文本（Tab 分列、换行分行）', () => {
    const table = makeTable()
    const range = document.createRange()
    range.selectNodeContents(table)
    expect(tableSelectionCopy(table, range)).toBe(
      ['项目\t内容', '漏洞编号\tV-8', '功能模块\t配置备份恢复 + SNMP 配置'].join('\n')
    )
  })

  it('取可见文本：单元格里被隐藏的标记不会混进来', () => {
    const table = makeTable()
    const cell = table.rows[1].cells[1]
    cell.innerHTML = 'V-<strong>8</strong>'
    expect(tableSelectionCopy(table, cellRange(table, 1, 1))).toBe('V-8')
  })

  it('没有落到任何单元格时返回 null', () => {
    const table = makeTable()
    const range = document.createRange()
    range.selectNodeContents(table.tHead?.rows[0].cells[0] as HTMLElement)
    const outside = document.createTextNode('x')
    table.parentElement?.append(outside)
    range.setStart(outside, 0)
    range.setEnd(outside, 1)
    expect(tableSelectionCopy(table, range)).toBeNull()
  })
})

describe('sameTableData（表格数据比较，忽略纯格式差异）', () => {
  it('只有分隔行写法不同 → 相同', () => {
    const compact = ['| a | b |', '|---|---|', '| 1 | 2 |'].join('\n')
    const spaced = ['| a | b |', '| --- | --- |', '| 1 | 2 |'].join('\n')
    expect(sameTableData(compact, spaced)).toBe(true)
  })

  it('单元格文本变了 → 不同', () => {
    const a = ['| a | b |', '|---|---|', '| 1 | 2 |'].join('\n')
    const b = ['| a | b |', '|---|---|', '| 1 | 3 |'].join('\n')
    expect(sameTableData(a, b)).toBe(false)
  })
})
