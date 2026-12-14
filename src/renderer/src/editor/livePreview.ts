import { ensureSyntaxTree, syntaxTree } from '@codemirror/language'
import { StateEffect, StateField, EditorSelection, type EditorState, type Range } from '@codemirror/state'
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
  WidgetType
} from '@codemirror/view'
import type { SyntaxNode } from '@lezer/common'
import type { ColorScheme } from '@shared/types'
import type { ThemePreset } from '@shared/themes'
import { md } from '@renderer/markdown/parser'
import { ensureLanguages, highlightCode, isLanguageLoaded } from '@renderer/markdown/highlighter'
import { hasRawHtmlToken, sanitizeHtml } from '@renderer/markdown/sanitize'
import { resolveRelative, toAssetUrl } from '@renderer/markdown/paths'
import { COMMON_LANGUAGES } from '@renderer/markdown/languages'
import { buildTocHtml, isTocMarker, stripHeadingMarks, type TocHeading } from '@renderer/markdown/toc'
import { uniqueHeadingId } from '@renderer/markdown/slug'
import {
  applyTableEdit,
  parseTableSource,
  serializeTable,
  type TableAlign,
  type TableEdit
} from '@renderer/markdown/table-source'
import katex from 'katex'
import { renderMermaidSvg, mermaidErrorMessage } from '@renderer/markdown/mermaid'
import { openImageMenu } from '@renderer/stores/image.store'
import { openImage } from '@renderer/image/actions'

export type LiveMode = 'ir' | 'wysiwyg'

export interface LiveTheme {
  preset: ThemePreset
  scheme: ColorScheme
  /** 代码块显示行号（阅读设置） */
  codeLineNumbers?: boolean
}

class BulletWidget extends WidgetType {
  toDOM(): HTMLElement {
    const span = document.createElement('span')
    span.className = 'cm-md-bullet'
    span.textContent = '•'
    return span
  }
  eq(): boolean {
    return true
  }
}

class CheckboxWidget extends WidgetType {
  constructor(
    private readonly checked: boolean,
    private readonly from: number,
    private readonly to: number
  ) {
    super()
  }
  eq(other: CheckboxWidget): boolean {
    return other.checked === this.checked && other.from === this.from && other.to === this.to
  }
  toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement('span')
    wrap.className = 'cm-md-checkbox'
    const box = document.createElement('input')
    box.type = 'checkbox'
    box.checked = this.checked
    box.addEventListener('click', (event) => {
      event.preventDefault()
      view.dispatch({
        changes: { from: this.from, to: this.to, insert: this.checked ? '[ ]' : '[x]' }
      })
    })
    wrap.appendChild(box)
    return wrap
  }
  ignoreEvent(): boolean {
    return true
  }
}

function fillImage(wrap: HTMLElement, src: string, alt: string): void {
  const img = document.createElement('img')
  img.alt = alt
  img.draggable = false
  const markBroken = (): void => {
    const span = document.createElement('span')
    span.className = 'img-error'
    const shortAlt = alt.length > 30 ? `${alt.slice(0, 30)}…` : alt
    span.textContent = shortAlt ? `[图片加载失败] ${shortAlt}` : '[图片加载失败]'
    if (alt) span.title = alt
    wrap.replaceChildren(span)
  }
  img.src = src
  // md-asset 自定义协议下 Chromium 的懒加载不会真正发起请求，只对远程图片启用
  if (/^https?:/i.test(src)) img.loading = 'lazy'

  // 看大图：双击 / Ctrl+点击（Ctrl+点击先于 widget 的 mousedown 拦下来，不会跳源码）
  img.addEventListener('dblclick', (event) => {
    event.preventDefault()
    event.stopPropagation()
    openImage({ src, alt })
  })
  img.addEventListener(
    'mousedown',
    (event) => {
      if (event.button !== 0 || !(event.ctrlKey || event.metaKey)) return
      event.preventDefault()
      event.stopPropagation()
      openImage({ src, alt })
    },
    true
  )
  img.addEventListener('contextmenu', (event) => {
    event.preventDefault()
    event.stopPropagation()
    openImageMenu({ src, alt, x: event.clientX, y: event.clientY })
  })

  wrap.appendChild(img)
  if (img.complete && img.naturalWidth === 0) markBroken()
  else img.addEventListener('error', markBroken, { once: true })
}

class ImageWidget extends WidgetType {
  constructor(
    private readonly src: string,
    private readonly alt: string,
    private readonly pos: number,
    private readonly end: number,
    private readonly mode: LiveMode
  ) {
    super()
  }
  eq(other: ImageWidget): boolean {
    return (
      other.src === this.src &&
      other.alt === this.alt &&
      other.pos === this.pos &&
      other.end === this.end &&
      other.mode === this.mode
    )
  }
  toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement('span')
    wrap.className = 'cm-md-image'
    fillImage(wrap, this.src, this.alt)
    // ir 模式选中整段源码（即刻看到带选区的源码行，Ctrl+C 复制的是图片位图）；wysiwyg 只落光标，避免整图被选区方框罩住
    wrap.addEventListener('mousedown', (event) => {
      if (event.button !== 0) return
      event.preventDefault()
      view.dispatch({
        selection:
          this.mode === 'ir' ? { anchor: this.pos, head: this.end } : { anchor: this.pos },
        scrollIntoView: true,
        userEvent: 'select'
      })
      // preventDefault 会挡掉默认聚焦，widget 本身又是 contenteditable=false，
      // 点完浏览器会把焦点还给 body；下一拍再聚焦，点完图片才能直接打字 / Ctrl+C
      window.setTimeout(() => view.focus(), 0)
    })
    return wrap
  }
}

/** 光标在图片行时，行下方挂一个块级图片预览，源码行保持真实文本可选中/编辑 */
class ImageBlockWidget extends WidgetType {
  constructor(
    private readonly src: string,
    private readonly alt: string,
    private readonly pos: number,
    private readonly end: number
  ) {
    super()
  }
  eq(other: ImageBlockWidget): boolean {
    return (
      other.src === this.src &&
      other.alt === this.alt &&
      other.pos === this.pos &&
      other.end === this.end
    )
  }
  toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement('div')
    wrap.className = 'cm-md-image-block'
    fillImage(wrap, this.src, this.alt)
    // 点块预览同样选中源码，Ctrl+C 复制图片位图
    wrap.addEventListener('mousedown', (event) => {
      if (event.button !== 0) return
      event.preventDefault()
      view.dispatch({
        selection: { anchor: this.pos, head: this.end },
        userEvent: 'select'
      })
      window.setTimeout(() => view.focus(), 0)
    })
    return wrap
  }
}

/** 行内脚注引用标记 [^label] → 上标 */
class FootnoteRefWidget extends WidgetType {
  constructor(private readonly index: number) {
    super()
  }
  eq(other: FootnoteRefWidget): boolean {
    return other.index === this.index
  }
  toDOM(): HTMLElement {
    const sup = document.createElement('sup')
    sup.className = 'cm-md-fn-ref'
    sup.textContent = `[${this.index}]`
    return sup
  }
}

/** 全文档标题：id 与侧栏大纲、markdown-it 的 heading-ids 规则保持一致 */
function headingsOf(state: EditorState): TocHeadingEntry[] {
  const doc = state.doc
  const tree = ensureSyntaxTree(state, doc.length, 150) ?? syntaxTree(state)
  const used = new Map<string, number>()
  const list: TocHeadingEntry[] = []
  tree.iterate({
    enter: (node) => {
      const match = /^(?:ATXHeading|SetextHeading)([1-6])$/.exec(node.name)
      if (!match) return
      const text = stripHeadingMarks(doc.lineAt(node.from).text)
      if (!text) return
      list.push({
        level: Number(match[1]),
        text,
        id: uniqueHeadingId(used, text),
        from: doc.lineAt(node.from).from
      })
    }
  })
  return list
}

interface TocHeadingEntry extends TocHeading {
  from: number
}

/** 文内目录：整段替换成标题列表，点条目跳到对应标题 */
class TocWidget extends WidgetType {
  constructor(
    private readonly html: string,
    private readonly from: number,
    private readonly entries: TocHeadingEntry[]
  ) {
    super()
  }
  eq(other: TocWidget): boolean {
    return other.html === this.html && other.from === this.from
  }
  toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement('div')
    wrap.className = 'cm-md-block cm-md-rendered markdown-body cm-md-toc'
    wrap.innerHTML = this.html
    wrap.addEventListener('click', (event) => {
      const anchor = (event.target as HTMLElement).closest('a')
      if (!anchor) return
      event.preventDefault()
      const href = anchor.getAttribute('href') ?? ''
      const id = href.startsWith('#') ? href.slice(1) : ''
      const entry = this.entries.find((item) => item.id === id)
      if (!entry) return
      view.dispatch({
        selection: { anchor: entry.from },
        effects: EditorView.scrollIntoView(entry.from, { y: 'start' })
      })
      view.focus()
    })
    // 点目录条目跳标题（链接不拦截）；点空白处回到源码态编辑
    revealOnMousedown(wrap, view, Math.min(this.from + 1, view.state.doc.length), true)
    return wrap
  }
}

