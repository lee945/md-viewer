import type { MarkdownIt, StateCore, Token } from 'markdown-it'

/** GitHub 风格提示块：> [!NOTE] / [!TIP] / [!IMPORTANT] / [!WARNING] / [!CAUTION] */
export const ALERT_TITLES: Record<string, string> = {
  note: '注意',
  tip: '提示',
  important: '重要',
  warning: '警告',
  caution: '谨慎'
}

/** 首行形如 [!NOTE] 或 [!NOTE] 自定义标题 */
const ALERT_RE = /^\[!([A-Za-z]+)\][ \t]*([^\n]*)(?:\n|$)/

/** 构造渲染所需的 token；只填 renderer 会读取的字段 */
function makeToken(type: string, tag: string, nesting: number, content = '', attrs: [string, string][] | null = null): Token {
  return {
    type,
    tag,
    nesting,
    attrs,
    map: null,
    level: 0,
    children: type === 'inline' ? [] : null,
    content,
    markup: '',
    info: '',
    meta: null,
    block: true,
    hidden: false
  } as Token
}

/**
 * 把「首行是 [!TYPE] 的引用块」改写成带类型的提示块：
 *
 * > [!NOTE] 自定义标题
 * > 正文
 *
 * →
 *
 * <div class="markdown-alert markdown-alert-note">
 *   <p class="markdown-alert-title">自定义标题</p>
 *   <p>正文</p>
 * </div>
 */
export default function alertPlugin(md: MarkdownIt): void {
  // 在 inline 解析之前改写，标题里的行内语法（**加粗**、`代码`）才能照常生效
  md.core.ruler.before('inline', 'github-alert', (state: StateCore) => {
    const tokens = state.tokens
    for (let i = 0; i < tokens.length; i++) {
      if (tokens[i].type !== 'blockquote_open') continue
      const paraOpen = tokens[i + 1]
      const inline = tokens[i + 2]
      if (!paraOpen || paraOpen.type !== 'paragraph_open') continue
      if (!inline || inline.type !== 'inline') continue

      const match = ALERT_RE.exec(inline.content)
      if (!match) continue
      const kind = match[1].toLowerCase()
      const defaultTitle = ALERT_TITLES[kind]
      if (!defaultTitle) continue

      // 找到配对的 blockquote_close，把开闭标签都换成 div
      let depth = 0
      let close = -1
      for (let j = i; j < tokens.length; j++) {
        if (tokens[j].type === 'blockquote_open') depth++
        else if (tokens[j].type === 'blockquote_close') {
          depth--
          if (depth === 0) {
            close = j
            break
          }
        }
      }
      if (close === -1) continue

      tokens[i].tag = 'div'
      tokens[i].attrJoin('class', `markdown-alert markdown-alert-${kind}`)
      tokens[close].tag = 'div'

      const title = (match[2] ?? '').trim() || defaultTitle
      const titleTokens = [
        makeToken('paragraph_open', 'p', 1, '', [['class', 'markdown-alert-title']]),
        makeToken('inline', '', 0, title),
        makeToken('paragraph_close', 'p', -1)
      ]

      const body = inline.content.slice(match[0].length)
      const hasBody = body.trim().length > 0
      if (hasBody) {
        inline.content = body
        tokens.splice(i + 1, 0, ...titleTokens)
      } else {
        // 只有标记行：用标题替换掉空段落，避免多出一个空 <p>
        tokens.splice(i + 1, 3, ...titleTokens)
      }
    }
  })
}
