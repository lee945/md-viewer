import { describe, expect, it } from 'vitest'
import { isContentDirty, normalizeNewlines } from '@shared/text'

describe('normalizeNewlines', () => {
  it('CRLF 与单独的 CR 都归一成 LF', () => {
    expect(normalizeNewlines('a\r\nb\rc\nd')).toBe('a\nb\nc\nd')
  })
})

describe('isContentDirty（换行符差异不算改动）', () => {
  it('完全相同 → 不脏', () => {
    expect(isContentDirty('a\nb', 'a\nb')).toBe(false)
  })

  it('磁盘是 CRLF、编辑器是 LF → 不脏', () => {
    expect(isContentDirty('a\nb', 'a\r\nb')).toBe(false)
  })

  it('真改了内容 → 脏', () => {
    expect(isContentDirty('a\nc', 'a\nb')).toBe(true)
    expect(isContentDirty('a\nb\n', 'a\r\nb')).toBe(true)
  })

  it('没有保存过内容 → 脏', () => {
    expect(isContentDirty('a', null)).toBe(true)
  })
})