/** 代码文本转义（用于逐行包裹成 .line 元素） */
function escapeHtmlForCode(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function copyButton(getText: () => string): HTMLButtonElement {
  const btn = document.createElement('button')
  btn.type = 'button'
  btn.className = 'copy-btn'
  btn.textContent = '复制'
  // 不抢走可编辑代码块的焦点：失焦写回会重建组件，click 来不及触发
  btn.addEventListener('mousedown', (event) => event.preventDefault())
  btn.addEventListener('click', (event) => {
    event.preventDefault()
    event.stopPropagation()
    void navigator.clipboard.writeText(getText()).then(() => {
      btn.textContent = '已复制'
      window.setTimeout(() => {
        btn.textContent = '复制'
      }, 1500)
    })
  })
  return btn
}

/** 点击渲染块落光标进源码块内，块随即切换回源码形态（选中/编辑） */
function revealOnMousedown(
  wrap: HTMLElement,
  view: EditorView,
  pos: number,
  keepInteractive: boolean
): void {
  wrap.addEventListener('mousedown', (event) => {
    if (event.button !== 0) return
    const target = event.target as HTMLElement
    if (target.closest('.copy-btn')) return
    // HTML 块内的原生交互元素（折叠面板、链接等）不拦截
    if (keepInteractive && target.closest('summary, a, button, input, select, textarea, video, audio')) {
      return
    }
    event.preventDefault()
    view.dispatch({ selection: { anchor: pos }, scrollIntoView: true })
    view.focus()
  })
}

/**
 * 代码块：Shiki 高亮 + 就地编辑（Typora 式）。
 * 渲染态普通点击/拖选走原生选区（可部分选中、就地改字），失焦写回源码；
 * Ctrl/Cmd+点击回到源码态改围栏/语言。
 */
class CodeBlockWidget extends WidgetType {
  private wrap: HTMLElement | null = null
  private view: EditorView | null = null
  constructor(
    private readonly code: string,
    private readonly html: string,
    private readonly contentFrom: number,
    private readonly firstContentLine: number,
    private readonly lang: string,
    // 整块文档范围与原始源码：写回前校验位置有效，序列化沿用原围栏/引用/缩进
    private readonly from: number,
    private readonly to: number,
    private readonly source: string,
    private readonly rebuild: (code: string) => string,
    /** 围栏代码块可改语言；缩进代码块没有围栏，传 null */
    private readonly rebuildWithLang: ((code: string, lang: string) => string) | null = null,
    /** 显示行号（阅读设置） */
    private readonly lineNumbers: boolean = false
  ) {
    super()
  }
  eq(other: CodeBlockWidget): boolean {
    // 位置必须比较：文档上方有增删时旧组件的位置会失效，写回会落错地方
    return (
      other.code === this.code &&
      other.html === this.html &&
      other.lang === this.lang &&
      other.from === this.from &&
      other.to === this.to &&
      other.source === this.source &&
      other.lineNumbers === this.lineNumbers
    )
  }
  /** 按点击纵坐标估算落在第几行代码，返回切换后应落光标的文档位置 */
  private targetFor(view: EditorView, wrap: HTMLElement, clientY: number): number {
    const pre = wrap.querySelector('pre')
    const codeEl = pre?.querySelector('code') ?? pre
    const lines = this.code.split('\n').length
    if (!pre || !codeEl || lines <= 0) return this.contentFrom
    const rect = pre.getBoundingClientRect()
    const style = getComputedStyle(codeEl)
    const lineHeight = parseFloat(style.lineHeight)
    const padTop = parseFloat(style.paddingTop) || 0
    if (!lineHeight) return this.contentFrom
    const index = Math.min(
      Math.max(Math.floor((clientY - rect.top - padTop) / lineHeight), 0),
      lines - 1
    )
    const doc = view.state.doc
    const lineNumber = Math.min(this.firstContentLine + index, doc.lines)
    return Math.max(doc.line(lineNumber).from, this.contentFrom)
  }
  /** 编辑中的文本：浏览器可能插入 <br> 或用块级元素表示换行，统一还原为 \n */
  private static editableText(pre: HTMLElement): string {
    let out = ''
    const walk = (node: Node): void => {
      if (node.nodeType === Node.TEXT_NODE) {
        out += node.nodeValue ?? ''
        return
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return
      const el = node as HTMLElement
      if (el.tagName === 'BR') {
        out += '\n'
        return
      }
      const block = /^(?:DIV|P)$/.test(el.tagName) && out !== '' && !out.endsWith('\n')
      if (block) out += '\n'
      for (const child of Array.from(el.childNodes)) walk(child)
    }
    for (const child of Array.from(pre.childNodes)) walk(child)
    return out
  }
  private commit(view: EditorView): void {
    const pre = this.wrap?.querySelector('pre')
    if (!pre || this.to > view.state.doc.length) return
    // 编辑期间文档若被外部改动，位置可能已失效，禁止盲写
    if (view.state.doc.sliceString(this.from, this.to) !== this.source) return
    const next = this.rebuild(CodeBlockWidget.editableText(pre))
    if (next === this.source) return
    view.dispatch({ changes: { from: this.from, to: this.to, insert: next } })
  }
  /** 组件被拆除时写回还在编辑的代码，避免切模式/换文件丢字（延后一拍，避开 CM 更新过程） */
  destroy(): void {
    const view = this.view
    if (!view) return
    window.setTimeout(() => {
      if (!view.dom.isConnected) return
      this.commit(view)
    }, 0)
  }
  /** 切换围栏语言：先把正在编辑的文本写回，再重建围栏行 */
  private setLanguage(view: EditorView, lang: string): void {
    if (!this.rebuildWithLang) return
    if (this.to > view.state.doc.length) return
    if (view.state.doc.sliceString(this.from, this.to) !== this.source) return
    const pre = this.wrap?.querySelector('pre')
    const code = pre ? CodeBlockWidget.editableText(pre) : this.code
    const next = this.rebuildWithLang(code, lang)
    if (next === this.source) return
    view.dispatch({
      changes: { from: this.from, to: this.to, insert: next },
      userEvent: 'input'
    })
  }
  /** 语言下拉：常用语言列表 + 自定义输入 */
  private openLangMenu(view: EditorView, host: HTMLElement, anchor: HTMLElement): void {
    host.querySelector('.code-lang-menu')?.remove()
    const menu = document.createElement('div')
    menu.className = 'code-lang-menu'
    const close = (): void => {
      menu.remove()
      document.removeEventListener('mousedown', onOutside, true)
      document.removeEventListener('keydown', onKey, true)
    }
    const onOutside = (event: MouseEvent): void => {
      if (!menu.contains(event.target as Node)) close()
    }
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        close()
      }
    }
    const pick = (lang: string): void => {
      close()
      this.setLanguage(view, lang)
    }
    // 自定义输入放最上面：列表可能要滚动，语言名不在列表里时不用往下找
    const custom = document.createElement('input')
    custom.className = 'code-lang-input'
    custom.placeholder = '输入语言名后回车'
    custom.value = this.lang
    custom.addEventListener('mousedown', (event) => event.stopPropagation())
    custom.addEventListener('keydown', (event) => {
      event.stopPropagation()
      if (event.key === 'Enter') {
        event.preventDefault()
        pick(custom.value.trim())
      }
    })
    menu.appendChild(custom)
    for (const choice of COMMON_LANGUAGES) {
      const item = document.createElement('button')
      item.type = 'button'
      item.className = 'code-lang-item'
      item.textContent = choice.label
      item.dataset['lang'] = choice.id
      if (choice.id === this.lang.toLowerCase()) item.classList.add('active')
      item.addEventListener('click', () => pick(choice.id))
      menu.appendChild(item)
    }
    host.appendChild(menu)
    const hostRect = host.getBoundingClientRect()
    menu.style.top = `${anchor.offsetTop + anchor.offsetHeight + 4}px`
    menu.style.left = `${Math.min(Math.max(0, anchor.offsetLeft), Math.max(0, hostRect.width - 180))}px`
    // 延后注册：当前这次点击不应立刻把菜单关掉
    setTimeout(() => {
      document.addEventListener('mousedown', onOutside, true)
      document.addEventListener('keydown', onKey, true)
    }, 0)
  }
  toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement('div')
    wrap.className = 'cm-md-block cm-md-rendered markdown-body cm-md-codeblock'
    this.wrap = wrap
    this.view = view
    const inner = document.createElement('div')
    inner.className = 'code-wrap'
    if (this.lineNumbers) inner.classList.add('code-lines')
    if (this.html) {
      inner.innerHTML = this.html
    } else {
      const pre = document.createElement('pre')
      const code = document.createElement('code')
      // 纯文本代码逐行包裹，才能和 Shiki 输出一样按 .line 画行号
      code.innerHTML = this.code
        .replace(/\n$/, '')
        .split('\n')
        .map((line) => `<span class="line">${escapeHtmlForCode(line)}</span>`)
        .join('\n')
      pre.appendChild(code)
      inner.appendChild(pre)
    }
    const pre = inner.querySelector('pre')
    if (pre) {
      pre.setAttribute('contenteditable', 'plaintext-only')
      pre.spellcheck = false
      // 行数变化时让 CM 重新量高，避免编辑中的代码盖住下方内容
      pre.addEventListener('input', () => view.requestMeasure())
    }
    if (this.rebuildWithLang) {
      // 语言标签：点开可选常用语言，也可以直接输入语言名
      const tag = document.createElement('button')
      tag.type = 'button'
      tag.className = 'code-lang-tag'
      tag.textContent = this.lang || 'text'
      tag.title = '切换代码块语言'
      tag.addEventListener('mousedown', (event) => event.preventDefault())
      tag.addEventListener('click', (event) => {
        event.preventDefault()
        event.stopPropagation()
        this.openLangMenu(view, inner, tag)
      })
      inner.appendChild(tag)
    } else if (this.lang) {
      // 缩进代码块没有围栏行可改，只作提示
      const tag = document.createElement('span')
      tag.className = 'code-lang-tag'
      tag.textContent = this.lang
      inner.appendChild(tag)
    }
    inner.appendChild(copyButton(() => pre?.textContent ?? this.code))
    wrap.appendChild(inner)
    wrap.addEventListener('focusout', (event) => {
      const next = event.relatedTarget as Node | null
      if (next && wrap.contains(next)) return
      this.commit(view)
    })
    wrap.addEventListener('keydown', (event) => {
      if (event.isComposing) return
      if (event.key === 'Escape') {
        event.preventDefault()
        ;(document.activeElement as HTMLElement | null)?.blur()
        return
      }
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === 's') {
        // 同步写回，让随后的 window 级 Ctrl+S 保存到最新内容（此处不阻断事件）
        this.commit(view)
      }
    })
    // 普通点击/拖选交给原生（可部分选中）；Ctrl/Cmd+点击回退源码态
    wrap.addEventListener('click', (event) => {
      if (!event.ctrlKey && !event.metaKey) return
      event.preventDefault()
      event.stopPropagation()
      const pos = this.targetFor(view, wrap, event.clientY)
      view.dispatch({ selection: { anchor: pos }, scrollIntoView: true })
      view.focus()
    })
    return wrap
  }
}

/** 表格 / HTML 块 / 脚注定义：直接复用 markdown-it 的渲染结果与 .markdown-body 样式 */
/** Mermaid 图表：异步渲染为 SVG；点击回到源码态编辑 */
class MermaidWidget extends WidgetType {
  constructor(
    private readonly code: string,
    private readonly from: number,
    private readonly scheme: ColorScheme
  ) {
    super()
  }
  eq(other: MermaidWidget): boolean {
    return other.code === this.code && other.from === this.from && other.scheme === this.scheme
  }
  toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement('div')
    wrap.className = 'cm-md-block cm-md-rendered cm-md-mermaid'
    const host = document.createElement('div')
    host.className = 'mermaid-svg'
    host.textContent = '图表渲染中…'
    wrap.appendChild(host)
    renderMermaidSvg(this.code, this.scheme)
      .then((svg) => {
        host.innerHTML = svg
        if (view.dom.isConnected) view.requestMeasure()
      })
      .catch((error) => {
        host.textContent = `Mermaid 渲染失败：${mermaidErrorMessage(error)}（点击查看源码）`
        if (view.dom.isConnected) view.requestMeasure()
      })
    wrap.addEventListener('mousedown', (event) => {
      if (event.button !== 0) return
      event.preventDefault()
      view.dispatch({ selection: { anchor: this.from }, scrollIntoView: true })
      view.focus()
    })
    return wrap
  }
}

/** 块级数学公式：整段替换为居中显示的公式，点击回到源码 */
class BlockMathWidget extends WidgetType {
  constructor(
    private readonly tex: string,
    private readonly from: number
  ) {
    super()
  }
  eq(other: BlockMathWidget): boolean {
    return other.tex === this.tex && other.from === this.from
  }
  toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement('div')
    wrap.className = 'cm-md-block cm-md-rendered cm-md-math-block'
    const inner = document.createElement('div')
    try {
      inner.innerHTML = katex.renderToString(this.tex, {
        displayMode: true,
        throwOnError: false
      })
    } catch {
      inner.textContent = `$$${this.tex}$$`
    }
    wrap.appendChild(inner)
    wrap.addEventListener('mousedown', (event) => {
      if (event.button !== 0) return
      event.preventDefault()
      view.dispatch({ selection: { anchor: this.from }, scrollIntoView: true })
      view.focus()
    })
    return wrap
  }
}

/** 行内/块级数学公式；点击（选区覆盖）时由插件撤掉替换，露出源码 */
class MathWidget extends WidgetType {
  constructor(
    private readonly tex: string,
    private readonly display: boolean,
    private readonly from: number,
    private readonly to: number
  ) {
    super()
  }
  eq(other: MathWidget): boolean {
    return (
      other.tex === this.tex &&
      other.display === this.display &&
      other.from === this.from &&
      other.to === this.to
    )
  }
  toDOM(view: EditorView): HTMLElement {
    const span = document.createElement('span')
    span.className = this.display ? 'cm-md-math cm-md-math-display' : 'cm-md-math'
    try {
      span.innerHTML = katex.renderToString(this.tex, {
        displayMode: this.display,
        throwOnError: false
      })
    } catch {
      span.textContent = this.display ? `$$${this.tex}$$` : `$${this.tex}$`
    }
    span.addEventListener('mousedown', (event) => {
      if (event.button !== 0) return
      event.preventDefault()
      view.dispatch({ selection: { anchor: this.from, head: this.to } })
      view.focus()
    })
    return span
  }
}


