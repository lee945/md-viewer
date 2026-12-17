import { Compartment, EditorSelection, EditorState, type Extension } from '@codemirror/state'
import {
  EditorView,
  dropCursor,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  rectangularSelection
} from '@codemirror/view'
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab
} from '@codemirror/commands'
import { highlightSelectionMatches, search, searchKeymap } from '@codemirror/search'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap
} from '@codemirror/autocomplete'
import { HighlightStyle, ensureSyntaxTree, syntaxTree, syntaxHighlighting } from '@codemirror/language'
import { tags } from '@lezer/highlight'
import type { SyntaxNode } from '@lezer/common'
import type { ViewMode } from '@shared/types'
import { livePreviewExtension, type LiveTheme } from './livePreview'
import { focusModeExtension, typewriterExtension } from './focus'
import { tableFromPipeRow, tableRowCursorOffset } from '@renderer/markdown/table-source'

export interface EditorHandlers {
  onChange(doc: string): void
  onSave(doc: string): void
}

export interface EditorOptions {
  viewMode: ViewMode
  getDocPath: () => string | null
  getTheme: () => LiveTheme
  /** 专注模式 / 打字机模式（来自阅读设置） */
  focusMode?: boolean
  typewriterMode?: boolean
}

/** 就地渲染开关随显示模式切换，用 Compartment 热重配 */
export const livePreviewCompartment = new Compartment()
/** 专注模式、打字机模式各自一个 Compartment，切换时不重建整个编辑器状态 */
export const focusModeCompartment = new Compartment()
export const typewriterCompartment = new Compartment()

export function livePreviewFor(options: EditorOptions): Extension {
  if (options.viewMode === 'split') return []
  return livePreviewExtension(options.viewMode, options.getDocPath, options.getTheme)
}

/** 分屏预览里编辑器只是源码栏，专注/打字机模式只作用于渲染态编辑器 */
export function focusModeFor(options: EditorOptions): Extension {
  if (options.viewMode === 'split' || !options.focusMode) return []
  return focusModeExtension()
}

export function typewriterFor(options: EditorOptions): Extension {
  return options.typewriterMode ? typewriterExtension() : []
}

const markdownHighlight = HighlightStyle.define([
  { tag: tags.heading1, fontWeight: '700', fontSize: '1.35em' },
  { tag: tags.heading2, fontWeight: '700', fontSize: '1.2em' },
  { tag: tags.heading3, fontWeight: '700', fontSize: '1.1em' },
  { tag: [tags.heading4, tags.heading5, tags.heading6], fontWeight: '700' },
  { tag: tags.strong, fontWeight: '700' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.strikethrough, textDecoration: 'line-through' },
  { tag: tags.link, color: 'var(--accent)' },
  { tag: tags.url, color: 'var(--text-muted)' },
  { tag: tags.monospace, backgroundColor: 'var(--code-bg)' },
  { tag: tags.meta, color: 'var(--text-muted)' },
  { tag: tags.comment, color: 'var(--text-muted)', fontStyle: 'italic' },
  { tag: tags.quote, color: 'var(--text-muted)' },
  { tag: tags.contentSeparator, color: 'var(--text-muted)' }
])

