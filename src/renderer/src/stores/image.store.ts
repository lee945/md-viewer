import { create } from 'zustand'

export interface ImageRef {
  /** 页面上 <img> 的 src（本地图片是 md-asset://…） */
  src: string
  alt: string
}

export interface ImageMenuState extends ImageRef {
  x: number
  y: number
}

/** 查看器当前状态：文档里的图片序列 + 看到第几张 */
export interface ImageViewerState {
  ref: ImageRef
  list: ImageRef[]
  index: number
}

interface ImageUiState {
  /** 全屏查看器当前显示的图片，null 表示关闭 */
  viewer: ImageViewerState | null
  /** 右键菜单位置与目标 */
  menu: ImageMenuState | null
  /** 轻提示（复制成功等），自动消失 */
  notice: string | null
  openViewer: (ref: ImageRef, list?: ImageRef[]) => void
  closeViewer: () => void
  /** 在同一文档的图片之间切换（delta = ±1，首尾环绕） */
  stepViewer: (delta: number) => void
  openMenu: (state: ImageMenuState) => void
  closeMenu: () => void
  notify: (text: string) => void
  clearNotice: () => void
}

let noticeTimer = 0

export const useImageStore = create<ImageUiState>((set, get) => ({
  viewer: null,
  menu: null,
  notice: null,
  openViewer: (ref, list) => {
    const sequence = list && list.length > 0 ? list : [ref]
    const found = sequence.findIndex(
      (item) => item.src === ref.src && item.alt === ref.alt
    )
    const index =
      found >= 0 ? found : Math.max(0, sequence.findIndex((item) => item.src === ref.src))
    set({ viewer: { ref: sequence[index] ?? ref, list: sequence, index }, menu: null })
  },
  closeViewer: () => set({ viewer: null }),
  stepViewer: (delta) => {
    const viewer = get().viewer
    if (!viewer || viewer.list.length < 2) return
    const index = (viewer.index + delta + viewer.list.length) % viewer.list.length
    set({ viewer: { ...viewer, index, ref: viewer.list[index] } })
  },
  openMenu: (state) => set({ menu: state }),
  closeMenu: () => set({ menu: null }),
  notify: (text) => {
    window.clearTimeout(noticeTimer)
    set({ notice: text })
    noticeTimer = window.setTimeout(() => set({ notice: null }), 2200)
  },
  clearNotice: () => {
    window.clearTimeout(noticeTimer)
    set({ notice: null })
  }
}))

/** 供非 React 代码（编辑器里的 widget）调用；列表由 image/actions 补全 */
export function openViewer(ref: ImageRef, list?: ImageRef[]): void {
  useImageStore.getState().openViewer(ref, list)
}

export function openImageMenu(state: ImageMenuState): void {
  useImageStore.getState().openMenu(state)
}

export function notifyImage(text: string): void {
  useImageStore.getState().notify(text)
}
