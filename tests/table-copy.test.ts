import { describe, expect, it } from 'vitest'
import {
  refineTableSource,
  sameTableData,
  tableSelectionCopy,
  tableToMarkdown
} from '@renderer/editor/table-copy'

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

  it('尖括号自动链接与显式链接是同一份数据', () => {
    const a = ['| 来源 | 基础 URL |', '| --- | --- |', '| GitHub | <https://github.com/> |'].join('\n')
    const b = ['| 来源 | 基础 URL |', '| --- | --- |', '| GitHub | [https://github.com/](https://github.com/) |'].join('\n')
    expect(sameTableData(a, b)).toBe(true)
  })

  it('裸链接与尖括号链接是同一份数据（渲染成同一个链接）', () => {
    const a = ['| 站 | 地址 |', '| --- | --- |', '| 示例 | https://example.com/a |'].join('\n')
    const b = ['| 站 | 地址 |', '| --- | --- |', '| 示例 | <https://example.com/a> |'].join('\n')
    expect(sameTableData(a, b)).toBe(true)
  })

  it('行内强调写法不同但渲染一致 → 相同', () => {
    const a = ['| 说明 | 值 |', '| --- | --- |', '| _斜体_ **粗体** | 1 |'].join('\n')
    const b = ['| 说明 | 值 |', '| --- | --- |', '| *斜体* __粗体__ | 1 |'].join('\n')
    expect(sameTableData(a, b)).toBe(true)
  })

  it('链接目标变了 → 不同（不是只看显示文字）', () => {
    const a = ['| 站 | 地址 |', '| --- | --- |', '| 示例 | [示例](https://example.com/a) |'].join('\n')
    const b = ['| 站 | 地址 |', '| --- | --- |', '| 示例 | [示例](https://example.com/b) |'].join('\n')
    expect(sameTableData(a, b)).toBe(false)
  })
})

/** 用「渲染后的表格 DOM 再序列化」模拟表格组件回写：旧写法会被换成新写法 */
function domRoundTrip(source: string): string {
  const table = document.createElement('table')
  // 简化版渲染：把尖括号链接变成 <a>，其余文本原样放进单元格
  const lines = source.split('\n')
  const cellsOf = (line: string): string[] =>
    line
      .trim()
      .replace(/^\|/, '')
      .replace(/\|$/, '')
      .split('|')
      .map((cell) => cell.trim())
  const html = (cell: string): string =>
    cell.replace(/<((?:https?:\/\/)[^\s>]+)>/g, (_all, url: string) => `<a href="${url}">${url}</a>`)
  const rows = lines.filter((_line, i) => i !== 1)
  table.innerHTML = rows
    .map((line, index) => {
      const tag = index === 0 ? 'th' : 'td'
      return `<tr>${cellsOf(line)
        .map((cell) => `<${tag}>${html(cell)}</${tag}>`)
        .join('')}</tr>`
    })
    .join('')
  return tableToMarkdown(table, source)
}

describe('refineTableSource（回写时保留原写法）', () => {
  it('只改了一个单元格时，其余单元格的 `<url>` 写法保持不变', () => {
    const source = [
      '| 来源 | 基础 URL | 备注 |',
      '| --- | --- | --- |',
      '| GitHub | <https://github.com/> | 待核实 |'
    ].join('\n')
    const fromDom = domRoundTrip(source).replace('待核实', '已核实')
    expect(fromDom).toContain('[https://github.com/](https://github.com/)')
    expect(refineTableSource(source, fromDom)).toContain('| GitHub | <https://github.com/> | 已核实 |')
  })

  it('真的改了内容的单元格按新内容写回', () => {
    const source = ['| 站 | 地址 |', '| --- | --- |', '| 示例 | <https://example.com/a> |'].join('\n')
    const updated = source.replace('<https://example.com/a>', '<https://example.com/b>')
    const refined = refineTableSource(source, domRoundTrip(updated))
    expect(refined).toContain('https://example.com/b')
    expect(refined).not.toContain('example.com/a')
  })

  it('列数对不上（表格结构变了）时原样返回 DOM 结果', () => {
    const source = ['| a | b |', '| --- | --- |', '| 1 | 2 |'].join('\n')
    const wider = ['| a | b | c |', '| --- | --- | --- |', '| 1 | 2 | 3 |'].join('\n')
    expect(refineTableSource(source, wider)).toBe(wider)
  })
})
