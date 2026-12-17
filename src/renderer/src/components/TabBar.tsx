import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { baseName } from '@renderer/markdown/paths'
import { useAppStore } from '@renderer/stores/app.store'
import { samePath } from '@renderer/stores/persist'
import { usePanelStore } from '@renderer/stores/panel.store'

interface TabMenuState {
  x: number
  y: number
  path: string
  /** 右侧还有没有标签（决定「关闭右侧」是否可用） */
  hasRight: boolean
}

export default function TabBar() {
  const tabs = useAppStore((s) => s.tabs)
  const file = useAppStore((s) => s.file)
  const dirty = useAppStore((s) => s.dirty)
  const switchTab = useAppStore((s) => s.switchTab)
  const closeTab = useAppStore((s) => s.closeTab)
  const closeOtherTabs = useAppStore((s) => s.closeOtherTabs)
  const closeTabsToRight = useAppStore((s) => s.closeTabsToRight)
  const closeAllTabs = useAppStore((s) => s.closeAllTabs)
  const leftCollapsed = usePanelStore((s) => s.collapsed.left)
  const rightCollapsed = usePanelStore((s) => s.collapsed.right)
  const togglePanel = usePanelStore((s) => s.toggle)
  const activeRef = useRef<HTMLDivElement | null>(null)
  const [menu, setMenu] = useState<TabMenuState | null>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  // 标签多到需要横向滚动时，切换文件后把当前标签滚进可视区
  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [file?.path])

  // 点别处 / 按 Esc 关掉右键菜单
  useEffect(() => {
    if (!menu) return
    // 点菜单本身不要关（否则 mousedown 就把菜单拆了，click 收不到）
    const close = (event: MouseEvent): void => {
      if (menuRef.current?.contains(event.target as Node)) return
      setMenu(null)
    }
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setMenu(null)
    }
    document.addEventListener('mousedown', close, true)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('mousedown', close, true)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [menu])

  // 菜单位置别超出窗口
  useLayoutEffect(() => {
    const el = menuRef.current
    if (!el || !menu) return
    const rect = el.getBoundingClientRect()
    el.style.left = `${Math.max(8, Math.min(menu.x, window.innerWidth - rect.width - 8))}px`
    el.style.top = `${Math.max(8, Math.min(menu.y, window.innerHeight - rect.height - 8))}px`
  }, [menu])

  // 收起的面板不占位，展开按钮挪到标签栏两端；没有标签但面板收着时也要保留标签栏来放按钮
  const showLeftToggle = leftCollapsed
  const showRightToggle = rightCollapsed && file !== null
  if (tabs.length === 0 && !showLeftToggle && !showRightToggle) return null

  return (
    <>
      <div className="tab-bar" role="tablist">
        {showLeftToggle && (
          <button
            type="button"
            className="panel-toggle tab-toggle start"
            title="展开文件面板"
            aria-label="展开文件面板"
            onClick={() => togglePanel('left')}
          >
            »
          </button>
        )}
        {tabs.map((path) => {
          const active = file !== null && samePath(file.path, path)
          return (
            <div
              key={path}
              ref={active ? activeRef : undefined}
              className={`tab${active ? ' active' : ''}`}
              role="tab"
              aria-selected={active}
              title={path}
              onMouseDown={(event) => {
                // 中键关闭（和浏览器一致）
                if (event.button === 1) {
                  event.preventDefault()
                  void closeTab(path)
                  return
                }
                if (event.button !== 0) return
                event.preventDefault()
                void switchTab(path)
              }}
              onContextMenu={(event) => {
                event.preventDefault()
                event.stopPropagation()
                const index = tabs.findIndex((tab) => samePath(tab, path))
                setMenu({
                  x: event.clientX,
                  y: event.clientY,
                  path,
                  hasRight: index >= 0 && index < tabs.length - 1
                })
              }}
            >
              <span className="tab-name">{baseName(path)}</span>
              {active && dirty && <span className="tab-dirty">●</span>}
              <button
                type="button"
                className="tab-close"
                title="关闭"
                onMouseDown={(event) => event.stopPropagation()}
                onClick={(event) => {
                  event.stopPropagation()
                  void closeTab(path)
                }}
              >
                ×
              </button>
            </div>
          )
        })}
        {showRightToggle && (
          <button
            type="button"
            className="panel-toggle tab-toggle end"
            title="展开大纲"
            aria-label="展开大纲"
            onClick={() => togglePanel('right')}
          >
            «
          </button>
        )}
      </div>
      {menu && (
        <div className="tree-menu tab-menu" ref={menuRef} role="menu" style={{ left: menu.x, top: menu.y }}>
          <button
            type="button"
            onClick={() => {
              setMenu(null)
              void closeTab(menu.path)
            }}
          >
            关闭
          </button>
          <button
            type="button"
            onClick={() => {
              setMenu(null)
              void closeOtherTabs(menu.path)
            }}
          >
            关闭其他标签页
          </button>
          <button
            type="button"
            disabled={!menu.hasRight}
            onClick={() => {
              setMenu(null)
              void closeTabsToRight(menu.path)
            }}
          >
            关闭右侧标签页
          </button>
          <div className="tree-menu-sep" />
          <button
            type="button"
            onClick={() => {
              setMenu(null)
              void closeAllTabs()
            }}
          >
            关闭全部标签页
          </button>
          <div className="tree-menu-sep" />
          <button
            type="button"
            onClick={() => {
              setMenu(null)
              window.api.showInFolder(menu.path)
            }}
          >
            在资源管理器中显示
          </button>
          <button
            type="button"
            onClick={() => {
              setMenu(null)
              void navigator.clipboard.writeText(menu.path)
            }}
          >
            复制文件路径
          </button>
        </div>
      )}
    </>
  )
}
