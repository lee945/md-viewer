import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { DirEntry } from '@shared/types'
import { isPathInside } from '@shared/paths'
import { baseName } from '@renderer/markdown/paths'
import { samePath } from '@renderer/stores/persist'
import { useAppStore } from '@renderer/stores/app.store'

interface DirNode {
  entries?: DirEntry[]
  error?: string
}

interface MenuState {
  x: number
  y: number
  dirPath: string
  entry?: DirEntry
}

interface PromptState {
  mode: 'file' | 'dir' | 'rename'
  dirPath: string
  entry?: DirEntry
}

type SortBy = 'name' | 'time'
type SortOrder = 'asc' | 'desc'

const SORT_KEY = 'mdv.treeSort'

function loadSort(): { by: SortBy; order: SortOrder } {
  try {
    const data = JSON.parse(localStorage.getItem(SORT_KEY) ?? '') as Partial<{
      by: SortBy
      order: SortOrder
    }>
    if (
      (data.by === 'name' || data.by === 'time') &&
      (data.order === 'asc' || data.order === 'desc')
    ) {
      return { by: data.by, order: data.order }
    }
  } catch {
    // 损坏的存储回落到默认排序
  }
  return { by: 'name', order: 'asc' }
}

function sortEntries(entries: DirEntry[], by: SortBy, order: SortOrder): DirEntry[] {
  const direction = order === 'asc' ? 1 : -1
  return [...entries].sort((a, b) => {
    if (a.isDir !== b.isDir) return a.isDir ? -1 : 1
    const base =
      by === 'time'
        ? a.mtime - b.mtime
        : a.name.localeCompare(b.name, 'zh-Hans-CN', { numeric: true })
    return base * direction
  })
}

function parentDir(target: string): string {
  const index = Math.max(target.lastIndexOf('\\'), target.lastIndexOf('/'))
  return index > 0 ? target.slice(0, index) : target
}

