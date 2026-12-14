import { describe, expect, it } from 'vitest'
import { md } from '@renderer/markdown/parser'
import { hasRawHtmlToken, sanitizeHtml, sanitizeIfRawHtml } from '@renderer/markdown/sanitize'
import { renderMarkdown } from '@renderer/markdown/render'

const DOC = 'C:\\docs\\readme.md'

function rawHtml(source: string, inline = false): boolean {
  return hasRawHtmlToken(inline ? md.parseInline(source, {}) : md.parse(source, {}))
}

describe('hasRawHtmlToken', () => {
  it('普通 markdown 块不算原始 HTML', () => {
    expect(rawHtml('普通段落 **加粗** `code`')).toBe(false)
    expect(rawHtml('| a | b |\n| --- | --- |\n| 1 | 2 |')).toBe(false)
    expect(rawHtml('> 引用里的段落')).toBe(false)
    expect(rawHtml('# 标题')).toBe(false)
  })

  it('代码块里出现的标签是代码，不算原始 HTML', () => {
    expect(rawHtml('```html\n<div onclick="alert(1)">x</div>\n```')).toBe(false)
    expect(rawHtml('行内代码 `<script>`', true)).toBe(false)
  })

  it('自动链接由 markdown-it 生成，不算原始 HTML', () => {
    expect(rawHtml('<https://example.com>')).toBe(false)
    expect(rawHtml('邮件 <a@b.com>', true)).toBe(false)
  })

  it('块级与行内原始 HTML 都能识别', () => {
    expect(rawHtml('<div class="x">内容</div>')).toBe(true)
    expect(rawHtml('段落里 <span style="color:red">红</span>', true)).toBe(true)
    expect(rawHtml('<!-- 注释 -->')).toBe(true)
  })
})

describe('sanitizeIfRawHtml', () => {
  it('没有原始 HTML 时原样返回（跳过 DOMPurify）', () => {
    const html = '<table><tr><td>1</td></tr></table>'
    expect(sanitizeIfRawHtml(html, false)).toBe(html)
  })

  it('有原始 HTML 时照旧净化', () => {
    const dirty = '<img src="x" onerror="alert(1)"><script>alert(2)</script>'
    const clean = sanitizeIfRawHtml(dirty, true)
    expect(clean).not.toContain('onerror')
    expect(clean).not.toContain('<script')
    expect(sanitizeHtml(dirty)).toBe(clean)
  })
})

describe('渲染时的净化决策', () => {
  it('含原始 HTML 的文档仍然会被清洗', async () => {
    const html = await renderMarkdown('<script>alert(1)</script>\n\n<img src="x" onerror="alert(1)">', {
      docPath: DOC,
      preset: 'github',
      scheme: 'light'
    })
    expect(html).not.toContain('<script')
    expect(html).not.toContain('onerror')
  })

  it('纯 markdown 的表格照常渲染（走免净化通道）', async () => {
    const html = await renderMarkdown('| a | b |\n| --- | --- |\n| 1 | 2 |', {
      docPath: DOC,
      preset: 'github',
      scheme: 'light'
    })
    expect(html).toContain('<table')
    expect(html).toContain('<td>1</td>')
  })

  it('代码块里的标签以转义文本呈现，不会变成真标签', async () => {
    const html = await renderMarkdown('```html\n<script>alert(1)</script>\n```', {
      docPath: DOC,
      preset: 'github',
      scheme: 'light'
    })
    expect(html).not.toContain('<script>alert(1)</script>')
    expect(html).toContain('script')
  })
})