class RenderedHtmlWidget extends WidgetType {
  constructor(
    private readonly html: string,
    private readonly revealPos: number,
    private readonly interactive: boolean
  ) {
    super()
  }
  eq(other: RenderedHtmlWidget): boolean {
    return other.html === this.html && other.interactive === this.interactive
  }
  toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement('div')
    wrap.className = 'cm-md-block cm-md-rendered markdown-body'
    wrap.innerHTML = this.html
    for (const img of Array.from(wrap.querySelectorAll('img'))) {
      const remeasure = (): void => view.requestMeasure()
      img.addEventListener('load', remeasure, { once: true })
      img.addEventListener('error', remeasure, { once: true })
    }
    // 渲染块里的链接不能直接导航窗口：外链交给系统浏览器
    wrap.addEventListener('click', (event) => {
      const anchor = (event.target as HTMLElement).closest('a')
      if (!anchor) return
      event.preventDefault()
      const href = anchor.getAttribute('href')
      if (href && /^(https?:|mailto:|tel:)/i.test(href)) window.api.openExternal(href)
    })
    revealOnMousedown(wrap, view, this.revealPos, this.interactive)
    return wrap
  }
}

/** 单元格内联 DOM → Markdown，保留常见行内格式 */
function inlineToMd(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return (node.nodeValue ?? '').replace(/\|/g, '\\|').replace(/\s+/g, ' ')
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return ''
  const el = node as HTMLElement
  const inner = Array.from(el.childNodes).map(inlineToMd).join('')
  switch (el.tagName) {
    case 'STRONG':
    case 'B':
      return inner.trim() ? `**${inner.trim()}**` : inner
    case 'EM':
    case 'I':
      return inner.trim() ? `*${inner.trim()}*` : inner
    case 'DEL':
    case 'S':
    case 'STRIKE':
      return inner.trim() ? `~~${inner.trim()}~~` : inner
    case 'CODE':
      return `\`${(el.textContent ?? '').replace(/\|/g, '\\|')}\``
    case 'BR':
      return '<br>'
    case 'A': {
      const href = el.getAttribute('href') ?? ''
      return `[${inner.trim() || href}](${href})`
    }
    case 'IMG':
      return `![${el.getAttribute('alt') ?? ''}](${el.getAttribute('src') ?? ''})`
    case 'SUB':
      return `<sub>${inner}</sub>`
    case 'SUP':
      return `<sup>${inner}</sup>`
    case 'MARK':
      return `<mark>${inner}</mark>`
    case 'KBD':
      return `<kbd>${inner}</kbd>`
    default:
      return inner
  }
}

/** 从源码分隔行解析对齐标记，序列化时沿用 */
function tableAligns(source: string): string[] {
  const delim = source.split('\n')[1]?.trim()
  if (!delim || !delim.includes('-')) return []
  return delim
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => {
      const text = cell.trim()
      const left = text.startsWith(':')
      const right = text.endsWith(':')
      return left && right ? ':---:' : right ? '---:' : left ? ':---' : '---'
    })
}

function cellMarkdown(cell: HTMLTableCellElement): string {
  return Array.from(cell.childNodes)
    .map(inlineToMd)
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
}

/** DOM 表格 → Markdown 源码，列数与对齐方式沿用原源码 */
function tableToMarkdown(table: HTMLTableElement, source: string): string {
  const rows = Array.from(table.rows).map((row) =>
    Array.from(row.cells).map((cell) => cellMarkdown(cell as HTMLTableCellElement))
  )
  if (rows.length === 0) return source
  const aligns = tableAligns(source)
  const cols = Math.max(aligns.length, ...rows.map((row) => row.length), 1)
  const fit = (cells: string[]): string[] => {
    const out = cells.slice(0, cols)
    while (out.length < cols) out.push('')
    return out
  }
  const line = (cells: string[]): string => `| ${cells.join(' | ')} |`
  const separator = fit(aligns.length ? aligns : new Array(cols).fill('---'))
  const body = rows.slice(1).map(fit)
  return [line(fit(rows[0])), line(separator), ...body.map(line)].join('\n')
}

/**
 * 渲染表格里拖选的单元格 → Markdown 片段（表头 + 分隔行 + 选中的行/列）。
 * 整表选中时直接用 DOM 序列化整表；只框选部分行/列时按列区间裁剪，
 * 让复制结果仍是可直接粘回文档的 Markdown 表格，而不是制表符纯文本。
 */
function tableSelectionToMarkdown(
  table: HTMLTableElement,
  range: InstanceType<typeof window.Range>,
  source: string
): string | null {
  const rows = Array.from(table.rows)
  if (rows.length === 0) return null
  const hit = new Set<HTMLTableRowElement>()
  const colSet = new Set<number>()
  let selected = 0
  let total = 0
  for (const row of rows) {
    total += row.cells.length
    Array.from(row.cells).forEach((cell, index) => {
      if (!range.intersectsNode(cell)) return
      hit.add(row)
      colSet.add(index)
      selected++
    })
  }
  if (selected === 0) return null
  if (selected >= total) return tableToMarkdown(table, source)
  const cols: number[] = []
  const min = Math.min(...Array.from(colSet))
  const max = Math.max(...Array.from(colSet))
  for (let i = min; i <= max; i++) cols.push(i)
  const aligns = tableAligns(source)
  const line = (cells: string[]): string => `| ${cells.join(' | ')} |`
  const pick = (row: HTMLTableRowElement): string[] =>
    cols.map((i) => {
      const cell = row.cells[i]
      return cell ? cellMarkdown(cell as HTMLTableCellElement) : ''
    })
  const out = [line(pick(rows[0])), line(cols.map((i) => aligns[i] ?? '---'))]
  for (const row of rows.slice(1)) {
    if (hit.has(row)) out.push(line(pick(row)))
  }
  return out.join('\n')
}

/**
 * 表格：渲染结果里的单元格可直接编辑（Typora 式），失焦/回车/Esc 时写回 Markdown。
 * 编辑期间不改文档，避免组件重建打断输入法组合；Ctrl/Cmd+点击回退源码态调整结构。
 */

/** 表格工具条操作后，等组件重建再把焦点放回目标单元格 */
let pendingTableFocus: { from: number; row: number; col: number } | null = null

/**
 * 新建表格后把焦点放进首个单元格（由 insertTable 调用）。
 * 分屏/源码模式下没有表格组件来消费，超时作废，避免之后切回即时渲染时莫名抢焦点。
 */
export function requestTableFocus(from: number, row = 0, col = 0): void {
  pendingTableFocus = { from, row, col }
  window.setTimeout(() => {
    if (pendingTableFocus?.from === from) pendingTableFocus = null
  }, 600)
}

/** 选区当前所在单元格：row 为视觉行号（表头 0），col 为列号 */
function selectionCell(table: HTMLTableElement): { row: number; col: number } | null {
  const sel = window.getSelection()
  const node = sel?.anchorNode
  const el = node instanceof Element ? node : node?.parentElement
  const cell = el?.closest('th, td') as HTMLTableCellElement | null
  if (!cell || !table.contains(cell)) return null
  const row = Array.prototype.indexOf.call(table.rows, cell.parentElement)
  return row >= 0 ? { row, col: cell.cellIndex } : null
}

/** 选区跨到的所有列；没有多列选区时退回到当前列 */
function selectionColumns(table: HTMLTableElement, fallback: number): number[] {
  const sel = window.getSelection()
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return [fallback]
  const range = sel.getRangeAt(0)
  const cols = new Set<number>()
  for (const row of Array.from(table.rows)) {
    Array.from(row.cells).forEach((cell, index) => {
      if (range.intersectsNode(cell)) cols.add(index)
    })
  }
  return cols.size ? Array.from(cols).sort((a, b) => a - b) : [fallback]
}

function focusTableCell(table: HTMLTableElement, row: number, col: number): void {
  const tr = table.rows[Math.max(0, Math.min(row, table.rows.length - 1))]
  const cell = tr?.cells[Math.max(0, Math.min(col, tr.cells.length - 1))]
  if (!cell) return
  table.focus()
  const range = document.createRange()
  range.selectNodeContents(cell)
  range.collapse(false)
  const selection = window.getSelection()
  selection?.removeAllRanges()
  selection?.addRange(range)
}