const editorTheme = EditorView.theme({
  '&': {
    height: '100%',
    backgroundColor: 'var(--bg)',
    color: 'var(--text)',
    fontSize: 'var(--reading-font-size, 14px)'
  },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': {
    fontFamily: "var(--editor-font, 'Cascadia Mono', Consolas, 'Microsoft YaHei', monospace)",
    lineHeight: 'var(--reading-line-height, 1.6)',
    overflow: 'auto'
  },
  '.cm-content': { padding: '12px 0', caretColor: 'var(--accent)' },
  '.cm-line': { padding: '0 12px' },
  '.cm-gutters': {
    backgroundColor: 'var(--bg)',
    color: 'var(--text-muted)',
    borderRight: '1px solid var(--border)'
  },
  // 当前行底色用半透明，避免盖住 z-index 为负的选区层
  '.cm-activeLine': { backgroundColor: 'color-mix(in srgb, var(--bg-hover) 25%, transparent)' },
  // 图片行铺实底色：当前行高亮会裹成大色块，且点选图片时选区层会在透明圆角处透出方框
  // 源码显示状态除外——铺实底会盖住文字选区
  '.cm-activeLine.cm-md-image-line:not(.cm-md-image-src)': { backgroundColor: 'var(--bg)' },
  '.cm-activeLineGutter': { backgroundColor: 'var(--bg-hover)', color: 'var(--text)' },
  // 原生选区色（未启用 drawSelection，选区由浏览器绘制）
  '.cm-content ::selection': {
    backgroundColor: 'color-mix(in srgb, var(--accent) 55%, transparent)'
  },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--accent)' },
  '.cm-panels': { backgroundColor: 'var(--bg-elevated)', color: 'var(--text)' },
  '.cm-panels.cm-panels-top': { borderBottom: '1px solid var(--border)' },
  '.cm-searchMatch': {
    backgroundColor: 'color-mix(in srgb, var(--accent) 25%, transparent)'
  },
  '.cm-searchMatch.cm-searchMatch-selected': {
    backgroundColor: 'color-mix(in srgb, var(--accent) 45%, transparent)'
  },
  '.cm-selectionMatch': {
    backgroundColor: 'color-mix(in srgb, var(--accent) 15%, transparent)'
  },
  // 查找/替换面板：默认控件太挤，统一放大，并改成 flex 自动换行
  '.cm-panel.cm-search': {
    color: 'var(--text)',
    padding: '10px 40px 12px 12px',
    fontSize: '13px'
  },
  '.cm-panel.cm-search .cm-search': {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: '8px'
  },
  '.cm-panel.cm-search .cm-search br': { display: 'none' },
  '.cm-panel.cm-search label': {
    color: 'var(--text)',
    fontSize: '12px',
    whiteSpace: 'nowrap'
  },
  // CM 基础主题给按钮铺了浅色渐变（且不随明暗主题变化），深色下会变成浅底浅字；
  // 用 background 简写清掉渐变，统一走主题变量
  '.cm-panel.cm-search input, .cm-panel.cm-search button': {
    background: 'var(--bg)',
    backgroundImage: 'none',
    border: '1px solid var(--border)',
    color: 'var(--text)',
    borderRadius: '6px',
    padding: '5px 9px',
    fontSize: '13px',
    margin: '0'
  },
  '.cm-panel.cm-search input.cm-textfield': {
    width: 'min(340px, 100%)',
    minWidth: '160px',
    padding: '6px 10px',
    fontSize: '14px'
  },
  '.cm-panel.cm-search input[type=checkbox]': { padding: '0', margin: '0' },
  '.cm-panel.cm-search button.cm-button': { whiteSpace: 'nowrap' },
  '.cm-panel.cm-search button:hover': {
    background: 'var(--bg-hover)',
    backgroundImage: 'none'
  },
  '.cm-tooltip': {
    backgroundColor: 'var(--bg-elevated)',
    border: '1px solid var(--border)',
    color: 'var(--text)'
  },
  '.cm-tooltip-autocomplete > ul > li[aria-selected]': {
    backgroundColor: 'var(--bg-hover)',
    color: 'var(--text)'
  }
})

const CODE_BLOCK_RE = /^(?:FencedCode|CodeBlock|IndentedCode)$/

/**
 * 代码块行内的行首/行尾跳转。CM 默认的 End/Home 依赖几何测量
 * （编辑区右边缘 + posAndSideAtCoords），就地渲染的块装饰与居中阅读栏
 * 会让该点落到块外，把行边界算到下方的段落之后。这里直接按文档行取边界。
 */
function codeLineBoundary(view: EditorView, forward: boolean, extend = false): boolean {
  const state = view.state
  if (state.selection.ranges.length !== 1) return false
  const range = state.selection.main
  const tree = ensureSyntaxTree(state, range.head, 50) ?? syntaxTree(state)
  let node: SyntaxNode | null = tree.resolveInner(range.head, 1)
  while (node && !CODE_BLOCK_RE.test(node.name)) node = node.parent
  if (!node) return false
  const line = state.doc.lineAt(range.head)
  const head = forward ? line.to : line.from
  if (head === range.head) return false
  view.dispatch({
    selection: EditorSelection.range(extend ? range.anchor : head, head),
    scrollIntoView: true,
    userEvent: 'select'
  })
  return true
}

