import { describe, expect, it } from 'vitest'
import { countDocStats } from '@renderer/markdown/stats'

describe('countDocStats', () => {
  it('空文档全部为零', () => {
    expect(countDocStats('')).toEqual({
      words: 0,
      chars: 0,
      charsNoSpace: 0,
      lines: 0,
      paragraphs: 0
    })
  })

  it('中文按字计数，英文按词计数', () => {
    const stats = countDocStats('中文四个字\nhello world')
    expect(stats.words).toBe(5 + 2)
    expect(stats.lines).toBe(2)
    expect(stats.paragraphs).toBe(1)
  })

  it('字符数区分是否含空白', () => {
    const stats = countDocStats('a b c')
    expect(stats.chars).toBe(5)
    expect(stats.charsNoSpace).toBe(3)
  })

  it('段落按空行切分，忽略空白段', () => {
    const stats = countDocStats('# 标题\n\n第一段\n\n\n第二段\n\n')
    expect(stats.paragraphs).toBe(3)
    expect(stats.lines).toBe(8)
  })
})