class TableWidget extends WidgetType {
  private wrap: HTMLElement | null = null
  private activeCell: { row: number; col: number } | null = null
  private view: EditorView | null = null
  constructor(
    private readonly html: string,
    private readonly source: string,
    private readonly from: number,
    private readonly to: number
  ) {
    super()
  }
  eq(other: TableWidget): boolean {
    // 位置也必须比较：文档上方有增删时旧组件的位置会失效，提交会写错地方
    return (
      other.html === this.html &&
      other.source === this.source &&
      other.from === this.from &&
      other.to === this.to
    )
  }
  ignoreEvent(event: Event): boolean {
    return !(
      event instanceof MouseEvent &&
      event.type === 'mousedown' &&
      (event.ctrlKey || event.metaKey)
    )
  }
  private commit(view: EditorView): void {
    const table = this.wrap?.querySelector('table')
    if (!table || this.to > view.state.doc.length) return
    // 编辑期间文档若被外部改动，位置可能已失效，禁止盲写
    if (view.state.doc.sliceString(this.from, this.to) !== this.source) return
    const next = tableToMarkdown(table as HTMLTableElement, this.source)
    if (next === this.source) return
    view.dispatch({ changes: { from: this.from, to: this.to, insert: next } })
  }
  /** 结构化编辑：先按当前 DOM 序列化（吸收未提交的单元格改动），改源码后整块替换 */
  private applyEdit(
    view: EditorView,
    edit: TableEdit,
    focus: { row: number; col: number }
  ): void {
    if (this.to > view.state.doc.length) return
    // 位置失效（文档被外部改动）时禁止盲写
    if (view.state.doc.sliceString(this.from, this.to) !== this.source) return
    const table = this.wrap?.querySelector('table') as HTMLTableElement | null
    if (!table) return
    const current = tableToMarkdown(table, this.source)
    const data = parseTableSource(current)
    if (!data) return
    const next = applyTableEdit(data, edit)
    if (!next) return
    const text = serializeTable(next)
    if (text === current) return
    pendingTableFocus = { from: this.from, row: focus.row, col: focus.col }
    view.dispatch({
      changes: { from: this.from, to: this.to, insert: text },
      userEvent: 'input'
    })
  }
  /** 表头上方的浮动工具条：行列增删 + 当前列（或多选列）对齐 */
  private buildBar(view: EditorView, table: HTMLTableElement): HTMLElement {
    const bar = document.createElement('div')
    bar.className = 'cm-md-table-bar'
    bar.setAttribute('role', 'toolbar')
    bar.contentEditable = 'false'
    const cell = (): { row: number; col: number } | null => this.activeCell ?? selectionCell(table)
    const button = (
      label: string,
      title: string,
      run: () => void,
      align?: TableAlign
    ): HTMLButtonElement => {
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.tabIndex = -1
      btn.textContent = label
      btn.title = title
      if (align) btn.dataset.align = align
      btn.addEventListener('click', run)
      return btn
    }
    const sep = (): HTMLElement => {
      const el = document.createElement('span')
      el.className = 'cm-md-table-bar-sep'
      return el
    }
    bar.append(
      button('＋行', '在下方插入行（Ctrl+Enter）', () => {
        const c = cell()
        if (!c) return
        this.applyEdit(view, { kind: 'insert-row', index: c.row }, { row: c.row + 1, col: c.col })
      }),
      button('－行', '删除当前行（Ctrl+Shift+Backspace）', () => {
        const c = cell()
        if (!c) return
        const index = c.row === 0 ? -1 : c.row - 1
        this.applyEdit(view, { kind: 'delete-row', index }, { row: c.row, col: c.col })
      }),
      sep(),
      button('＋列', '在右侧插入列', () => {
        const c = cell()
        if (!c) return
        this.applyEdit(
          view,
          { kind: 'insert-col', index: c.col + 1 },
          { row: c.row, col: c.col + 1 }
        )
      }),
      button('－列', '删除当前列', () => {
        const c = cell()
        if (!c) return
        this.applyEdit(view, { kind: 'delete-col', index: c.col }, { row: c.row, col: c.col })
      }),
      sep(),
      button('左', '本列左对齐', () => this.alignTable(view, table, ':---'), ':---'),
      button('中', '本列居中对齐', () => this.alignTable(view, table, ':---:'), ':---:'),
      button('右', '本列右对齐', () => this.alignTable(view, table, '---:'), '---:')
    )
    // 按下工具条不转移焦点，选区与正在编辑的单元格保持不变
    bar.addEventListener('mousedown', (event) => {
      event.preventDefault()
      const c = selectionCell(table)
      if (c) this.activeCell = c
      this.syncBar(table, bar)
    })
    return bar
  }
  private alignTable(view: EditorView, table: HTMLTableElement, align: TableAlign): void {
    const c = this.activeCell ?? selectionCell(table)
    if (!c) return
    const columns = selectionColumns(table, c.col)
    this.applyEdit(view, { kind: 'align', columns, align }, { row: c.row, col: c.col })
  }
  private syncBar(table: HTMLTableElement, bar: HTMLElement): void {
    const data = parseTableSource(tableToMarkdown(table, this.source))
    const c = this.activeCell ?? selectionCell(table)
    if (!data || !c) return
    const current = data.aligns[Math.min(c.col, data.aligns.length - 1)]
    for (const btn of Array.from(bar.querySelectorAll<HTMLButtonElement>('button[data-align]'))) {
      btn.classList.toggle('active', btn.dataset.align === current)
    }
  }
  /**
   * 组件被拆除（切显示模式 / 换文件 / 上方有增删）时把还在编辑的单元格写回，
   * 否则「在单元格里打字后点菜单切模式」会丢字。延后一拍执行，避免在 CM 更新过程中 dispatch。
   */
  destroy(): void {
    const view = this.view
    if (!view) return
    window.setTimeout(() => {
      if (!view.dom.isConnected) return
      this.commit(view)
    }, 0)
  }
  toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement('div')
    wrap.className = 'cm-md-block cm-md-rendered markdown-body cm-md-table'
    wrap.innerHTML = this.html
    this.view = view
    this.wrap = wrap
    const table = wrap.querySelector('table') as HTMLTableElement | null
    if (!table) return wrap
    // 整表作为一个编辑宿主：拖选可以跨单元格连续进行（Typora 式）。
    // 若逐单元格设为宿主，原生选区会被钳制在单个单元格内
    table.setAttribute('contenteditable', 'plaintext-only')
    table.spellcheck = false
    for (const img of Array.from(wrap.querySelectorAll('img'))) {
      const remeasure = (): void => view.requestMeasure()
      img.addEventListener('load', remeasure, { once: true })
      img.addEventListener('error', remeasure, { once: true })
    }
    // 单元格里的链接交给系统浏览器，不进入编辑
    wrap.addEventListener('click', (event) => {
      const anchor = (event.target as HTMLElement).closest('a')
      if (!anchor) return
      event.preventDefault()
      const href = anchor.getAttribute('href')
      if (href && /^(https?:|mailto:|tel:)/i.test(href)) window.api.openExternal(href)
    })
    wrap.addEventListener('focusout', (event) => {
      const next = event.relatedTarget as Node | null
      if (next && wrap.contains(next)) return
      wrap.classList.remove('cm-md-table-active')
      this.commit(view)
    })
    const bar = this.buildBar(view, table)
    wrap.appendChild(bar)
    // 工具条贴着表格上沿浮动（块容器是满宽的，不能直接 right: 0）；
    // 表格比工具条窄时改为左缘对齐，免得工具条向左飘出表格外
    const placeBar = (): void => {
      if (!table.isConnected || !bar.isConnected) return
      const tableRect = table.getBoundingClientRect()
      const wrapRect = wrap.getBoundingClientRect()
      const barWidth = bar.getBoundingClientRect().width
      if (barWidth > tableRect.width) {
        bar.style.right = 'auto'
        bar.style.left = `${Math.round(tableRect.left - wrapRect.left)}px`
      } else {
        bar.style.left = 'auto'
        bar.style.right = `${Math.max(4, Math.round(wrapRect.right - tableRect.right))}px`
      }
    }
    placeBar()
    // 行拖拽换位：悬停表格左缘浮出手柄，按住上下拖动整行（表头固定在顶部，不能拖）
    let rowDrag: { from: number; to: number; pointerId: number } | null = null
    const rowHandles: HTMLElement[] = []
    const rowDragLine = document.createElement('div')
    rowDragLine.className = 'cm-md-drop-line'
    // 收窄后的引用：闭包里直接用 table 会丢非空收窄，也拿不到 this
    const tbl = table
    const widget = this
    /** 边界 = 视觉行 visualRow 的下沿（table.rows 里第 0 行是表头） */
    const rowBoundaryY = (visualRow: number): number =>
      tbl.rows[Math.min(visualRow, tbl.rows.length - 1)].getBoundingClientRect().bottom
    const layoutRowHandles = (): void => {
      const tableRect = tbl.getBoundingClientRect()
      const wrapRect = wrap.getBoundingClientRect()
      // 表格左边有空位就放在表格外侧，没有就压进左边缘（至少还看得见）
      const left = Math.max(0, tableRect.left - wrapRect.left - 15)
      for (const handle of rowHandles) {
        const row = tbl.rows[Number(handle.dataset['row'])]
        if (!row) continue
        const rect = row.getBoundingClientRect()
        const height = Math.max(8, Math.min(12, rect.height - 8))
        handle.style.left = `${Math.round(left)}px`
        handle.style.top = `${Math.round(rect.top - wrapRect.top + (rect.height - height) / 2)}px`
        handle.style.height = `${Math.round(height)}px`
      }
    }
    const updateRowDrop = (clientY: number): void => {
      if (!rowDrag) return
      let boundary = 0
      for (let r = 0; r < tbl.rows.length; r++) {
        const rect = tbl.rows[r].getBoundingClientRect()
        if (clientY > rect.top + rect.height / 2) boundary = r + 1
      }
      // 最多落到最后一行下方：边界 index 与数据行插入位置一一对应（0..rows.length-1）
      boundary = Math.min(boundary, tbl.rows.length - 1)
      rowDrag.to = boundary
      const tableRect = tbl.getBoundingClientRect()
      const wrapRect = wrap.getBoundingClientRect()
      rowDragLine.style.left = `${Math.round(tableRect.left - wrapRect.left)}px`
      rowDragLine.style.width = `${Math.round(tableRect.width)}px`
      rowDragLine.style.top = `${Math.round(rowBoundaryY(boundary) - wrapRect.top - 1)}px`
      const noop = boundary === rowDrag.from || boundary === rowDrag.from + 1
      rowDragLine.classList.toggle('active', !noop)
    }
    function endRowDrag(commit: boolean): void {
      if (!rowDrag) return
      const { from, to } = rowDrag
      rowDrag = null
      window.removeEventListener('keydown', onRowDragKey, true)
      wrap.classList.remove('cm-md-row-dragging')
      rowDragLine.classList.remove('active')
      for (const row of Array.from(tbl.rows)) row.classList.remove('cm-md-row-moving')
      if (!commit) return
      if (to === from || to === from + 1) return
      const movedTo = to > from ? to - 1 : to
      // 焦点落到换位后的那一行（视觉行号 = 数据行号 + 1）
      widget.applyEdit(
        view,
        { kind: 'move-row', from, to },
        { row: movedTo + 1, col: widget.activeCell?.col ?? 0 }
      )
    }
    function onRowDragKey(event: KeyboardEvent): void {
      if (!rowDrag) {
        window.removeEventListener('keydown', onRowDragKey, true)
        return
      }
      if (event.key !== 'Escape') return
      event.preventDefault()
      endRowDrag(false)
    }
    const startRowDrag = (event: PointerEvent, visualRow: number): void => {
      if (event.button !== 0) return
      event.preventDefault()
      event.stopPropagation()
      rowDrag = { from: visualRow - 1, to: visualRow - 1, pointerId: event.pointerId }
      ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
      wrap.classList.add('cm-md-row-dragging', 'cm-md-row-hover')
      table.rows[visualRow]?.classList.add('cm-md-row-moving')
      layoutRowHandles()
      updateRowDrop(event.clientY)
      window.addEventListener('keydown', onRowDragKey, true)
    }
    // 至少要有两行数据才谈得上换位
    if (tbl.rows.length >= 3) {
      for (let r = 1; r < tbl.rows.length; r++) {
        const handle = document.createElement('div')
        handle.className = 'cm-md-row-handle'
        handle.title = '拖动整行换位（Esc 取消）'
        handle.dataset['row'] = String(r)
        handle.addEventListener('pointerdown', (event) => startRowDrag(event, r))
        handle.addEventListener('pointermove', (event) => {
          if (rowDrag && rowDrag.pointerId === event.pointerId) updateRowDrop(event.clientY)
        })
        handle.addEventListener('pointerup', (event) => {
          if (rowDrag && rowDrag.pointerId === event.pointerId) endRowDrag(true)
        })
        handle.addEventListener('pointercancel', () => endRowDrag(false))
        rowHandles.push(handle)
        wrap.append(handle)
      }
      wrap.append(rowDragLine)
      layoutRowHandles()
    }
    // 列拖拽换位：悬停表头顶部露出手柄，按住左右拖动整列（表头文字跟着走）
    let colDrag: { from: number; to: number; pointerId: number } | null = null
    const colHandles: HTMLElement[] = []
    const colDragLine = document.createElement('div')
    colDragLine.className = 'cm-md-drop-line cm-md-drop-line-col'
    const layoutColHandles = (): void => {
      const wrapRect = wrap.getBoundingClientRect()
      const header = tbl.rows[0]
      if (!header) return
      for (const handle of colHandles) {
        const cell = header.cells[Number(handle.dataset['col'])]
        if (!cell) continue
        const rect = cell.getBoundingClientRect()
        const width = Math.max(10, Math.min(26, rect.width - 8))
        handle.style.width = `${Math.round(width)}px`
        handle.style.left = `${Math.round(rect.left - wrapRect.left + (rect.width - width) / 2)}px`
        handle.style.top = `${Math.round(rect.top - wrapRect.top + 1)}px`
      }
    }
    const updateColDrop = (clientX: number): void => {
      if (!colDrag) return
      const header = tbl.rows[0]
      if (!header) return
      let boundary = 0
      for (let c = 0; c < header.cells.length; c++) {
        const rect = header.cells[c].getBoundingClientRect()
        if (clientX > rect.left + rect.width / 2) boundary = c + 1
      }
      boundary = Math.min(boundary, header.cells.length)
      colDrag.to = boundary
      const tableRect = tbl.getBoundingClientRect()
      const wrapRect = wrap.getBoundingClientRect()
      // 落到最右边界时贴着表格右缘画线
      const edge =
        boundary >= header.cells.length
          ? tableRect.right
          : header.cells[boundary].getBoundingClientRect().left
      colDragLine.style.left = `${Math.round(edge - wrapRect.left - 1)}px`
      colDragLine.style.top = `${Math.round(tableRect.top - wrapRect.top)}px`
      colDragLine.style.height = `${Math.round(tableRect.height)}px`
      const noop = boundary === colDrag.from || boundary === colDrag.from + 1
      colDragLine.classList.toggle('active', !noop)
    }
    function endColDrag(commit: boolean): void {
      if (!colDrag) return
      const { from, to } = colDrag
      colDrag = null
      window.removeEventListener('keydown', onColDragKey, true)
      wrap.classList.remove('cm-md-col-dragging')
      colDragLine.classList.remove('active')
      for (const row of Array.from(tbl.rows)) {
        row.cells[from]?.classList.remove('cm-md-col-moving')
      }
      if (!commit) return
      if (to === from || to === from + 1) return
      const movedTo = to > from ? to - 1 : to
      widget.applyEdit(
        view,
        { kind: 'move-col', from, to },
        { row: 0, col: movedTo }
      )
    }
    function onColDragKey(event: KeyboardEvent): void {
      if (!colDrag) {
        window.removeEventListener('keydown', onColDragKey, true)
        return
      }
      if (event.key !== 'Escape') return
      event.preventDefault()
      endColDrag(false)
    }
    const startColDrag = (event: PointerEvent, col: number): void => {
      if (event.button !== 0) return
      event.preventDefault()
      event.stopPropagation()
      colDrag = { from: col, to: col, pointerId: event.pointerId }
      ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
      wrap.classList.add('cm-md-col-dragging', 'cm-md-col-hover')
      for (const row of Array.from(tbl.rows)) row.cells[col]?.classList.add('cm-md-col-moving')
      layoutColHandles()
      updateColDrop(event.clientX)
      window.addEventListener('keydown', onColDragKey, true)
    }
    if ((tbl.rows[0]?.cells.length ?? 0) >= 2) {
      for (let c = 0; c < tbl.rows[0].cells.length; c++) {
        const handle = document.createElement('div')
        handle.className = 'cm-md-col-handle'
        handle.title = '拖动整列换位（Esc 取消）'
        handle.dataset['col'] = String(c)
        handle.addEventListener('pointerdown', (event) => startColDrag(event, c))
        handle.addEventListener('pointermove', (event) => {
          if (colDrag && colDrag.pointerId === event.pointerId) updateColDrop(event.clientX)
        })
        handle.addEventListener('pointerup', (event) => {
          if (colDrag && colDrag.pointerId === event.pointerId) endColDrag(true)
        })
        handle.addEventListener('pointercancel', () => endColDrag(false))
        colHandles.push(handle)
        wrap.append(handle)
      }
      wrap.append(colDragLine)
      layoutColHandles()
    }
    // 行列之间的插入标记：鼠标靠近行/列边界时浮出细条，点一下就地插入
    const colMark = document.createElement('div')
    colMark.className = 'cm-md-insert cm-md-insert-col'
    colMark.title = '在此插入列'
    const rowMark = document.createElement('div')
    rowMark.className = 'cm-md-insert cm-md-insert-row'
    rowMark.title = '在此插入行'
    wrap.append(colMark, rowMark)
    let hoverCol = -1
    let hoverRow = -1
    const EDGE = 5
    wrap.addEventListener('mousemove', (event) => {
      if (!table.isConnected) return
      const tableRect = table.getBoundingClientRect()
      const wrapRect = wrap.getBoundingClientRect()
      // 左缘悬停区：露出整行拖拽手柄；拖动期间不再显示插入标记
      const nearLeft = event.clientX >= tableRect.left - 20 && event.clientX <= tableRect.left + 2
      const inRows = event.clientY >= tableRect.top && event.clientY <= tableRect.bottom
      if (rowDrag || (nearLeft && inRows)) {
        wrap.classList.add('cm-md-row-hover')
        layoutRowHandles()
      } else {
        wrap.classList.remove('cm-md-row-hover')
      }
      if (rowDrag) return
      // 表头顶部一条窄区：露出整列拖拽手柄
      const headerRow = tbl.rows[0]
      const headerTop = headerRow ? headerRow.getBoundingClientRect().top : tableRect.top
      const overHeaderTop =
        event.clientX >= tableRect.left &&
        event.clientX <= tableRect.right &&
        event.clientY >= headerTop - 4 &&
        event.clientY <= headerTop + 12
      if (colDrag || overHeaderTop) {
        wrap.classList.add('cm-md-col-hover')
        layoutColHandles()
      } else {
        wrap.classList.remove('cm-md-col-hover')
      }
      if (colDrag) return
      const header = table.rows[0]
      // 列的候选边界：第一列左缘 + 每列右缘
      let bestCol = -1
      let bestColX = 0
      let bestColDist = EDGE + 1
      if (header) {
        for (let i = 0; i <= header.cells.length; i++) {
          const edge =
            i === 0
              ? header.cells[0].getBoundingClientRect().left
              : header.cells[i - 1].getBoundingClientRect().right
          const dist = Math.abs(event.clientX - edge)
          if (dist < bestColDist) {
            bestColDist = dist
            bestCol = i
            bestColX = edge
          }
        }
      }
      // 行的候选边界：第 0 行以下才有意义（表头上方塞行会顶掉表头）
      let bestRow = -1
      let bestRowY = 0
      let bestRowDist = EDGE + 1
      for (let r = 0; r < table.rows.length; r++) {
        const edge = table.rows[r].getBoundingClientRect().bottom
        const dist = Math.abs(event.clientY - edge)
        if (dist < bestRowDist) {
          bestRowDist = dist
          bestRow = r
          bestRowY = edge
        }
      }

      hoverCol = bestColDist <= EDGE && !overHeaderTop ? bestCol : -1
      hoverRow = bestRowDist <= EDGE ? bestRow : -1

      if (hoverCol >= 0) {
        colMark.classList.add('active')
        colMark.style.left = `${Math.round(bestColX - wrapRect.left - 4)}px`
        colMark.style.top = `${Math.round(tableRect.top - wrapRect.top)}px`
        colMark.style.height = `${Math.round(tableRect.height)}px`
      } else {
        colMark.classList.remove('active')
      }
      if (hoverRow >= 0) {
        rowMark.classList.add('active')
        rowMark.style.top = `${Math.round(bestRowY - wrapRect.top - 4)}px`
        rowMark.style.left = `${Math.round(tableRect.left - wrapRect.left)}px`
        rowMark.style.width = `${Math.round(tableRect.width)}px`
      } else {
        rowMark.classList.remove('active')
      }
    })
    wrap.addEventListener('mouseleave', () => {
      hoverCol = -1
      hoverRow = -1
      colMark.classList.remove('active')
      rowMark.classList.remove('active')
      if (!rowDrag) wrap.classList.remove('cm-md-row-hover')
    })
    colMark.addEventListener('mousedown', (event) => event.preventDefault())
    rowMark.addEventListener('mousedown', (event) => event.preventDefault())
    colMark.addEventListener('click', () => {
      if (hoverCol < 0) return
      const cell = this.activeCell ?? selectionCell(table)
      this.applyEdit(
        view,
        { kind: 'insert-col', index: hoverCol },
        { row: cell?.row ?? 0, col: hoverCol }
      )
    })
    rowMark.addEventListener('click', () => {
      if (hoverRow < 0) return
      const cell = this.activeCell ?? selectionCell(table)
      // 边界在第 r 行下方 = 数据行索引 r（含表头行下方那一档）
      this.applyEdit(
        view,
        { kind: 'insert-row', index: hoverRow },
        { row: hoverRow + 1, col: cell?.col ?? 0 }
      )
    })
    wrap.addEventListener('focusin', () => {
      wrap.classList.add('cm-md-table-active')
      placeBar()
      this.syncBar(table, bar)
    })
    wrap.addEventListener('mouseup', () => {
      const c = selectionCell(table)
      if (c) this.activeCell = c
      wrap.classList.add('cm-md-table-active')
      placeBar()
      this.syncBar(table, bar)
    })
    wrap.addEventListener('keydown', (event) => {
      if (event.isComposing) return
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key === 'Enter') {
        event.preventDefault()
        const c = selectionCell(table)
        if (c) {
          this.applyEdit(view, { kind: 'insert-row', index: c.row }, { row: c.row + 1, col: c.col })
        }
        return
      }
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key === 'Backspace') {
        event.preventDefault()
        const c = selectionCell(table)
        if (!c) return
        const index = c.row === 0 ? -1 : c.row - 1
        this.applyEdit(view, { kind: 'delete-row', index }, { row: c.row, col: c.col })
        return
      }
      if (event.key === 'Escape' || event.key === 'Enter') {
        event.preventDefault()
        ;(document.activeElement as HTMLElement | null)?.blur()
        return
      }
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === 's') {
        // 同步写回，让随后的 window 级 Ctrl+S 保存到最新内容（此处不阻断事件）
        this.commit(view)
        return
      }
      if (event.key === 'Tab') {
        event.preventDefault()
        const cells = Array.from(table.querySelectorAll('th, td')) as HTMLElement[]
        // 编辑宿主是整张表，activeElement 指向 table，当前单元格要从选区取
        const sel = window.getSelection()
        const anchor = sel?.anchorNode
        const anchorEl = anchor instanceof Element ? anchor : anchor?.parentElement
        const index = cells.indexOf(anchorEl?.closest('th, td') as HTMLElement)
        const target = cells[index + (event.shiftKey ? -1 : 1)]
        if (!target) {
          ;(document.activeElement as HTMLElement | null)?.blur()
          return
        }
        table.focus()
        const range = document.createRange()
        range.selectNodeContents(target)
        const selection = window.getSelection()
        selection?.removeAllRanges()
        selection?.addRange(range)
        this.activeCell = selectionCell(table)
      }
    })
    // 渲染表格里复制选中内容时给出 Markdown 源码，避免落入浏览器默认的制表符纯文本
    wrap.addEventListener('copy', (event) => {
      const sel = window.getSelection()
      if (!sel || sel.isCollapsed || sel.rangeCount === 0) return
      const range = sel.getRangeAt(0)
      if (!wrap.contains(range.startContainer) || !wrap.contains(range.endContainer)) return
      const md = tableSelectionToMarkdown(table, range, this.source)
      if (!md) return
      event.clipboardData?.setData('text/plain', md)
      // 不让 CodeMirror 的复制处理器再按状态选区覆盖
      event.stopPropagation()
      event.preventDefault()
    })
    // 工具条操作后把焦点放回目标单元格，便于继续输入
    if (pendingTableFocus && pendingTableFocus.from === this.from) {
      const target = pendingTableFocus
      pendingTableFocus = null
      window.requestAnimationFrame(() => {
        if (!table.isConnected) return
        focusTableCell(table, target.row, target.col)
        this.activeCell = { row: target.row, col: target.col }
        wrap.classList.add('cm-md-table-active')
        this.syncBar(table, bar)
      })
    }
    return wrap
  }
}

