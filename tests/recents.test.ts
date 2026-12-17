import { describe, expect, it } from 'vitest'
import {
  keepOnlyTab,
  keepTabsUpTo,
  nextTabsAfterOpen,
  pruneRecent,
  pushRecent
} from '@renderer/stores/persist'
import type { RecentEntry } from '@shared/types'

const entry = (path: string, time = 0): RecentEntry => ({ path, time })

describe('pushRecent', () => {
  it('新条目进入队首', () => {
    const list = pushRecent([entry('a.md', 1)], entry('b.md', 2))
    expect(list.map((item) => item.path)).toEqual(['b.md', 'a.md'])
  })

  it('同路径去重并移到队首（大小写与分隔符不敏感）', () => {
    const list = pushRecent(
      [entry('a.md', 1), entry('C:\\docs\\A.md', 2)],
      entry('c:/docs/a.md', 3)
    )
    expect(list.map((item) => item.time)).toEqual([3, 1])
  })

  it('超过上限截断', () => {
    let list: RecentEntry[] = []
    for (let i = 0; i < 12; i += 1) list = pushRecent(list, entry(`f${i}.md`, i))
    expect(list).toHaveLength(10)
    expect(list[0]?.path).toBe('f11.md')
  })

  it('不修改入参', () => {
    const original = [entry('a.md', 1)]
    pushRecent(original, entry('b.md', 2))
    expect(original).toHaveLength(1)
  })
})

describe('pruneRecent', () => {
  it('剔除大小写、分隔符不同的同一路径', () => {
    expect(pruneRecent([entry('C:\\Docs\\a.md'), entry('b.md')], 'c:/docs/A.md')).toEqual([
      entry('b.md')
    ])
  })
})

describe('标签页批量关闭（纯函数）', () => {
  const TABS = ['C:\\Docs\\a.md', 'C:\\Docs\\b.md', 'C:\\docs\\c.md']

  it('keepOnlyTab 只留目标，大小写/分隔符不敏感', () => {
    expect(keepOnlyTab(TABS, 'c:/docs/B.md')).toEqual(['C:\\Docs\\b.md'])
    expect(keepOnlyTab(TABS, 'C:\\Docs\\a.md')).toEqual(['C:\\Docs\\a.md'])
  })

  it('keepOnlyTab 找不到目标时原样返回', () => {
    expect(keepOnlyTab(TABS, 'C:\\Docs\\zzz.md')).toEqual(TABS)
  })

  it('keepTabsUpTo 保留左侧（含自己）', () => {
    expect(keepTabsUpTo(TABS, 'C:\\Docs\\b.md')).toEqual(['C:\\Docs\\a.md', 'C:\\Docs\\b.md'])
    expect(keepTabsUpTo(TABS, 'C:\\Docs\\a.md')).toEqual(['C:\\Docs\\a.md'])
  })

  it('keepTabsUpTo 找不到时原样返回，最后一个也等于全部', () => {
    expect(keepTabsUpTo(TABS, 'C:\\Docs\\zzz.md')).toEqual(TABS)
    expect(keepTabsUpTo(TABS, 'C:\\docs\\c.md')).toEqual(TABS)
  })
})

describe('打开文档后的标签列表（nextTabsAfterOpen）', () => {
  const TABS = ['C:\\Docs\\a.md', 'C:\\Docs\\b.md']

  it('已经有这个标签时原样返回，replaceCurrent 也一样', () => {
    expect(nextTabsAfterOpen(TABS, 'C:\\Docs\\a.md', 'c:/docs/b.md', true)).toEqual(TABS)
    expect(nextTabsAfterOpen(TABS, 'C:\\Docs\\b.md', 'C:\\Docs\\a.md', false)).toEqual(TABS)
  })

  it('默认追加到末尾', () => {
    expect(nextTabsAfterOpen(TABS, 'C:\\Docs\\b.md', 'C:\\Docs\\c.md', false)).toEqual([
      ...TABS,
      'C:\\Docs\\c.md'
    ])
  })

  it('replaceCurrent 时替换当前文档所在的标签', () => {
    expect(nextTabsAfterOpen(TABS, 'C:\\Docs\\a.md', 'C:\\Docs\\c.md', true)).toEqual([
      'C:\\Docs\\c.md',
      'C:\\Docs\\b.md'
    ])
  })

  it('没有当前文档、或当前文档不在标签里时退化为追加', () => {
    expect(nextTabsAfterOpen(TABS, null, 'C:\\Docs\\c.md', true)).toEqual([...TABS, 'C:\\Docs\\c.md'])
    expect(nextTabsAfterOpen(TABS, 'C:\\Docs\\zzz.md', 'C:\\Docs\\c.md', true)).toEqual([
      ...TABS,
      'C:\\Docs\\c.md'
    ])
  })

  it('不修改入参', () => {
    const tabs = [...TABS]
    nextTabsAfterOpen(tabs, 'C:\\Docs\\a.md', 'C:\\Docs\\c.md', true)
    expect(tabs).toEqual(TABS)
  })
})
