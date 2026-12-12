import { describe, expect, it } from 'vitest'
import { renderMarkdown } from '@renderer/markdown/render'
import { resolveRelative, toAssetUrl } from '@renderer/markdown/paths'

const DOC = 'C:\\docs\\readme.md'

describe('renderMarkdown', () => {
  it('渲染 GFM 表格与任务列表', async () => {
    const source = ['| a | b |', '| --- | --- |', '| 1 | 2 |', '', '- [x] 完成', '- [ ] 未完成'].join('\n')
    const html = await renderMarkdown(source, { docPath: DOC, preset: 'github', scheme: 'light' })
    expect(html).toMatch(/<table[ >]/)
    expect(html).toContain('type="checkbox"')
  })

  it('把相对图片路径改写为 md-asset 协议', async () => {
    const html = await renderMarkdown('![图](./assets/a.png)', { docPath: DOC, preset: 'github', scheme: 'light' })
    expect(html).toContain('md-asset://local/?p=')
    expect(html).toContain(encodeURIComponent('C:\\docs\\assets\\a.png'))
  })

  it('拒绝 script 与内联事件', async () => {
    const html = await renderMarkdown('<script>alert(1)</script>\n\n<img src="x" onerror="alert(1)">', {
      docPath: DOC,
      preset: 'github',
      scheme: 'light'
    })
    expect(html).not.toContain('<script')
    expect(html).not.toContain('onerror')
  })

  it('为标题生成唯一 id', async () => {
    const html = await renderMarkdown('# 标题\n\n## 标题', { docPath: DOC, preset: 'github', scheme: 'light' })
    expect(html).toContain('id="标题"')
    expect(html).toContain('id="标题-1"')
  })

  it('代码块使用 Shiki 高亮', async () => {
    const html = await renderMarkdown('```js\nconst a = 1\n```', { docPath: DOC, preset: 'github', scheme: 'dark' })
    expect(html.toLowerCase()).toContain('shiki')
  })

  it('段落内单个换行渲染为换行（Typora 风格）', async () => {
    const html = await renderMarkdown('第一行\n第二行', { docPath: DOC, preset: 'github', scheme: 'light' })
    expect(html).toContain('第一行<br')
    expect(html).toContain('第二行')
  })

  it('未加载语言时降级为普通代码块', async () => {
    const html = await renderMarkdown('```not-a-language\nhello\n```', { docPath: DOC, preset: 'github', scheme: 'light' })
    expect(html).toMatch(/<pre[^>]*><code/)
    expect(html).toContain('hello')
  })

  it('未高亮的代码块逐行包裹 .line（供行号计数）', async () => {
    const html = await renderMarkdown('```\n第一行\n第二行\n```', {
      docPath: DOC,
      preset: 'github',
      scheme: 'light'
    })
    expect(html).toContain('<span class="line">第一行</span>')
    expect(html).toContain('<span class="line">第二行</span>')
    expect(html).not.toContain('shiki')
  })

  it('高亮输出保留 Shiki 结构（自带 .line）', async () => {
    const html = await renderMarkdown('```js\nconst a = 1\n```', {
      docPath: DOC,
      preset: 'github',
      scheme: 'light'
    })
    expect(html).toContain('shiki')
    expect(html).toContain('class="line"')
  })

  it('围栏末尾换行不会多渲染一个空行（行号不错位）', async () => {
    const html = await renderMarkdown('```js\nconst a = 1\nconst b = 2\n```', {
      docPath: DOC,
      preset: 'github',
      scheme: 'light'
    })
    const lines = (html.match(/class="line"/g) ?? []).length
    expect(lines).toBe(2)
  })
})

describe('GitHub 风格提示块', () => {
  it('把 > [!NOTE] 渲染为带类型的提示块', async () => {
    const html = await renderMarkdown('> [!NOTE]\n> 正文内容', {
      docPath: DOC,
      preset: 'github',
      scheme: 'light'
    })
    expect(html).toContain('markdown-alert markdown-alert-note')
    expect(html).toContain('markdown-alert-title')
    expect(html).toContain('注意')
    expect(html).toContain('正文内容')
    expect(html).not.toContain('[!NOTE]')
  })

  it('支持自定义标题与行内语法', async () => {
    const html = await renderMarkdown('> [!WARNING] 请 **注意** 备份\n> 内容', {
      docPath: DOC,
      preset: 'github',
      scheme: 'light'
    })
    expect(html).toContain('markdown-alert-warning')
    expect(html).toContain('<strong>注意</strong>')
    expect(html).not.toContain('警告')
  })

  it('五种类型都识别，未知类型保持引用块', async () => {
    for (const kind of ['note', 'tip', 'important', 'warning', 'caution']) {
      const html = await renderMarkdown(`> [!${kind.toUpperCase()}]\n> x`, {
        docPath: DOC,
        preset: 'github',
        scheme: 'light'
      })
      expect(html).toContain(`markdown-alert-${kind}`)
    }
    const html = await renderMarkdown('> [!UNKNOWN]\n> x', {
      docPath: DOC,
      preset: 'github',
      scheme: 'light'
    })
    expect(html).toContain('<blockquote')
    expect(html).toContain('[!UNKNOWN]')
  })

  it('普通引用块不受影响', async () => {
    const html = await renderMarkdown('> 只是引用', { docPath: DOC, preset: 'github', scheme: 'light' })
    expect(html).toContain('<blockquote')
    expect(html).toContain('<p')
    expect(html).toContain('只是引用')
    expect(html).not.toContain('markdown-alert')
  })
})

describe('路径解析', () => {
  it('解析相对路径', () => {
    expect(resolveRelative(DOC, './assets/a.png')).toBe('C:\\docs\\assets\\a.png')
    expect(resolveRelative(DOC, '../img/a.png')).toBe('C:\\img\\a.png')
    expect(resolveRelative(DOC, '/abs/a.png')).toBe('C:\\abs\\a.png')
  })

  it('忽略带协议或锚点的地址', () => {
    expect(resolveRelative(DOC, 'https://example.com/a.png')).toBeNull()
    expect(resolveRelative(DOC, '#section')).toBeNull()
  })

  it('生成 md-asset URL', () => {
    expect(toAssetUrl('C:\\a b\\c.png')).toBe('md-asset://local/?p=' + encodeURIComponent('C:\\a b\\c.png'))
  })
})
