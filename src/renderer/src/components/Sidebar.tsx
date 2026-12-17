import FileTree from './FileTree'
import SearchPanel from './SearchPanel'
import { usePanelStore } from '@renderer/stores/panel.store'

/** 左侧面板：搜索常驻顶部 + 文件树。收起后不占位，展开按钮在标签栏左端 */
export default function Sidebar() {
  const collapsed = usePanelStore((s) => s.collapsed.left)
  const toggle = usePanelStore((s) => s.toggle)

  if (collapsed) return null

  return (
    <aside className="sidebar" aria-label="文件面板">
      <div className="panel-head">
        <span className="panel-title">文件</span>
        <button
          type="button"
          className="panel-toggle"
          title="收起文件面板"
          aria-label="收起文件面板"
          onClick={() => toggle('left')}
        >
          «
        </button>
      </div>
      <SearchPanel />
      <div className="sidebar-body">
        <FileTree />
      </div>
    </aside>
  )
}
