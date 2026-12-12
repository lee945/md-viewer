import { describe, expect, it } from 'vitest'
import { formatDraftTime, shouldOfferRecovery } from '@renderer/stores/drafts'

describe('shouldOfferRecovery', () => {
  it('只对当前文件提示恢复', () => {
    expect(shouldOfferRecovery({ originalPath: 'C:\\docs\\a.md' }, 'c:/docs/A.md')).toBe(true)
    expect(shouldOfferRecovery({ originalPath: 'C:\\docs\\a.md' }, 'C:\\docs\\b.md')).toBe(false)
  })

  it('没有草稿或没有当前文件时不提示', () => {
    expect(shouldOfferRecovery(null, 'C:\\docs\\a.md')).toBe(false)
    expect(shouldOfferRecovery({ originalPath: 'C:\\docs\\a.md' }, null)).toBe(false)
  })
})

describe('formatDraftTime', () => {
  const now = Date.parse('2026-12-13T01:00:00+08:00')

  it('一分钟内显示「刚刚」', () => {
    expect(formatDraftTime(now - 20_000, now)).toBe('刚刚')
  })

  it('分钟与小时级', () => {
    expect(formatDraftTime(now - 5 * 60_000, now)).toBe('5 分钟前')
    expect(formatDraftTime(now - 3 * 60 * 60_000, now)).toBe('3 小时前')
  })

  it('超过一天回落到具体时间', () => {
    const text = formatDraftTime(now - 48 * 60 * 60_000, now)
    expect(text).not.toMatch(/前$/)
    expect(text.length).toBeGreaterThan(0)
  })
})