function resolveImage(src: string, docPath: string | null): string | null {
  if (!src) return null
  if (/^[a-zA-Z][\w+.-]*:/.test(src) || src.startsWith('//')) return src
  if (!docPath) return null
  const absolute = resolveRelative(docPath, src)
  return absolute ? toAssetUrl(absolute) : null
}

interface FootnoteDef {
  label: string
  index: number
  from: number
  to: number
  content: string
}

let footnoteCache: { state: EditorState; list: FootnoteDef[] } | null = null

/** 按行扫描脚注定义（[^label]: 内容，缩进行算作续行） */
function footnotesOf(state: EditorState): FootnoteDef[] {
  if (footnoteCache?.state === state) return footnoteCache.list
  const doc = state.doc
  const list: FootnoteDef[] = []
  const seen = new Set<string>()
  for (let n = 1; n <= doc.lines; n++) {
    const line = doc.line(n)
    const match = /^ {0,3}\[\^([^\]]+)\]:[ \t]?(.*)$/.exec(line.text)
    if (!match) continue
    const label = match[1].toLowerCase()
    if (seen.has(label)) continue
    seen.add(label)
    const parts = [match[2]]
    let end = n
    while (end < doc.lines) {
      const next = doc.line(end + 1).text
      if (!/^(?: {4,}|\t)/.test(next)) break
      parts.push(next.replace(/^(?: {4}|\t)/, ''))
      end++
    }
    list.push({
      label,
      index: list.length + 1,
      from: line.from,
      to: doc.line(end).to,
      content: parts.join('\n').trim()
    })
    n = end
  }
  footnoteCache = { state, list }
  return list
}

