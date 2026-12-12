import { RangeSetBuilder } from '@codemirror/state'
import { syntaxTree } from '@codemirror/language'
import {
  Decoration,
  EditorView,
  ViewPlugin,
  type DecorationSet,
  type ViewUpdate
} from '@codemirror/view'

const dimLine = Decoration.line({ class: 'cm-md-dim' })

/** 选区所在的「块」：语法树里最外层的非文档节点（段落/标题/列表/引用/代码块） */
function currentBlockRange(view: EditorView): { from: number; to: number } | null {
  const state = view.state
  const head = state.selection.main.head
  let node = syntaxTree(state).resolveInner(head, 1)
  if (node.name === 'Document') return null
  while (node.parent && node.parent.name !== 'Document') node = node.parent
  return { from: node.from, to: node.to }
}

/** 专注模式：把当前块以外的行调暗（渲染态的代码块/表格等块组件由 CSS 一起调暗） */
function buildFocusDecorations(view: EditorView): DecorationSet {
  const block = currentBlockRange(view)
  if (!block) return Decoration.none
  const builder = new RangeSetBuilder<Decoration>()
  for (const visible of view.visibleRanges) {
    let pos = visible.from
    while (pos <= visible.to) {
      const line = view.state.doc.lineAt(pos)
      if (line.to < block.from || line.from > block.to) {
        builder.add(line.from, line.from, dimLine)
      }
      if (line.to + 1 > visible.to) break
      pos = line.to + 1
    }
  }
  return builder.finish()
}

export function focusModeExtension() {
  return [
    // 容器类名：块组件（表格/代码块/Mermaid 等）在语法树里属于"非当前块"时统一调暗
    EditorView.editorAttributes.of({ class: 'cm-focus-mode' }),
    ViewPlugin.fromClass(
      class {
        decorations: DecorationSet
        constructor(view: EditorView) {
          this.decorations = buildFocusDecorations(view)
        }
        update(update: ViewUpdate) {
          if (update.docChanged || update.selectionSet || update.viewportChanged) {
            this.decorations = buildFocusDecorations(update.view)
          }
        }
      },
      { decorations: (plugin) => plugin.decorations }
    )
  ]
}

/**
 * 打字机模式：输入或移动光标后把光标行拉回视口中线。
 * 用 rAF 延后一行调度，避免在 update 里同步 dispatch。
 */
export function typewriterExtension() {
  let frame = 0
  return ViewPlugin.fromClass(
    class {
      constructor(private readonly view: EditorView) {}
      update(update: ViewUpdate) {
        if (!update.selectionSet && !update.docChanged) return
        if (frame) cancelAnimationFrame(frame)
        frame = requestAnimationFrame(() => {
          frame = 0
          if (!this.view.dom.isConnected) return
          const head = this.view.state.selection.main.head
          this.view.dispatch({
            effects: EditorView.scrollIntoView(head, { y: 'center' })
          })
        })
      }
      destroy() {
        if (frame) cancelAnimationFrame(frame)
        frame = 0
      }
    }
  )
}
