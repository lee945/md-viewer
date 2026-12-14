import { syntaxTree } from '@codemirror/language'
import type { EditorState } from '@codemirror/state'
import { resolveRelative, toAssetUrl } from '@renderer/markdown/paths'
import type { ImageRef } from '@renderer/stores/image.store'

function toSrc(raw: string, docPath: string): string | null {
  if (!raw) return null
  if (/^[a-zA-Z][\w+.-]*:/.test(raw) || raw.startsWith('//')) return raw
  const absolute = resolveRelative(docPath, raw)
  return absolute ? toAssetUrl(absolute) : null
}

/**
 * 选区落在一整张图片上时，取出它的地址。
 *
 * 即时渲染里点图片会选中 `![说明](路径)` 这段源码（wysiwyg 里只落一个光标），
 * 此时按 Ctrl+C 应该复制位图；选区跨到图片外面（圈住一段文字）就返回 null，
 * 继续走普通文字复制。
 */
export function imageAtSelection(state: EditorState, docPath: string): ImageRef | null {
  const selection = state.selection.main
  let found: ImageRef | null = null
  syntaxTree(state).iterate({
    from: selection.from,
    to: selection.to,
    enter: (node) => {
      if (found) return false
      if (node.name !== 'Image') return
      // 选区必须完全落在图片节点内
      if (node.from > selection.from || node.to < selection.to) return false
      const image = node.node
      const url = image.getChild('URL')
      if (!url) return false
      const src = toSrc(state.doc.sliceString(url.from, url.to), docPath)
      if (!src) return false
      const marks = image.getChildren('LinkMark')
      const alt = marks.length >= 2 ? state.doc.sliceString(marks[0].to, marks[1].from) : ''
      found = { src, alt }
      return false
    }
  })
  return found
}