const fragmentCache = new Map<string, string>()
const FRAGMENT_CACHE_LIMIT = 200

function renderFragment(
  source: string,
  docPath: string | null,
  theme: LiveTheme,
  inline = false
): string {
  const key = `${inline ? 'i' : 'b'}|${theme.preset}|${theme.scheme}|${docPath ?? ''}|${source}`
  const hit = fragmentCache.get(key)
  if (hit !== undefined) return hit
  let html = ''
  // 片段里的代码块也要按当前主题高亮；语言未就绪时留空，由 Shiki 加载完成后的 refresh 重算
  const previousHighlight = md.options.highlight
  md.options.highlight = (code: string, lang: string): string => cachedHighlight(code, lang, theme)
  try {
    const env = { docPath: docPath ?? '' }
    if (inline) {
      const tokens = md.parseInline(source, env)
      html = hasRawHtmlToken(tokens) ? sanitizeHtml(md.renderer.renderInline(tokens, md.options, env)) : md.renderer.renderInline(tokens, md.options, env)
    } else {
      const tokens = md.parse(source, env)
      const rendered = md.renderer.render(tokens, md.options, env)
      html = hasRawHtmlToken(tokens) ? sanitizeHtml(rendered) : rendered
    }
  } catch {
    html = ''
  } finally {
    md.options.highlight = previousHighlight
  }
  // 有语言还没加载完就先不缓存，避免把「未高亮」的结果长期留下来
  const ready = inline || fenceLanguages(source).every((lang) => isLanguageLoaded(lang))
  if (ready) {
    if (fragmentCache.size >= FRAGMENT_CACHE_LIMIT) fragmentCache.clear()
    fragmentCache.set(key, html)
  }
  return html
}

const highlightCache = new Map<string, string>()
const HIGHLIGHT_CACHE_LIMIT = 200

function cachedHighlight(code: string, lang: string, theme: LiveTheme): string {
  if (!code || !lang) return ''
  const key = `${theme.preset}|${theme.scheme}|${lang}|${code}`
  const hit = highlightCache.get(key)
  if (hit !== undefined) return hit
  const html = highlightCode(code, lang, theme.preset, theme.scheme)
  if (!html) return '' // 语言尚未加载完成，不缓存，等 refresh 后重试
  // Shiki 自己会转义代码内容，输出里不可能有用户原始标签，不必再过 DOMPurify
  if (highlightCache.size >= HIGHLIGHT_CACHE_LIMIT) highlightCache.clear()
  highlightCache.set(key, html)
  return html
}

/** 去掉行首的引用标记（支持嵌套），代码内容在引用内需要还原 */
function stripQuoteMarks(line: string): string {
  return line.replace(/^(?:[ \t]*>[ \t]?)+/, '')
}

/** 行首连续的 > 标记层数 */
function quoteDepth(text: string): number {
  let depth = 0
  let rest = text
  let match: RegExpExecArray | null
  while ((match = /^[ \t]*>/.exec(rest))) {
    depth++
    rest = rest.slice(match[0].length).replace(/^ /, '')
  }
  return depth
}

function fencedCode(state: EditorState, child: SyntaxNode): { code: string; lang: string } {
  const doc = state.doc
  const info = child.getChild('CodeInfo')
  const lang = info ? doc.sliceString(info.from, info.to).trim() : ''
  const marks = child.getChildren('CodeMark')
  const first = marks[0]
  if (!first) return { code: doc.sliceString(child.from, child.to), lang }
  const last = marks.length >= 2 ? marks[marks.length - 1] : null
  const openLine = doc.lineAt(first.from)
  const openText = stripQuoteMarks(openLine.text)
  const indent = openText.match(/^[ \t]*/)?.[0].length ?? 0
  const endLine = last ? doc.lineAt(last.from).number - 1 : doc.lineAt(child.to).number
  const lines: string[] = []
  for (let n = openLine.number + 1; n <= endLine; n++) {
    let text = stripQuoteMarks(doc.line(n).text)
    let cut = 0
    while (cut < indent && (text[cut] === ' ' || text[cut] === '\t')) cut++
    lines.push(text.slice(cut))
  }
  while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()
  return { code: lines.join('\n'), lang }
}

function indentedCode(state: EditorState, child: SyntaxNode): string {
  const doc = state.doc
  const start = doc.lineAt(child.from).number
  const end = doc.lineAt(child.to).number
  const lines: string[] = []
  for (let n = start; n <= end; n++) {
    const text = stripQuoteMarks(doc.line(n).text).replace(/^(?: {4}|\t)/, '')
    lines.push(text)
  }
  while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()
  return lines.join('\n')
}

const VOID_TAGS = /^(?:br|hr|img|input|meta|link|source|track|area|base|col|embed|param|wbr)$/

/** HTML 块会被空行切断（如 details 内的段落），按首尾标签把整段并成一个渲染区域 */
function htmlRegion(state: EditorState, child: SyntaxNode): { from: number; to: number } {
  const doc = state.doc
  const firstLine = doc.lineAt(child.from)
  const raw = doc.sliceString(child.from, child.to)
  const open = /^[ \t]*<([a-zA-Z][\w-]*)\b/.exec(firstLine.text)
  if (!open) return { from: child.from, to: child.to }
  const tag = open[1].toLowerCase()
  if (VOID_TAGS.test(tag)) return { from: child.from, to: child.to }
  if (new RegExp(`</${tag}\\s*>`, 'i').test(raw)) return { from: child.from, to: child.to }
  const closeRe = new RegExp(`^\\s*</${tag}\\s*>\\s*$`, 'i')
  const fromLine = doc.lineAt(child.to).number + 1
  const lastLine = Math.min(doc.lines, fromLine + 200)
  for (let n = fromLine; n <= lastLine; n++) {
    if (closeRe.test(doc.line(n).text)) return { from: child.from, to: doc.line(n).to }
  }
  return { from: child.from, to: child.to }
}

function buildDecorations(
  view: EditorView,
  mode: LiveMode,
  docPath: string | null
): DecorationSet {
  const state = view.state
  const doc = state.doc
  const ranges: Range<Decoration>[] = []
  const activeLines = new Set<number>()
  if (mode === 'ir') {
    for (const range of state.selection.ranges) {
      const first = doc.lineAt(range.from).number
      const last = doc.lineAt(range.to).number
      for (let n = first; n <= last; n++) activeLines.add(n)
    }
  }

  const hideAllowed = (pos: number): boolean =>
    mode === 'wysiwyg' || !activeLines.has(doc.lineAt(pos).number)

  /** 隐藏标记及其后的空格（不跨行） */
  const hide = (from: number, to: number): void => {
    if (from >= to) return
    const lineEnd = doc.lineAt(from).to
    let end = to
    while (end < lineEnd && doc.sliceString(end, end + 1) === ' ') end++
    ranges.push(Decoration.replace({}).range(from, Math.min(end, lineEnd)))
  }

  const quoteLines = new Set<number>()

  /** 行内 HTML 成对标签 → 隐藏标签文本并给内容套样式（仅常见排版标签） */
  const INLINE_HTML_CLASS: Record<string, string> = {
    kbd: 'cm-md-html-kbd',
    mark: 'cm-md-html-mark',
    sub: 'cm-md-html-sub',
    sup: 'cm-md-html-sup'
  }
  const htmlStack: { tag: string; from: number; to: number }[] = []

  const lineDeco = (pos: number, cls: string): void => {
    ranges.push(Decoration.line({ class: cls }).range(doc.lineAt(pos).from))
  }

  const markDeco = (from: number, to: number, cls: string, attrs?: Record<string, string>): void => {
    if (from >= to) return
    ranges.push(Decoration.mark({ class: cls, attributes: attrs }).range(from, to))
  }

  const hideMarks = (marks: readonly { from: number; to: number }[], pos: number): void => {
    if (!hideAllowed(pos)) return
    for (const mark of marks) hide(mark.from, mark.to)
  }

  const footnoteIndex = new Map<string, number>()
  for (const def of footnotesOf(state)) footnoteIndex.set(def.label, def.index)

  syntaxTree(state).iterate({
    from: view.viewport.from,
    to: view.viewport.to,
    enter: (node) => {
      const name = node.name
      const child = node.node

      if (/^ATXHeading[1-6]$/.test(name)) {
        lineDeco(node.from, `cm-md-h${name[10]}`)
        const marks = child.getChildren('HeaderMark')
        if (marks.length > 0 && hideAllowed(node.from)) {
          hide(marks[0].from, marks[0].to)
          if (marks.length > 1) {
            const last = marks[marks.length - 1]
            let from = last.from
            while (from > 0 && doc.sliceString(from - 1, from) === ' ') from--
            hide(from, last.to)
          }
        }
        return
      }

      if (name === 'SetextHeading1' || name === 'SetextHeading2') {
        lineDeco(node.from, name === 'SetextHeading1' ? 'cm-md-h1' : 'cm-md-h2')
        lineDeco(node.to - 1, 'cm-md-setext-mark')
        return
      }

      if (name === 'QuoteMark') {
        // QuoteMark 可能直接挂在 Blockquote 下，也可能嵌在列表项里（引用续行）；
        // 代码块内的 QuoteMark 因 FencedCode/CodeBlock 分支提前 return false 而不会被访问到
        const lineFrom = doc.lineAt(node.from).from
        if (!quoteLines.has(lineFrom)) {
          quoteLines.add(lineFrom)
          const depth = quoteDepth(doc.lineAt(node.from).text)
          lineDeco(node.from, depth > 1 ? 'cm-md-quote cm-md-quote-d2' : 'cm-md-quote')
        }
        if (hideAllowed(node.from)) hide(node.from, node.to)
        return false
      }

      if (name === 'ListMark') {
        const text = doc.sliceString(node.from, node.to)
        if (/^[-+*]$/.test(text)) {
          if (hideAllowed(node.from)) {
            ranges.push(
              Decoration.replace({ widget: new BulletWidget() }).range(node.from, node.to)
            )
          }
        } else {
          markDeco(node.from, node.to, 'cm-md-ordered-mark')
        }
        return false
      }

      if (name === 'TaskMarker') {
        if (hideAllowed(node.from)) {
          const checked = /\[[xX]\]/.test(doc.sliceString(node.from, node.to))
          ranges.push(
            Decoration.replace({
              widget: new CheckboxWidget(checked, node.from, node.to)
            }).range(node.from, node.to)
          )
        }
        return false
      }

      if (name === 'HTMLTag') {
        const text = doc.sliceString(node.from, node.to)
        const open = /^<([a-zA-Z][a-zA-Z0-9-]*)\s*>$/.exec(text)
        const close = /^<\/([a-zA-Z][a-zA-Z0-9-]*)\s*>$/.exec(text)
        if (open) {
          const tag = open[1].toLowerCase()
          if (INLINE_HTML_CLASS[tag]) htmlStack.push({ tag, from: node.from, to: node.to })
        } else if (close) {
          const tag = close[1].toLowerCase()
          const idx = htmlStack.map((item) => item.tag).lastIndexOf(tag)
          if (idx >= 0 && INLINE_HTML_CLASS[tag]) {
            const opener = htmlStack[idx]
            htmlStack.length = idx
            if (hideAllowed(opener.from)) {
              // 不用 hide()，避免吞掉闭合标签后的空格
              if (opener.from < opener.to) {
                ranges.push(Decoration.replace({}).range(opener.from, opener.to))
              }
              if (node.from < node.to) {
                ranges.push(Decoration.replace({}).range(node.from, node.to))
              }
              markDeco(opener.to, node.from, INLINE_HTML_CLASS[tag])
            }
          }
        }
        return false
      }

      if (name === 'HorizontalRule') {
        if (hideAllowed(node.from)) {
          lineDeco(node.from, 'cm-md-hr')
          ranges.push(Decoration.replace({}).range(node.from, node.to))
        }
        return false
      }

      if (name === 'FencedCode' || name === 'CodeBlock' || name === 'IndentedCode') {
        return false
      }

      if (name === 'Escape') {
        // 转义节点覆盖「反斜杠 + 被转义字符」：只隐藏反斜杠，保留字符本身。
        // 注意不能走 hide()——它会把后面的空格一起吞掉（`\ ` 这类转义会整段消失）
        if (hideAllowed(node.from) && doc.sliceString(node.from, node.from + 1) === '\\') {
          ranges.push(Decoration.replace({}).range(node.from, node.from + 1))
        }
        return false
      }

      if (name === 'InlineCode') {
        const marks = child.getChildren('CodeMark')
        if (marks.length >= 2) {
          hideMarks([marks[0], marks[marks.length - 1]], node.from)
          markDeco(marks[0].to, marks[marks.length - 1].from, 'cm-md-code')
        } else {
          markDeco(node.from, node.to, 'cm-md-code')
        }
        return false
      }

      if (name === 'Emphasis' || name === 'StrongEmphasis' || name === 'Strikethrough') {
        const markName = name === 'Strikethrough' ? 'StrikethroughMark' : 'EmphasisMark'
        const marks = child.getChildren(markName)
        const cls =
          name === 'Emphasis' ? 'cm-md-em' : name === 'StrongEmphasis' ? 'cm-md-strong' : 'cm-md-strike'
        if (marks.length >= 2) {
          hideMarks([marks[0], marks[marks.length - 1]], node.from)
          markDeco(marks[0].to, marks[marks.length - 1].from, cls)
        } else {
          markDeco(node.from, node.to, cls)
        }
        return false
      }

      if (name === 'Link') {
        const text = doc.sliceString(node.from, node.to)
        // 脚注引用 [^label] 在 lezer 里会被解析成 Link，这里换成上标标记
        if (text.startsWith('[^')) {
          if (hideAllowed(node.from)) {
            const re = /\[\^([^\]]+)\]/g
            let match: RegExpExecArray | null
            while ((match = re.exec(text))) {
              const index = footnoteIndex.get(match[1].toLowerCase())
              if (!index) continue
              const from = node.from + match.index
              ranges.push(
                Decoration.replace({ widget: new FootnoteRefWidget(index) }).range(
                  from,
                  from + match[0].length
                )
              )
            }
          }
          return false
        }
        const marks = child.getChildren('LinkMark')
        const url = child.getChild('URL')
        const linkTitle = child.getChild('LinkTitle')
        hideMarks(marks, node.from)
        if (hideAllowed(node.from)) {
          if (url) hide(url.from, url.to)
          if (linkTitle) hide(linkTitle.from, linkTitle.to)
        }
        if (marks.length >= 2) {
          const href = url ? doc.sliceString(url.from, url.to) : ''
          markDeco(marks[0].to, marks[1].from, 'cm-md-link', href ? { title: href } : undefined)
        }
        return false
      }

      if (name === 'Autolink') {
        const marks = child.getChildren('LinkMark')
        hideMarks(marks, node.from)
        markDeco(node.from, node.to, 'cm-md-link')
        return false
      }

      // GFM 裸链接（https://… 直接书写）
      if (name === 'URL') {
        markDeco(node.from, node.to, 'cm-md-link')
        return false
      }

      if (name === 'Image') {
        const marks = child.getChildren('LinkMark')
        const url = child.getChild('URL')
        if (marks.length >= 1 && url) {
          const src = resolveImage(doc.sliceString(url.from, url.to), docPath)
          const alt = marks.length >= 2 ? doc.sliceString(marks[0].to, marks[1].from) : ''
          if (src) {
            if (mode === 'ir' && !hideAllowed(node.from)) {
              // 光标在本行：源码保留为真实文本（可选中复制/编辑），下方图片由 state 层的块级预览负责
              lineDeco(node.from, 'cm-md-image-line cm-md-image-src')
            } else {
              // 图片是原子块：光标落在该行也保持图片渲染，避免点击一下整行变成源码
              lineDeco(node.from, 'cm-md-image-line')
              ranges.push(
                Decoration.replace({
                  widget: new ImageWidget(src, alt, node.from, node.to, mode)
                }).range(node.from, node.to)
              )
            }
          }
        }
        return false
      }

      return
    }
  })

  return Decoration.set(ranges, true)
}

