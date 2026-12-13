import { describe, expect, it } from 'vitest'
import { loadEditorScroll, saveEditorScroll, loadScrollPosition, saveScrollPosition } from '@renderer/stores/persist'

describe('编辑器阅读位置记忆', () => {
  it('写入后能读回，且与预览的滚动位置互不影响', () => {
    saveEditorScroll('C:\\docs\\scroll.md', 1234)
    expect(loadEditorScroll('C:\\docs\\scroll.md')).toBe(1234)
    // 预览那份仍是空的：两套记录用不同存储键
    expect(loadScrollPosition('C:\\docs\\scroll.md')).toBe(0)

    saveScrollPosition('C:\\docs\\scroll.md', 999)
    expect(loadScrollPosition('C:\\docs\\scroll.md')).toBe(999)
    expect(loadEditorScroll('C:\\docs\\scroll.md')).toBe(1234)
  })

  it('路径大小写与斜杠差异视为同一个文件', () => {
    saveEditorScroll('C:\\Docs\\Case.md', 42)
    expect(loadEditorScroll('c:/docs/case.md')).toBe(42)
  })

  it('未记录过的文件返回 0', () => {
    expect(loadEditorScroll('C:\\docs\\never-scrolled.md')).toBe(0)
  })
})
