import { describe, expect, it } from 'vitest'
import { buildTocHtml, isTocMarker, stripHeadingMarks, type TocHeading } from '@renderer/markdown/toc'
import { renderMarkdown } from '@renderer/markdown/render'

const DOC = 'C:\\docs\\readme.md'

describe('isTocMarker', () => {
  it('识别 [toc] 及大小写与引用前缀', () => {
    expect(isTocMarker('[toc]')).toBe(true)
    expect(isTocMarker('  [TOC]  ')).toBe(true)
    expect(isTocMarker('> [toc]')).toBe(true)
  })

  it('其他内容不算目录', () => {
    expect(isTocMarker('目录 [toc]')).toBe(false)
    expect(isTocMarker('[toc](x)')).toBe(false)
    expect(isTocMarker('')).toBe(false)
  })
})

describe('stripHeadingMarks', () => {
  it('去掉 # 与行内标记', () => {
    expect(stripHeadingMarks('## 标题 **加粗** `code`')).toBe('标题 加粗 code')
    expect(stripHeadingMarks('### 带尾井号 ###')).toBe('带尾井号')
  })

  it('还原反斜杠转义：包裹字符保留、反斜杠去掉', () => {
    expect(stripHeadingMarks('## 价格 \\$100')).toBe('价格 $100')
    expect(stripHeadingMarks('## 带 \\*星号\\* 的标题')).toBe('带 *星号* 的标题')
    expect(stripHeadingMarks('## 下划线 \\_不是斜体\\_')).toBe('下划线 _不是斜体_')
    expect(stripHeadingMarks('## 方括号 \\[x\\]')).toBe('方括号 [x]')
  })

  it('转义的反斜杠本身保留一个', () => {
    expect(stripHeadingMarks('## 路径 C:\\\\tmp')).toBe('路径 C:\\tmp')
  })

  it('非 ASCII 标点前的反斜杠是字面量，不当作转义', () => {
    expect(stripHeadingMarks('## 顿号 \\、 与逗号 \\，')).toBe('顿号 \\、 与逗号 \\，')
  })
})

describe('buildTocHtml', () => {
  const headings: TocHeading[] = [
    { level: 1, text: '一级', id: '一级' },
    { level: 2, text: '二级 A', id: '二级-a' },
    { level: 3, text: '三级', id: '三级' },
    { level: 2, text: '二级 B', id: '二级-b' }
  ]

  it('按层级嵌套，跳级不报错', () => {
    const html = buildTocHtml(headings)
    expect(html).toContain('<nav class="markdown-toc">')
    expect(html).toContain('href="#二级-a"')
    expect(html).toContain('<ul><li><a href="#一级">一级</a><ul>')
    // 三级嵌在二级 A 里
    expect(html).toMatch(/二级 A<\/a><ul><li><a href="#三级">/)
  })

  it('空标题列表返回空字符串', () => {
    expect(buildTocHtml([])).toBe('')
    expect(buildTocHtml([{ level: 1, text: '  ', id: 'x' }])).toBe('')
  })

  it('转义标题文本', () => {
    const html = buildTocHtml([{ level: 1, text: 'a < b & c', id: 't' }])
    expect(html).toContain('a &lt; b &amp; c')
  })
})

describe('[toc] 渲染', () => {
  it('段落 [toc] 变成目录，锚点与标题 id 一致', async () => {
    const source = '# 顶层\n\n[toc]\n\n## 子标题\n\n正文'
    const html = await renderMarkdown(source, { docPath: DOC, preset: 'github', scheme: 'light' })
    expect(html).toContain('class="markdown-toc"')
    expect(html).toContain('href="#顶层"')
    expect(html).toContain('href="#子标题"')
    expect(html).toContain('id="顶层"')
    expect(html).toContain('id="子标题"')
    expect(html).not.toContain('[toc]')
  })

  it('没有标题时保留原文', async () => {
    const html = await renderMarkdown('[toc]', { docPath: DOC, preset: 'github', scheme: 'light' })
    expect(html).toContain('[toc]')
    expect(html).not.toContain('markdown-toc')
  })

  it('标题里的行内标记在目录中去掉', async () => {
    const html = await renderMarkdown('# 标题\n\n[toc]\n\n### 带 **粗体** 的标题', {
      docPath: DOC,
      preset: 'github',
      scheme: 'light'
    })
    expect(html).toContain('带 粗体 的标题')
  })
})
