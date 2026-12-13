import type { EditorView } from '@codemirror/view'
import { planTableInsert } from '@renderer/markdown/table-source'
import { requestTableFocus } from './livePreview'

/**
 * 在光标处插入指定行列数的空表格（含表头行）。
 * 即时渲染 / 所见即所得模式下，焦点会直接落进首个表头单元格，接着打字即可；
 * 分屏（源码）模式下把光标放进首格，直接改源码。
 */
export function insertTable(view: EditorView, rows: number, cols: number, sourceMode = false): void {
  const { from, to } = view.state.selection.main
  const plan = planTableInsert(view.state.doc.toString(), from, to, rows, cols)
  // 渲染模式下光标要留在块外，否则即时渲染会把整块展开成源码
  const anchor = sourceMode ? plan.cellFrom : plan.tableFrom > 0 ? plan.tableFrom - 1 : 0
  requestTableFocus(plan.tableFrom)
  view.dispatch({
    changes: { from, to, insert: plan.prefix + plan.source + plan.suffix },
    selection: { anchor },
    userEvent: 'input',
    scrollIntoView: true
  })
  view.focus()
}