export default function FileTree() {
  const file = useAppStore((s) => s.file)
  const workspaceRoot = useAppStore((s) => s.workspaceRoot)
  const dirty = useAppStore((s) => s.dirty)
  const openPath = useAppStore((s) => s.openPath)
  const openPathInCurrentTab = useAppStore((s) => s.openPathInCurrentTab)
  const openWorkspaceDialog = useAppStore((s) => s.openWorkspaceDialog)
  const closeFile = useAppStore((s) => s.closeFile)
  const setError = useAppStore((s) => s.setError)
  const root = workspaceRoot ?? ''
  const [cache, setCache] = useState<Record<string, DirNode>>({})
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [menu, setMenu] = useState<MenuState | null>(null)
  const [prompt, setPrompt] = useState<PromptState | null>(null)
  const [promptValue, setPromptValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [sort, setSort] = useState(loadSort)
  const cacheRef = useRef(cache)
  cacheRef.current = cache
  const treeRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  const loadDir = useCallback(async (dirPath: string) => {
    const result = await window.api.listDir(dirPath)
    setCache((prev) => ({
      ...prev,
      [dirPath]: result.ok ? { entries: result.data } : { error: result.error }
    }))
  }, [])

  useEffect(() => {
    setCache({})
    setExpanded(new Set())
    if (root) void loadDir(root)
  }, [root, loadDir])

  useEffect(() => {
    return window.api.onDirChanged((dirPath) => {
      // 根目录始终刷新；其余目录仅在已加载（用户展开过）时刷新
      if (dirPath === root || cacheRef.current[dirPath]) void loadDir(dirPath)
    })
  }, [root, loadDir])

  useEffect(() => {
    if (!menu) return
    const close = (): void => setMenu(null)
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') close()
    }
    window.addEventListener('mousedown', close)
    window.addEventListener('blur', close)
    window.addEventListener('resize', close)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', close)
      window.removeEventListener('blur', close)
      window.removeEventListener('resize', close)
      window.removeEventListener('keydown', onKey)
    }
  }, [menu])

  // 右键菜单挂在整个侧栏内容区：文件列表下方的空白与内边距也能弹出
  useEffect(() => {
    const body = treeRef.current?.parentElement
    if (!body) return
    const onContext = (event: MouseEvent): void => {
      if (!root) return
      if ((event.target as HTMLElement).closest('.tree-row')) return
      event.preventDefault()
      setMenu({ x: event.clientX, y: event.clientY, dirPath: root })
    }
    body.addEventListener('contextmenu', onContext)
    return () => body.removeEventListener('contextmenu', onContext)
  }, [root])

  // 贴着窗口边缘时把菜单收进视口：右侧/底部放不下就向左/向上翻
  useLayoutEffect(() => {
    const el = menuRef.current
    if (!el || !menu) return
    const rect = el.getBoundingClientRect()
    const margin = 6
    let x = menu.x
    let y = menu.y
    if (x + rect.width > window.innerWidth - margin) {
      x = Math.max(margin, window.innerWidth - rect.width - margin)
    }
    if (y + rect.height > window.innerHeight - margin) {
      y = Math.max(margin, window.innerHeight - rect.height - margin)
    }
    el.style.left = `${x}px`
    el.style.top = `${y}px`
  }, [menu])

  if (!root) {
    return (
      <div className="tree">
        <p className="tree-empty">还没有打开文件夹</p>
        <button
          type="button"
          className="tree-open"
          onClick={() => void openWorkspaceDialog()}
        >
          打开文件夹…
        </button>
      </div>
    )
  }

  const toggle = (entry: DirEntry): void => {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(entry.path)) {
        next.delete(entry.path)
      } else {
        next.add(entry.path)
        if (!cache[entry.path]) void loadDir(entry.path)
      }
      return next
    })
  }

  const refresh = (): void => {
    setCache({})
    void loadDir(root)
    for (const dirPath of expanded) void loadDir(dirPath)
  }

  const openMenu = (event: React.MouseEvent, dirPath: string, entry?: DirEntry): void => {
    event.preventDefault()
    event.stopPropagation()
    setMenu({ x: event.clientX, y: event.clientY, dirPath, entry })
  }

  const updateSort = (patch: Partial<{ by: SortBy; order: SortOrder }>): void => {
    const next = { ...sort, ...patch }
    setSort(next)
    localStorage.setItem(SORT_KEY, JSON.stringify(next))
  }

  const startPrompt = (mode: PromptState['mode'], dirPath: string, entry?: DirEntry): void => {
    setMenu(null)
    setPrompt({ mode, dirPath, entry })
    setPromptValue(mode === 'rename' ? (entry?.name ?? '') : '')
  }

  const submitPrompt = async (): Promise<void> => {
    if (!prompt || busy) return
    setBusy(true)
    try {
      if (prompt.mode === 'rename' && prompt.entry) {
        const entry = prompt.entry
        const isCurrent = file !== null && samePath(file.path, entry.path)
        if (isCurrent && dirty) {
          setError('请先保存当前文件，再重命名')
          return
        }
        const result = await window.api.renameEntry(entry.path, promptValue)
        if (!result.ok) {
          setError(result.error)
          return
        }
        setPrompt(null)
        setExpanded((prev) => {
          if (!prev.has(entry.path)) return prev
          const next = new Set(prev)
          next.delete(entry.path)
          next.add(result.data.path)
          return next
        })
        refresh()
        if (isCurrent) await openPathInCurrentTab(result.data.path)
        return
      }
      const isDir = prompt.mode === 'dir'
      const result = await window.api.createEntry(prompt.dirPath, promptValue, isDir)
      if (!result.ok) {
        setError(result.error)
        return
      }
      setPrompt(null)
      setExpanded((prev) => new Set(prev).add(prompt.dirPath))
      void loadDir(prompt.dirPath)
      refresh()
      if (!isDir) await openPath(result.data.path)
    } finally {
      setBusy(false)
    }
  }

  const removeEntry = async (entry: DirEntry): Promise<void> => {
    setMenu(null)
    const isCurrentFile = file !== null && samePath(file.path, entry.path)
    const containsCurrent = entry.isDir && file !== null && isPathInside(entry.path, file.path)
    if ((isCurrentFile || containsCurrent) && dirty) {
      setError('请先保存当前文件，再删除')
      return
    }
    const result = await window.api.deleteEntry(entry.path)
    if (!result.ok) {
      setError(result.error)
      return
    }
    if (!result.data) return
    if (isCurrentFile || containsCurrent) closeFile()
    refresh()
  }

  const hint = (dirPath: string, depth: number, text: string, isError = false): ReactNode => (
    <div
      key={`${dirPath}-${text}`}
      className={`tree-hint${isError ? ' error' : ''}`}
      style={{ paddingLeft: 22 + depth * 14 }}
      title={isError ? text : undefined}
    >
      {text}
    </div>
  )

  const renderDir = (dirPath: string, depth: number): ReactNode => {
    const node = cache[dirPath]
    if (!node) return hint(dirPath, depth, '加载中…')
    if (node.error) return hint(dirPath, depth, node.error, true)
    const entries = sortEntries(node.entries ?? [], sort.by, sort.order)
    if (entries.length === 0) return hint(dirPath, depth, '空目录')

    return entries.map((entry) => {
      if (entry.isDir) {
        const open = expanded.has(entry.path)
        return (
          <div key={entry.path}>
            <button
              type="button"
              className="tree-row tree-dir"
              style={{ paddingLeft: 6 + depth * 14 }}
              title={entry.path}
              draggable
              onDragStart={(event) => {
                event.preventDefault()
                window.api.startDrag(entry.path)
              }}
              onClick={() => toggle(entry)}
              onContextMenu={(event) => openMenu(event, entry.path, entry)}
            >
              <span className="tree-caret">{open ? '▾' : '▸'}</span>
              <span className="tree-name">{entry.name}</span>
            </button>
            {open && renderDir(entry.path, depth + 1)}
          </div>
        )
      }
      return (
        <button
          key={entry.path}
          type="button"
          className={`tree-row tree-file${file && entry.path === file.path ? ' active' : ''}`}
          style={{ paddingLeft: 22 + depth * 14 }}
          title={entry.path}
          draggable
          onDragStart={(event) => {
            event.preventDefault()
            window.api.startDrag(entry.path)
          }}
          onClick={() => void openPathInCurrentTab(entry.path)}
          onContextMenu={(event) => openMenu(event, parentDir(entry.path), entry)}
        >
          <span className="tree-file-icon" aria-hidden="true" />
          <span className="tree-name">{entry.name}</span>
        </button>
      )
    })
  }

  return (
    <div className="tree" ref={treeRef}>
      <div className="tree-root">
        <span className="tree-root-name" title={root}>
          {baseName(root)}
        </span>
        <button type="button" className="tree-refresh" title="刷新" onClick={refresh}>
          ⟳
        </button>
      </div>
      {renderDir(root, 0)}
      {menu && (
        <div
          className="tree-menu"
          ref={menuRef}
          style={{ left: menu.x, top: menu.y }}
          onMouseDown={(event) => event.stopPropagation()}
        >
          <button type="button" onClick={() => startPrompt('file', menu.dirPath)}>
            新建文件
          </button>
          <button type="button" onClick={() => startPrompt('dir', menu.dirPath)}>
            新建文件夹
          </button>
          {menu.entry && (
            <>
              <div className="tree-menu-sep" />
              <button
                type="button"
                onClick={() => {
                  window.api.showInFolder(menu.entry!.path)
                  setMenu(null)
                }}
              >
                打开文件位置
              </button>
              {!menu.entry.isDir && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      const path = menu.entry!.path
                      setMenu(null)
                      void openPath(path)
                    }}
                  >
                    新建标签页
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      window.api.openInNewWindow(menu.entry!.path)
                      setMenu(null)
                    }}
                  >
                    在新窗口打开
                  </button>
                </>
              )}
              <div className="tree-menu-sep" />
              <button
                type="button"
                onClick={() => startPrompt('rename', menu.dirPath, menu.entry)}
              >
                重命名
              </button>
              <button type="button" className="danger" onClick={() => void removeEntry(menu.entry!)}>
                删除
              </button>
            </>
          )}
          {!menu.entry && (
            <>
              <div className="tree-menu-sep" />
              <div className="tree-menu-label">排序</div>
              <button
                type="button"
                className={sort.by === 'name' ? 'checked' : ''}
                onClick={() => updateSort({ by: 'name' })}
              >
                <span className="tree-menu-check">{sort.by === 'name' ? '✓' : ''}</span>文件名
              </button>
              <button
                type="button"
                className={sort.by === 'time' ? 'checked' : ''}
                onClick={() => updateSort({ by: 'time' })}
              >
                <span className="tree-menu-check">{sort.by === 'time' ? '✓' : ''}</span>修改时间
              </button>
              <button
                type="button"
                className={sort.order === 'asc' ? 'checked' : ''}
                onClick={() => updateSort({ order: 'asc' })}
              >
                <span className="tree-menu-check">{sort.order === 'asc' ? '✓' : ''}</span>升序
              </button>
              <button
                type="button"
                className={sort.order === 'desc' ? 'checked' : ''}
                onClick={() => updateSort({ order: 'desc' })}
              >
                <span className="tree-menu-check">{sort.order === 'desc' ? '✓' : ''}</span>降序
              </button>
            </>
          )}
        </div>
      )}
      {prompt && (
        <div className="dialog-mask" onMouseDown={() => setPrompt(null)}>
          <form
            className="dialog-box"
            onMouseDown={(event) => event.stopPropagation()}
            onSubmit={(event) => {
              event.preventDefault()
              void submitPrompt()
            }}
          >
            <div className="dialog-title">
              {prompt.mode === 'rename'
                ? '重命名'
                : prompt.mode === 'dir'
                  ? '新建文件夹'
                  : '新建文件'}
            </div>
            <input
              className="dialog-input"
              autoFocus
              value={promptValue}
              placeholder="名称"
              onChange={(event) => setPromptValue(event.target.value)}
            />
            <div className="dialog-actions">
              <button type="button" onClick={() => setPrompt(null)}>
                取消
              </button>
              <button type="submit" disabled={busy}>
                {busy ? '处理中…' : '确定'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