const REFRESH_BLOCKS = StateEffect.define<null>()

/** 围栏行可能带引用前缀（> ```js）或缩进，两侧都要能识别 */
const FENCE_LANG_RE = /^[ \t]*(?:>[ \t]?)*[ \t]*[`~]{3,}[ \t]*([\w#+.-]+)?/

function fenceLanguages(source: string): string[] {
  const langs: string[] = []
  for (const line of source.split('\n')) {
    const match = FENCE_LANG_RE.exec(line)
    if (match?.[1]) langs.push(match[1])
  }
  return langs
}

/** 光标在图片行时，行下方的块级图片预览（块级装饰只能由 StateField 提供） */
function addImagePreviews(
  state: EditorState,
  docPath: string | null,
  ranges: Range<Decoration>[]
): void {
  const doc = state.doc
  const seen = new Set<number>()
  for (const range of state.selection.ranges) {
    const line = doc.lineAt(range.from)
    if (seen.has(line.number)) continue
    seen.add(line.number)
    const tree = ensureSyntaxTree(state, line.to, 50) ?? syntaxTree(state)
    tree.iterate({
      from: line.from,
      to: line.to,
      enter: (node) => {
        if (node.name !== 'Image') return
        const child = node.node
        const url = child.getChild('URL')
        if (!url) return
        const src = resolveImage(doc.sliceString(url.from, url.to), docPath)
        if (!src) return
        const marks = child.getChildren('LinkMark')
        const alt = marks.length >= 2 ? doc.sliceString(marks[0].to, marks[1].from) : ''
        ranges.push(
          Decoration.widget({
            widget: new ImageBlockWidget(src, alt, node.from, node.to),
            block: true,
            side: 1
          }).range(line.to)
        )
        return false
      }
    })
  }
}

/** 块级渲染：代码块/表格/HTML 块/脚注定义在非源码态隐藏原文、显示渲染结果 */
function buildRenderedBlocks(
  state: EditorState,
  mode: LiveMode,
  getDocPath: () => string | null,
  getTheme: () => LiveTheme
): DecorationSet {
  const doc = state.doc
  const ranges: Range<Decoration>[] = []
  const theme = getTheme()
  const docPath = getDocPath()
  const selection = state.selection.ranges
  // 只在选区锚点落在块内时展开源码：点进块内（含键盘导航）才进入编辑态；
  // 从块外拖选路过块时不展开——展开会把渲染块换成源码、高度骤变，拖拽会失控
  const revealed = (from: number, to: number): boolean =>
    selection.some((range) => range.anchor >= from && range.anchor <= to)
  // 整块替换而非「隐藏行 + 行尾块组件」：display:none 的隐藏行高度为 0，
  // 选区端点一旦落在隐藏行末尾，坐标测量会拿到 1e9 哨兵，生成十几兆像素高的
  // 选区矩形，把滚动高度撑爆（表格变空、标题错位就是这么来的）
  const addBlock = (from: number, to: number, widget: WidgetType): void => {
    if (revealed(from, to)) return
    ranges.push(Decoration.replace({ widget, block: true }).range(from, to))
  }

  /** 代码块编辑态：源码行保留为可编辑文本，按代码块样式呈现 */
  const addCodeSource = (first: number, last: number, fences?: Set<number>): void => {
    for (let n = first; n <= last; n++) {
      const line = doc.line(n)
      let cls = 'cm-md-codeblock-src'
      if (fences?.has(n)) cls += ' cm-md-codeblock-fence'
      if (n === first) cls += ' cm-md-codeblock-first'
      if (n === last) cls += ' cm-md-codeblock-last'
      const depth = quoteDepth(line.text)
      if (depth > 0) cls += depth > 1 ? ' cm-md-quote cm-md-quote-d2' : ' cm-md-quote'
      ranges.push(Decoration.line({ class: cls }).range(line.from))
      const prefix = line.text.match(/^(?:[ \t]*>[ \t]?)+/)?.[0].length ?? 0
      if (prefix > 0) ranges.push(Decoration.replace({}).range(line.from, line.from + prefix))
    }
  }

  const tree = ensureSyntaxTree(state, doc.length, 150) ?? syntaxTree(state)
  let coveredTo = 0
  tree.iterate({
    enter: (node) => {
      const name = node.name
      if (name === 'Blockquote') {
        // GitHub 风格提示块（> [!NOTE] …）：整块换成渲染结果，点击回到源码
        const firstLine = doc.lineAt(node.from).text
        if (/^[ \t]*>[ \t]*\[![A-Za-z]+\]/.test(firstLine)) {
          const from = doc.lineAt(node.from).from
          const to = doc.lineAt(node.to).to
          const html = renderFragment(doc.sliceString(from, to), docPath, theme)
          if (html.replace(/\s+/g, '')) {
            addBlock(from, to, new RenderedHtmlWidget(html, Math.min(from + 1, to), true))
            return false
          }
        }
        return
      }
      if (name === 'Paragraph') {
        const source = doc.sliceString(node.from, node.to)
        const math = /^\s*\$\$([\s\S]+?)\$\$\s*$/.exec(source)
        if (math) {
          const blockFrom = doc.lineAt(node.from).from
          addBlock(blockFrom, doc.lineAt(node.to).to, new BlockMathWidget(math[1], blockFrom))
          return false
        }
        // 文内目录：整段 [toc] 换成标题列表，点击条目跳到对应标题
        if (isTocMarker(source)) {
          const from = doc.lineAt(node.from).from
          const to = doc.lineAt(node.to).to
          const entries = headingsOf(state)
          const html = buildTocHtml(entries)
          if (html) {
            addBlock(from, to, new TocWidget(html, from, entries))
            return false
          }
        }
      }
      if (name === 'FencedCode' || name === 'CodeBlock' || name === 'IndentedCode') {
        const from = doc.lineAt(node.from).from
        const to = doc.lineAt(node.to).to
        const { code, lang } =
          name === 'FencedCode'
            ? fencedCode(state, node.node)
            : { code: indentedCode(state, node.node), lang: '' }
        if (name === 'FencedCode') {
          const marks = node.node.getChildren('CodeMark')
          const openLine = marks.length > 0 ? doc.lineAt(marks[0].from) : null
          const closeLine =
            marks.length >= 2 ? doc.lineAt(marks[marks.length - 1].from) : null
          const firstContent = openLine ? openLine.number + 1 : doc.lineAt(node.from).number
          const lastContent = closeLine ? closeLine.number - 1 : doc.lineAt(node.to).number
          if (revealed(from, to)) {
            // 光标在块内：围栏行与内容行都保留为可编辑文本（围栏行暗色小字）。
            // 不能隐藏围栏行——display:none 的隐藏行紧邻可编辑行时，
            // Chromium 原生的光标几何计算会错乱（End/上下键跳到块外，输入越出围栏）
            const fences = new Set<number>()
            if (openLine) fences.add(openLine.number)
            if (closeLine) fences.add(closeLine.number)
            const lastLine = closeLine ? closeLine.number : doc.lineAt(node.to).number
            const firstLine = openLine ? openLine.number : doc.lineAt(node.from).number
            addCodeSource(firstLine, lastLine, fences)
            return false
          }
          const contentFrom =
            firstContent <= lastContent ? doc.line(firstContent).from : (openLine?.to ?? from)
          // 写回时沿用原围栏与引用/缩进前缀，只替换内容行
          const openText = openLine ? openLine.text : ''
          const quotePrefix = openText.match(/^(?:[ \t]*>[ \t]?)+/)?.[0] ?? ''
          const indent = openText.slice(quotePrefix.length).match(/^[ \t]*/)?.[0] ?? ''
          const linePrefix = quotePrefix + indent
          const closeText = closeLine ? closeLine.text : null
          const rebuild = (next: string): string =>
            [
              openText,
              ...next.split('\n').map((line) => linePrefix + line),
              ...(closeText !== null ? [closeText] : [])
            ].join('\n')
          // 改语言：保留引用/缩进前缀与围栏字符、长度，只替换围栏行的语言部分
          const fence = openText.slice(linePrefix.length).match(/^(`{3,}|~{3,})/)?.[1] ?? '```'
          const rebuildWithLang = (next: string, nextLang: string): string =>
            [
              `${linePrefix}${fence}${nextLang}`,
              ...next.split('\n').map((line) => linePrefix + line),
              ...(closeText !== null ? [closeText] : [])
            ].join('\n')
          if (lang.toLowerCase() === 'mermaid') {
            addBlock(from, to, new MermaidWidget(code, from, getTheme().scheme))
            return false
          }
          addBlock(
            from,
            to,
            new CodeBlockWidget(
              code,
              cachedHighlight(code, lang, theme),
              contentFrom,
              firstContent,
              lang,
              from,
              to,
              doc.sliceString(from, to),
              rebuild,
              rebuildWithLang,
              theme.codeLineNumbers === true
            )
          )
          return false
        }
        if (revealed(from, to)) {
          addCodeSource(doc.lineAt(node.from).number, doc.lineAt(node.to).number)
          return false
        }
        // 缩进代码块写回：沿用首行的引用前缀与缩进（4 空格或制表符）
        const firstText = doc.lineAt(node.from).text
        const quotePrefix = firstText.match(/^(?:[ \t]*>[ \t]?)+/)?.[0] ?? ''
        const indent = firstText.slice(quotePrefix.length).match(/^(?: {4}|\t)/)?.[0] ?? '    '
        const rebuild = (next: string): string =>
          next
            .split('\n')
            .map((line) => (line === '' ? quotePrefix : quotePrefix + indent + line))
            .join('\n')
        addBlock(
          from,
          to,
          new CodeBlockWidget(
            code,
            cachedHighlight(code, lang, theme),
            from,
            doc.lineAt(node.from).number,
            '',
            from,
            to,
            doc.sliceString(from, to),
            rebuild,
            null,
            theme.codeLineNumbers === true
          )
        )
        return false
      }

      if (name === 'Table') {
        const from = doc.lineAt(node.from).from
        const to = doc.lineAt(node.to).to
        const source = doc.sliceString(from, to)
        const html = renderFragment(source, docPath, theme)
        if (html.replace(/\s+/g, '')) {
          addBlock(from, to, new TableWidget(html, source, from, to))
        }
        return false
      }

      if (name === 'HTMLBlock') {
        if (node.from < coveredTo) return false
        const region = htmlRegion(state, node.node)
        if (region.from < coveredTo) return false
        coveredTo = region.to
        const from = doc.lineAt(region.from).from
        const to = doc.lineAt(region.to).to
        const html = renderFragment(doc.sliceString(from, to), docPath, theme)
        if (html.replace(/\s+/g, '')) {
          addBlock(from, to, new RenderedHtmlWidget(html, Math.min(from + 1, to), true))
        }
        return false
      }

      return
    }
  })

  for (const def of footnotesOf(state)) {
    const body = renderFragment(def.content, docPath, theme, true)
    const html = `<div class="cm-md-fn-def"><span class="fn-label">[${def.index}]</span><span class="fn-body">${body}</span></div>`
    addBlock(def.from, def.to, new RenderedHtmlWidget(html, Math.min(def.from + 1, def.to), false))
  }

  if (mode === 'ir') addImagePreviews(state, docPath, ranges)

  return Decoration.set(ranges, true)
}

