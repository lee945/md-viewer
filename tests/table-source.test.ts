import { describe, expect, it } from 'vitest'
import {
  applyTableEdit,
  buildTableSource,
  parseTableSource,
  planTableInsert,
  serializeTable,
  tableFromPipeRow,
  tableRowCursorOffset,
  TABLE_INSERT_MAX_COLS,
  TABLE_INSERT_MAX_ROWS,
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

describe('applyTableEdit 行列换位（拖拽）', () => {
  const THREE = '| A | B |\n| :--- | ---: |\n| 1 | 2 |\n| 3 | 4 |\n| 5 | 6 |'

  it('把第一行拖到最后（边界 3）', () => {
    const next = applyTableEdit(parsed(THREE), { kind: 'move-row', from: 0, to: 3 })
    expect(next?.rows).toEqual([
      ['3', '4'],
      ['5', '6'],
      ['1', '2']
    ])
  })

  it('把最后一行拖到最前（边界 0），表头不动', () => {
    const next = applyTableEdit(parsed(THREE), { kind: 'move-row', from: 2, to: 0 })
    expect(next?.header).toEqual(['A', 'B'])
    expect(next?.aligns).toEqual([':---', '---:'])
    expect(next?.rows).toEqual([
      ['5', '6'],
      ['1', '2'],
      ['3', '4']
    ])
  })

  it('往下拖一行（边界 2 = 越过下一行）', () => {
    const next = applyTableEdit(parsed(THREE), { kind: 'move-row', from: 0, to: 2 })
    expect(next?.rows.map((r) => r[0])).toEqual(['3', '1', '5'])
  })

  it('移到自己原位或紧邻边界不产生改动', () => {
    expect(applyTableEdit(parsed(THREE), { kind: 'move-row', from: 1, to: 1 })).toBeNull()
    expect(applyTableEdit(parsed(THREE), { kind: 'move-row', from: 1, to: 2 })).toBeNull()
  })

  it('行列换位越界返回 null', () => {
    expect(applyTableEdit(parsed(THREE), { kind: 'move-row', from: 3, to: 0 })).toBeNull()
    expect(applyTableEdit(parsed(THREE), { kind: 'move-row', from: 0, to: 4 })).toBeNull()
    expect(applyTableEdit(parsed(THREE), { kind: 'move-col', from: 2, to: 0 })).toBeNull()
  })

  it('列换位时表头、对齐标记、每行数据一起走', () => {
    const next = applyTableEdit(parsed(THREE), { kind: 'move-col', from: 0, to: 2 })
    expect(next?.header).toEqual(['B', 'A'])
    expect(next?.aligns).toEqual(['---:', ':---'])
    expect(next?.rows).toEqual([
      ['2', '1'],
      ['4', '3'],
      ['6', '5']
    ])
  })

  it('列换位后序列化能正常读回', () => {
    const next = applyTableEdit(parsed(THREE), { kind: 'move-col', from: 1, to: 0 })
    const text = serializeTable(next as TableData)
    expect(parseTableSource(text)).toEqual(next)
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

describe('buildTableSource（按行列数建空表）', () => {
  it('3 行 2 列 = 表头 + 分隔 + 2 个空行', () => {
    const text = buildTableSource(3, 2)
    expect(text.split('\n')).toEqual(['|  |  |', '| --- | --- |', '|  |  |', '|  |  |'])
    const data = parseTableSource(text)
    expect(data?.header).toEqual(['', ''])
    expect(data?.aligns).toEqual(['---', '---'])
    expect(data?.rows).toEqual([
      ['', ''],
      ['', '']
    ])
  })

  it('1 行 = 只有表头与分隔行', () => {
    expect(buildTableSource(1, 3).split('\n')).toEqual(['|  |  |  |', '| --- | --- | --- |'])
  })

  it('行列数被夹到合法范围', () => {
    expect(buildTableSource(0, 0).split('\n')).toEqual(['|  |', '| --- |'])
    expect(parseTableSource(buildTableSource(999, 999))).not.toBeNull()
    expect(parseTableSource(buildTableSource(999, 999))?.header).toHaveLength(TABLE_INSERT_MAX_COLS)
    expect(Number.isInteger(TABLE_INSERT_MAX_ROWS)).toBe(true)
  })
})

describe('planTableInsert（插入位置与空行贴补）', () => {
  it('空文档：不加空行', () => {
    const plan = planTableInsert('', 0, 0, 2, 2)
    expect(plan.prefix).toBe('')
    expect(plan.suffix).toBe('')
    expect(plan.tableFrom).toBe(0)
    expect(plan.cellFrom).toBe(2)
  })

  it('光标在空行里：与上下段落各隔一个空行，不叠出连续三行', () => {
    const doc = 'a\n\nb'
    // 光标在中间那个空行的行首
    const plan = planTableInsert(doc, 2, 2, 2, 2)
    expect(plan.prefix).toBe('\n')
    expect(plan.suffix).toBe('\n')
    const next = doc.slice(0, 2) + plan.prefix + plan.source + plan.suffix + doc.slice(2)
    expect(next).toBe('a\n\n|  |  |\n| --- | --- |\n|  |  |\n\nb')
    expect(next.includes('\n\n\n')).toBe(false)
    // 表格起点与首格光标跟着前缀走
    expect(next.slice(plan.tableFrom, plan.tableFrom + 4)).toBe('|  |')
    expect(plan.cellFrom).toBe(plan.tableFrom + 2)
  })

  it('夹在段落之间：上下各补一个空行', () => {
    const doc = 'a\nb'
    // 光标在 a 行末尾
    const plan = planTableInsert(doc, 1, 1, 2, 1)
    expect(plan.prefix).toBe('\n\n')
    expect(plan.suffix).toBe('\n')
    const next = doc.slice(0, 1) + plan.prefix + plan.source + plan.suffix + doc.slice(1)
    expect(next).toBe('a\n\n|  |\n| --- |\n|  |\n\nb')
    // 表格起点与首格光标跟着前缀走
    expect(next.slice(plan.tableFrom, plan.tableFrom + 4)).toBe('|  |')
    expect(plan.cellFrom).toBe(plan.tableFrom + 2)
  })

  it('选区被表格替换', () => {
    const doc = 'keep me'
    const plan = planTableInsert(doc, 0, 4, 1, 1)
    expect(plan.prefix).toBe('')
    expect(plan.suffix).toBe('\n\n')
    const next = plan.prefix + plan.source + plan.suffix + doc.slice(4)
    expect(next).toBe('|  |\n| --- |\n\n me')
  })
})
