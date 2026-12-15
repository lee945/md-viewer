import { resolveRelative, toAssetUrl } from '@renderer/markdown/paths'
import { notifyImage, openViewer, useImageStore, type ImageRef } from '@renderer/stores/image.store'
import { imageRefsFromSource } from './list'
import { parseImageMarkdown } from './parse'

/** 当前文档（路径 + 内容），用于解析相对路径、列出文档里的所有图片 */
let docGetter: () => { path: string | null; content: string } | null = () => null
/** 编辑器里「选区正好是一整张图片」时的取图函数（由 App 注入，避免这里依赖 CodeMirror） */
let editorImageGetter: (() => ImageRef | null) | null = null
/** 预览里被点选（蓝框）的图片 */
let selectedEl: HTMLImageElement | null = null
let hintShown = false

export function registerImageDoc(
  getter: () => { path: string | null; content: string } | null
): void {
  docGetter = getter
}

export function registerEditorImageGetter(getter: (() => ImageRef | null) | null): void {
  editorImageGetter = getter
}

/** 点选图片：蓝框 + 首次提示（Ctrl+C 复制原图、双击看大图） */
export function selectImageElement(img: HTMLImageElement): void {
  if (selectedEl !== img) {
    selectedEl?.classList.remove('img-selected')
    selectedEl = img
    img.classList.add('img-selected')
  }
  if (!hintShown) {
    hintShown = true
    notifyImage('已选中图片：Ctrl+C 复制原图，双击查看大图')
  }
}

export function clearImageSelection(): void {
  if (!selectedEl) return
  selectedEl.classList.remove('img-selected')
  selectedEl = null
}

export function selectedImageRef(): ImageRef | null {
  const el = selectedEl
  if (!el || !el.isConnected || !(el.currentSrc || el.src)) {
    selectedEl = null
    return null
  }
  return { src: el.currentSrc || el.src, alt: el.alt }
}

/** 选区正好是一整张图片的 Markdown 时，换算出对应的图片地址 */
export function imageRefFromSelection(text: string): ImageRef | null {
  const parsed = parseImageMarkdown(text)
  if (!parsed) return null
  if (/^[a-zA-Z][\w+.-]*:/.test(parsed.src) || parsed.src.startsWith('//')) {
    return { src: parsed.src, alt: parsed.alt }
  }
  const docPath = docGetter()?.path ?? null
  const absolute = docPath ? resolveRelative(docPath, parsed.src) : null
  return absolute ? { src: toAssetUrl(absolute), alt: parsed.alt } : null
}

/**
 * 打开查看器，并带上「同一文档里的图片序列」，方便 ←/→ 翻。
 *
 * 优先用预览里已经渲染出来的图片（顺序与所见一致，也包含原始 HTML 里的图）；
 * 预览没渲染（即时渲染 / 所见即所得）时退回去扫文档源码。
 */
export function openImage(ref: ImageRef): void {
  openViewer(ref, imageSequenceFor(ref))
}

function imageSequenceFor(ref: ImageRef): ImageRef[] {
  const rendered = Array.from(
    document.querySelectorAll<HTMLImageElement>('.content .markdown-body img')
  )
    .map((img) => ({ src: img.currentSrc || img.src, alt: img.alt }))
    .filter((item) => item.src.length > 0)
  if (rendered.some((item) => item.src === ref.src)) return rendered

  const doc = docGetter()
  if (doc) {
    const list = imageRefsFromSource(doc.content, doc.path)
    if (list.some((item) => item.src === ref.src)) return list
  }
  return [ref]
}

async function writeClipboardImage(ref: ImageRef): Promise<void> {
  const result = await window.api.copyImage(ref.src)
  if (result.ok) notifyImage(`已复制图片 ${result.data.width} × ${result.data.height}`)
  else notifyImage(result.error || '复制图片失败')
}

export function copyImage(ref: ImageRef | string): void {
  const target = typeof ref === 'string' ? { src: ref, alt: '' } : ref
  void writeClipboardImage(target)
}

export async function saveImage(src: string): Promise<void> {
  const result = await window.api.saveImageAs(src)
  if (!result.ok) notifyImage(result.error || '保存图片失败')
  else if (result.data) notifyImage(`已另存为 ${result.data.path}`)
}

/**
 * Ctrl+C 复制图片位图：
 * 查看器打开时复制当前这张；预览里点选了图片、或（即时渲染）选区正好圈住一张图片的源码时
 * 也复制位图；普通文字选区不拦截。
 */
function copyTarget(): ImageRef | null {
  const viewer = useImageStore.getState().viewer
  if (viewer) return viewer.ref
  const selection = window.getSelection()
  const text = selection && !selection.isCollapsed ? selection.toString().trim() : ''
  if (text) return imageRefFromSelection(text)
  return selectedImageRef() ?? editorImageGetter?.() ?? null
}

/** 安装全局的选中/复制行为，返回卸载函数 */
export function installImageActions(): () => void {
  const copyNow = (target: ImageRef): void => {
    void writeClipboardImage(target)
  }
  // copy 事件：菜单里的「复制」、右键复制也会走到这里
  const onCopy = (event: ClipboardEvent): void => {
    const target = copyTarget()
    if (!target) return
    event.preventDefault()
    event.stopPropagation()
    copyNow(target)
  }
  // Ctrl+C 兜底：图片选中时页面上没有文字选区，浏览器不一定会派发 copy 事件
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      clearImageSelection()
      return
    }
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return
    if (event.key.toLowerCase() !== 'c') return
    const target = copyTarget()
    if (!target) return
    event.preventDefault()
    event.stopPropagation()
    copyNow(target)
  }
  // 点图片以外的地方取消选中，避免 Ctrl+C 误复制上一张图
  const onMouseDown = (event: MouseEvent): void => {
    const target = event.target
    if (target instanceof Element && target.closest('img')) return
    clearImageSelection()
  }

  document.addEventListener('copy', onCopy, true)
  document.addEventListener('keydown', onKeyDown, true)
  document.addEventListener('mousedown', onMouseDown, true)
  return () => {
    document.removeEventListener('copy', onCopy, true)
    document.removeEventListener('keydown', onKeyDown, true)
    document.removeEventListener('mousedown', onMouseDown, true)
  }
}
