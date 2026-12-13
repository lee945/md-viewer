import { describe, expect, it } from 'vitest'
import {
  applyTableEdit,
  parseTableSource,
  serializeTable,
  tableFromPipeRow,
  tableRowCursorOffset,
  type TableData
} from '@renderer/markdown/table-source'

const SAMPLE = '| A | B | C |\n| :--- | :---: | ---: |\n| 1 | 2 | 3 |\n| 4 | 5 | 6 |'

function parsed(source = SAMPLE): TableData {
  const data = parseTableSource(source)
  if (!data) throw new Error('parse failed')
  return data
}

describe('parseTableSource', () => {
  it('解析表头、对齐与数据行', () => {
    const data = parsed()
    expect(data.header).toEqual(['A', 'B', 'C'])
    expect(data.aligns).toEqual([':---', ':---:', '---:'])
    expect(data.rows).toEqual([
      ['1', '2', '3'],
      ['4', '5', '6']
    ])
  })

  it('转义竖线保留在单元格内', () => {
    const data = parsed('| A | B |\n| --- | --- |\n| a \\| b | c |')
    expect(data.rows[0]).toEqual(['a \\| b', 'c'])
  })

  it('序列化后可原样还原', () => {
    expect(serializeTable(parsed())).toBe(SAMPLE)
  })

  it('非表格返回 null', () => {
    expect(parseTableSource('hello')).toBeNull()
    expect(parseTableSource('| a | b |\nnot a separator')).toBeNull()
  })
})

describe('applyTableEdit', () => {
  it('在指定位置插入空行', () => {
    const next = applyTableEdit(parsed(), { kind: 'insert-row', index: 1 })
    expect(next?.rows).toEqual([
      ['1', '2', '3'],
      ['', '', ''],
      ['4', '5', '6']
    ])
  })

  it('删除表头时下一行顶上来', () => {
    const next = applyTableEdit(parsed(), { kind: 'delete-row', index: -1 })
    expect(next?.header).toEqual(['1', '2', '3'])
    expect(next?.rows).toEqual([['4', '5', '6']])
  })

  it('删除最后一行数据', () => {
    const next = applyTableEdit(parsed(), { kind: 'delete-row', index: 0 })
    expect(next?.rows).toEqual([['4', '5', '6']])
  })

  it('插入列同时补对齐标记', () => {
    const next = applyTableEdit(parsed(), { kind: 'insert-col', index: 1 })
    expect(next?.header).toEqual(['A', '', 'B', 'C'])
    expect(next?.aligns).toEqual([':---', '---', ':---:', '---:'])
    expect(next?.rows[0]).toEqual(['1', '', '2', '3'])
  })

  it('删除列', () => {
    const next = applyTableEdit(parsed(), { kind: 'delete-col', index: 0 })
    expect(next?.header).toEqual(['B', 'C'])
    expect(next?.rows[0]).toEqual(['2', '3'])
  })

  it('只有一列时不能删除', () => {
    const single = parsed('| A |\n| --- |\n| 1 |')
    expect(applyTableEdit(single, { kind: 'delete-col', index: 0 })).toBeNull()
  })

  it('批量修改列对齐', () => {
    const next = applyTableEdit(parsed(), { kind: 'align', columns: [0, 2], align: ':---:' })
    expect(next?.aligns).toEqual([':---:', ':---:', ':---:'])
  })

  it('对齐无变化时返回 null', () => {
    expect(applyTableEdit(parsed(), { kind: 'align', columns: [0], align: ':---' })).toBeNull()
  })

  it('越界操作返回 null', () => {
    expect(applyTableEdit(parsed(), { kind: 'insert-row', index: 9 })).toBeNull()
    expect(applyTableEdit(parsed(), { kind: 'delete-row', index: 5 })).toBeNull()
    expect(applyTableEdit(parsed(), { kind: 'insert-col', index: 9 })).toBeNull()
  })
})

describe('tableFromPipeRow（回车建表）', () => {
  it('两列以上生成表头、分隔行与一个空行', () => {
    expect(tableFromPipeRow('|a|b|')).toBe(
      ['| a | b |', '| --- | --- |', '|  |  |'].join('\n')
    )
  })

  it('两侧空格与空单元格保留', () => {
    expect(tableFromPipeRow('| a |  | c |')).toBe(
      ['| a |  | c |', '| --- | --- | --- |', '|  |  |  |'].join('\n')
    )
  })

  it('不足两列、缺竖线、纯分隔行都不算建表', () => {
    expect(tableFromPipeRow('|a|')).toBeNull()
    expect(tableFromPipeRow('a|b')).toBeNull()
    expect(tableFromPipeRow('| --- | --- |')).toBeNull()
    expect(tableFromPipeRow('普通文本')).toBeNull()
    expect(tableFromPipeRow('|  |  |')).toBeNull()
  })

  it('转义竖线留在单元格里', () => {
    const text = tableFromPipeRow('|a \\| b|c|')
    expect(text).toContain('| a \\| b | c |')
    expect(tableFromPipeRow('|a \\| b|c|')).not.toBeNull()
  })
})

describe('tableRowCursorOffset（建表后光标落点）', () => {
  it('落在首格内容末尾', () => {
    expect(tableRowCursorOffset('|a|b|')).toBe(3)
    expect(tableRowCursorOffset('| ab | c |')).toBe(4)
  })

  it('首格为空时落在格子开头', () => {
    expect(tableRowCursorOffset('|  | b |')).toBe(2)
  })

  it('转义竖线不切错单元格', () => {
    // 首格文本是 `a \| b`（6 个字符），落在其后 = 2 + 6
    expect(tableRowCursorOffset('|a \\| b|c|')).toBe(8)
  })
})