/** 表格分隔行：与原表格判定保持一致（每格都是 :?-+:?） */
const TABLE_SEP_RE = /^\s*\|(?:\s*:?-+:?\s*\|)+\s*$/
const IN_TABLE_OR_CODE = /^(?:Table|FencedCode|CodeBlock|IndentedCode|HTMLBlock)$/

/**
 * Typora 式建表：在行尾输入 `|a|b|` 按回车，直接生成表格。
 * 只在纯段落行、光标在行尾、且下一行还不是分隔行时生效，其余情况交给默认回车行为。
 */
function createTableOnEnter(view: EditorView): boolean {
  const state = view.state
  const sel = state.selection.main
  if (!sel.empty) return false
  const line = state.doc.lineAt(sel.head)
  if (sel.head !== line.to) return false
  const source = tableFromPipeRow(line.text)
  if (!source) return false

  const tree = ensureSyntaxTree(state, sel.head, 50) ?? syntaxTree(state)
  let node: SyntaxNode | null = tree.resolveInner(sel.head, 1)
  while (node) {
    if (IN_TABLE_OR_CODE.test(node.name)) return false
    node = node.parent
  }
  // 已经是表格（下一行是分隔行）就不要再套一层
  if (line.number < state.doc.lines) {
    const next = state.doc.line(line.number + 1)
    if (TABLE_SEP_RE.test(next.text)) return false
  }

  // 光标落在首格内容末尾，接着输入就是往第一格追加
  const cursor = Math.min(
    line.from + tableRowCursorOffset(line.text),
    line.from + source.indexOf('\n')
  )
  view.dispatch({
    changes: { from: line.from, to: line.to, insert: source },
    selection: { anchor: cursor },
    userEvent: 'input'
  })
  return true
}

export function createEditorState(
  doc: string,
  handlers: EditorHandlers,
  options: EditorOptions
): EditorState {
  return EditorState.create({
    doc,
    extensions: [
      lineNumbers(),
      highlightActiveLineGutter(),
      highlightActiveLine(),
      history(),
      dropCursor(),
      rectangularSelection(),
      closeBrackets(),
      autocompletion(),
      EditorView.lineWrapping,
      search({ top: true }),
      highlightSelectionMatches(),
      markdown({ base: markdownLanguage }),
      syntaxHighlighting(markdownHighlight),
      // 查找/替换面板默认英文，这里换成中文（键名来自 @codemirror/search）
      EditorState.phrases.of({
        Find: '查找',
        Replace: '替换',
        next: '下一个',
        previous: '上一个',
        all: '全部',
        'match case': '区分大小写',
        regexp: '正则表达式',
        'by word': '全词匹配',
        replace: '替换',
        'replace all': '全部替换',
        close: '关闭',
        'Go to line': '跳转到行',
        go: '跳转',
        'on line': '在第几行',
        'current match': '当前匹配',
        'replaced match on line $': '已替换第 $ 行的匹配',
        'replaced $ matches': '已替换 $ 处匹配'
      }),
      livePreviewCompartment.of(livePreviewFor(options)),
      focusModeCompartment.of(focusModeFor(options)),
      typewriterCompartment.of(typewriterFor(options)),
      editorTheme,
      keymap.of([
        {
          key: 'Mod-s',
          preventDefault: true,
          run: (view) => {
            handlers.onSave(view.state.doc.toString())
            return true
          }
        }
      ]),
      // 建表要排在默认 Enter 之前，命中时才拦截
      keymap.of([{ key: 'Enter', run: createTableOnEnter }]),
      keymap.of([
        { key: 'End', run: (view) => codeLineBoundary(view, true) },
        { key: 'Shift-End', run: (view) => codeLineBoundary(view, true, true) },
        { key: 'Home', run: (view) => codeLineBoundary(view, false) },
        { key: 'Shift-Home', run: (view) => codeLineBoundary(view, false, true) },
        ...closeBracketsKeymap,
        ...defaultKeymap,
        ...searchKeymap,
        ...historyKeymap,
        ...completionKeymap,
        indentWithTab
      ]),
      EditorView.updateListener.of((update) => {
        if (update.docChanged) handlers.onChange(update.state.doc.toString())
      })
    ]
  })
}
