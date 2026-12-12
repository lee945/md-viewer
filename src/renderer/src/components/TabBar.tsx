import { useEffect, useRef } from 'react'
import { baseName } from '@renderer/markdown/paths'
import { useAppStore } from '@renderer/stores/app.store'
import { samePath } from '@renderer/stores/persist'

export default function TabBar() {
  const tabs = useAppStore((s) => s.tabs)
  const file = useAppStore((s) => s.file)
  const dirty = useAppStore((s) => s.dirty)
  const switchTab = useAppStore((s) => s.switchTab)
  const closeTab = useAppStore((s) => s.closeTab)
  const activeRef = useRef<HTMLDivElement | null>(null)

  // 标签多到需要横向滚动时，切换文件后把当前标签滚进可视区
  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [file?.path])

  if (tabs.length === 0) return null

  return (
    <div className="tab-bar" role="tablist">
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
              if (event.button !== 0) return
              event.preventDefault()
              void switchTab(path)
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
    </div>
  )
}