function renderedBlocksField(mode: LiveMode, getDocPath: () => string | null, getTheme: () => LiveTheme) {
  return StateField.define<DecorationSet>({
    create: (state) => buildRenderedBlocks(state, mode, getDocPath, getTheme),
    update: (deco, tr) => {
      if (tr.docChanged || tr.selection || tr.effects.some((effect) => effect.is(REFRESH_BLOCKS))) {
        return buildRenderedBlocks(tr.state, mode, getDocPath, getTheme)
      }
      return deco.map(tr.changes)
    },
    provide: (field) => EditorView.decorations.from(field)
  })
}

/** 就地渲染：ir 模式当前行显示源码标记，wysiwyg 模式标记恒隐藏 */
const MATH_BLOCK_RE = /\$\$([^$]+?)\$\$/g
const MATH_INLINE_RE = /(?<![\\$])\$(?!\$)([^\n$]+?)\$(?!\$)/g
const NON_MATH_NODE = /Code|HTMLBlock/

function buildMathDecorations(view: EditorView): DecorationSet {
  const ranges: Range<Decoration>[] = []
  const state = view.state
  const tree = syntaxTree(state)
  const selection = state.selection.ranges
  const intersects = (from: number, to: number): boolean =>
    selection.some((range) => range.to > from && range.from < to)
  const inCode = (pos: number): boolean => {
    let node: SyntaxNode | null = tree.resolveInner(pos, 1)
    while (node) {
      if (NON_MATH_NODE.test(node.name)) return true
      node = node.parent
    }
    return false
  }
  const scan = (from: number, to: number): void => {
    const text = state.doc.sliceString(from, to)
    for (const match of text.matchAll(MATH_BLOCK_RE)) {
      const start = from + (match.index ?? 0)
      const end = start + match[0].length
      // 跨行的块级公式由 StateField 的块装饰处理，插件里禁止跨行替换
      if (match[0].includes('\n')) continue
      if (inCode(start) || intersects(start, end)) continue
      ranges.push(
        Decoration.replace({ widget: new MathWidget(match[1], true, start, end) }).range(start, end)
      )
    }
    for (const match of text.matchAll(MATH_INLINE_RE)) {
      const start = from + (match.index ?? 0)
      const end = start + match[0].length
      const tex = match[1]
      if (!tex.trim() || inCode(start) || intersects(start, end)) continue
      // 跳过与块级公式重叠的结果
      if (ranges.some((range) => range.from < end && range.to > start)) continue
      ranges.push(
        Decoration.replace({ widget: new MathWidget(tex, false, start, end) }).range(start, end)
      )
    }
  }
  for (const range of view.visibleRanges) scan(range.from, range.to)
  ranges.sort((a, b) => a.from - b.from)
  return Decoration.set(ranges, true)
}

const mathPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet
    constructor(view: EditorView) {
      this.decorations = buildMathDecorations(view)
    }
    update(update: ViewUpdate) {
      if (update.docChanged || update.selectionSet || update.viewportChanged) {
        this.decorations = buildMathDecorations(update.view)
      }
    }
  },
  { decorations: (plugin) => plugin.decorations }
)

export function livePreviewExtension(
  mode: LiveMode,
  getDocPath: () => string | null,
  getTheme: () => LiveTheme
) {
  const blocks = renderedBlocksField(mode, getDocPath, getTheme)

  const inline = ViewPlugin.fromClass(
    class {
      decorations: DecorationSet
      private langSig: string
      private timer = 0
      private readonly view: EditorView
      private dragFromOutside = false
      private dragGen = 0

      constructor(view: EditorView) {
        this.view = view
        this.decorations = buildDecorations(view, mode, getDocPath())
        this.langSig = fenceLanguages(view.state.doc.toString()).join(',')
        view.contentDOM.addEventListener('mousedown', this.onMouseDown, true)
        document.addEventListener('mouseup', this.onMouseUp, true)
        this.schedule(view, 0)
      }

      destroy(): void {
        this.view.contentDOM.removeEventListener('mousedown', this.onMouseDown, true)
        document.removeEventListener('mouseup', this.onMouseUp, true)
      }

      private onMouseDown = (event: MouseEvent): void => {
        if (event.button !== 0) return
        this.dragGen++
        const target = event.target
        const el = target instanceof Element ? target : null
        this.dragFromOutside = !el?.closest('.cm-md-block')
      }

      private onMouseUp = (): void => {
        if (!this.dragFromOutside) return
        this.dragFromOutside = false
        const gen = this.dragGen
        // 首轮等 CM 处理完 mouseup；浏览器内置的表格选区会在其后若干帧再回写一次
        // 整块选区，再补两次同步，确保最终停在块外
        for (const delay of [0, 120, 380]) {
          window.setTimeout(() => {
            if (this.dragGen !== gen || !this.view.dom.isConnected) return
            this.settleDragSelection()
          }, delay)
        }
      }

      /**
       * 从块外向下拖选跨过渲染块时，浏览器会把整块（表格/代码块）内容纳入选区：
       * 状态选区端点在块尾时整块被复制，原生选区还会把整块刷成选中色。
       * 这里把端点收回到块首，并把原生选区同步回状态选区（焦点在渲染块内时
       * CM 不会自己写回 DOM），使高亮与复制都停在块外；块内文字仍可在块内单独拖选。
       */
      private settleDragSelection(): void {
        const view = this.view
        if (!view.dom.isConnected) return
        const sel = view.state.selection.main
        if (sel.empty) return
        let edge: number | null = null
        if (sel.head > sel.anchor) {
          view.state
            .field(blocks)
            .between(sel.anchor, sel.head, (from, to, value) => {
              // 只看替换块（区间非空），跳过行内零宽组件
              if (!value.spec?.widget || to <= from) return
              if (from <= sel.anchor || from > sel.head) return
              if (edge === null || from < edge) edge = from
            })
          if (edge !== null && sel.head > edge) {
            view.dispatch({
              selection: EditorSelection.range(sel.anchor, edge),
              userEvent: 'select'
            })
          }
        }
        if (edge === null) return
        const final = view.state.selection.main
        // 原生选区终点若贴着渲染块首，浏览器会把它当作表格/块选区再吞成整块；
        // 退到块前一行内（edge - 1）避开边界
        this.applyNativeSelection(final.anchor, Math.max(final.anchor, edge - 1))
      }

      private applyNativeSelection(anchor: number, head: number): void {
        const nsel = window.getSelection()
        if (!nsel) return
        try {
          const a = this.view.domAtPos(anchor)
          const h = this.view.domAtPos(head)
          nsel.setBaseAndExtent(a.node, a.offset, h.node, h.offset)
        } catch {
          // 端点无法映射到 DOM（落在组件内部）时保持原选区
        }
      }

      update(update: ViewUpdate) {
        if (update.docChanged || update.selectionSet || update.viewportChanged) {
          this.decorations = buildDecorations(update.view, mode, getDocPath())
        }
        if (update.docChanged) {
          const sig = fenceLanguages(update.state.doc.toString()).join(',')
          if (sig !== this.langSig) {
            this.langSig = sig
            this.schedule(update.view, 0)
          }
        }
      }

      // 语法树/Shiki 语言是异步就绪的：补齐后触发块级装饰重建
      schedule(view: EditorView, attempt: number): void {
        if (this.timer) window.clearTimeout(this.timer)
        this.timer = window.setTimeout(() => {
          this.timer = 0
          if (!view.dom.isConnected) return
          const tree = ensureSyntaxTree(view.state, view.state.doc.length, 300)
          const langs = fenceLanguages(view.state.doc.toString())
          const refresh = (): void => {
            if (view.dom.isConnected) view.dispatch({ effects: REFRESH_BLOCKS.of(null) })
          }
          if (langs.length > 0) void ensureLanguages(langs).then(refresh)
          else refresh()
          if (!tree && attempt < 8) {
            this.timer = window.setTimeout(() => this.schedule(view, attempt + 1), 250)
          }
        }, 30)
      }
    },
    { decorations: (plugin) => plugin.decorations }
  )
  return [blocks, inline, mathPlugin]
}
