import MarkdownIt from 'markdown-it'
import taskLists from 'markdown-it-task-lists'
import footnote from 'markdown-it-footnote'
import markdownItKatex from '@vscode/markdown-it-katex'
import alertPlugin from './alerts'
import { resolveRelative, toAssetUrl } from './paths'
import { uniqueHeadingId } from './slug'

export interface MarkdownEnv {
  docPath: string
}

const LINE_ATTR_TYPES = new Set([
  'heading_open',
  'paragraph_open',
  'blockquote_open',
  'list_item_open',
  'table_open',
  'hr',
  'fence',
  'code_block'
])

export function createParser(): InstanceType<typeof MarkdownIt> {
  const md = new MarkdownIt({
    html: true,
    linkify: true,
    breaks: true,
    typographer: false
  })

  md.use(taskLists, { enabled: true, label: true })
  md.use(footnote)
  // $...$ 行内、$$...$$ 块级数学公式；错误不中断渲染，按红色原文显示
  md.use(markdownItKatex, { throwOnError: false, errorColor: '#cc0000' })
  // GitHub 风格提示块：> [!NOTE] 等
  md.use(alertPlugin)

  md.core.ruler.push('heading-ids', (state) => {
    const used = new Map<string, number>()
    for (let i = 0; i < state.tokens.length; i++) {
      if (state.tokens[i].type !== 'heading_open') continue
      const inline = state.tokens[i + 1]
      state.tokens[i].attrSet('id', uniqueHeadingId(used, inline?.content ?? ''))
    }
  })

  // 给块级 token 标注源码行范围，供分屏滚动同步做位置映射
  md.core.ruler.push('block-line-attrs', (state) => {
    for (const token of state.tokens) {
      if (!token.map || !LINE_ATTR_TYPES.has(token.type)) continue
      token.attrSet('data-line-start', String(token.map[0] + 1))
      token.attrSet('data-line-end', String(token.map[1] + 1))
    }
  })

  // fence/code_block 的默认渲染不输出 token 属性，需要手工注入到 <pre>
  for (const rule of ['fence', 'code_block'] as const) {
    const original = md.renderer.rules[rule]
    if (!original) continue
    md.renderer.rules[rule] = (tokens, idx, options, env, self) => {
      const token = tokens[idx]
      if (rule === 'fence') {
        const lang = (token.info ?? '').trim().split(/\s+/)[0].toLowerCase()
        if (lang === 'mermaid') {
          // 图表先占位，由预览/即时渲染异步渲染成 SVG（导出时也会替换）
          const start = token.attrGet('data-line-start') ?? ''
          const end = token.attrGet('data-line-end') ?? ''
          return `<div class="mermaid-block" data-mermaid="${encodeURIComponent(token.content)}" data-line-start="${start}" data-line-end="${end}"></div>\n`
        }
      }
      const start = token.attrGet('data-line-start')
      const end = token.attrGet('data-line-end')
      const html = original(tokens, idx, options, env, self)
      // 没有语法高亮时（未知语言 / 未指定语言）自己输出逐行包裹的 <code>：
      // 代码块行号依赖每行一个 .line 元素（Shiki 高亮结果本身已有）
      if (!/class="[^"]*\bshiki\b/.test(html)) {
        const lang = (token.info ?? '').trim().split(/\s+/)[0]
        const langClass = lang ? ` class="language-${md.utils.escapeHtml(lang)}"` : ''
        const body = token.content
          .replace(/\n$/, '')
          .split('\n')
          .map((line) => `<span class="line">${md.utils.escapeHtml(line)}</span>`)
          .join('\n')
        const attrs = start !== null && end !== null ? ` data-line-start="${start}" data-line-end="${end}"` : ''
        return `<pre${attrs}><code${langClass}>${body}</code></pre>\n`
      }
      if (start === null || end === null) return html
      return html.replace('<pre', `<pre data-line-start="${start}" data-line-end="${end}"`)
    }
  }

  // 表格外包一层横向滚动容器：table 自身保持 display:table，
  // 否则 thead/tbody 会各自成为匿名表格，表头与表体之间出现空隙
  const defaultTableOpen =
    md.renderer.rules.table_open ??
    ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options))
  const defaultTableClose =
    md.renderer.rules.table_close ??
    ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options))

  md.renderer.rules.table_open = (tokens, idx, options, env, self) =>
    `<div class="table-wrap">${defaultTableOpen(tokens, idx, options, env, self)}`
  md.renderer.rules.table_close = (tokens, idx, options, env, self) =>
    `${defaultTableClose(tokens, idx, options, env, self)}</div>`

  const defaultImage =
    md.renderer.rules.image ??
    ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options))

  md.renderer.rules.image = (tokens, idx, options, env, self) => {
    const token = tokens[idx]
    const srcValue = token.attrGet('src')
    const src = typeof srcValue === 'string' ? srcValue : null
    const docPath = (env as MarkdownEnv | undefined)?.docPath

    if (src && docPath && !/^[a-zA-Z][\w+.-]*:/.test(src) && !src.startsWith('//')) {
      const absolute = resolveRelative(docPath, src)
      if (absolute) token.attrSet('src', toAssetUrl(absolute))
    }
    // md-asset 自定义协议下 Chromium 的懒加载不会真正发起请求，只对远程图片启用
    if (/^https?:/i.test(String(token.attrGet('src') ?? ''))) token.attrSet('loading', 'lazy')

    return defaultImage(tokens, idx, options, env, self)
  }

  const defaultLink =
    md.renderer.rules.link_open ??
    ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options))

  md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
    const hrefValue = tokens[idx].attrGet('href')
    const href = typeof hrefValue === 'string' ? hrefValue : null
    if (href && /^https?:/i.test(href)) {
      tokens[idx].attrSet('rel', 'noopener noreferrer')
    }
    return defaultLink(tokens, idx, options, env, self)
  }

  return md
}

export const md = createParser()
