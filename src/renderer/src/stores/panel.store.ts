import { create } from 'zustand'

export type PanelSide = 'left' | 'right'

const KEYS: Record<PanelSide, string> = {
  left: 'mdv.panel.left',
  right: 'mdv.panel.outline'
}

function load(side: PanelSide): boolean {
  return localStorage.getItem(KEYS[side]) === '1'
}

interface PanelState {
  collapsed: Record<PanelSide, boolean>
  toggle: (side: PanelSide) => void
}

/**
 * 左右侧栏的折叠状态。
 * 收起后不占宽度：面板整个不渲染，展开按钮挪到标签栏两端（见 TabBar）。
 */
export const usePanelStore = create<PanelState>((set) => ({
  collapsed: { left: load('left'), right: load('right') },
  toggle: (side) =>
    set((state) => {
      const next = !state.collapsed[side]
      localStorage.setItem(KEYS[side], next ? '1' : '0')
      return { collapsed: { ...state.collapsed, [side]: next } }
    })
}))
