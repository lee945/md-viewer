import Outline from './Outline'
import FileTree from './FileTree'
import SearchPanel from './SearchPanel'
import { useAppStore } from '@renderer/stores/app.store'

export default function Sidebar() {
  const file = useAppStore((s) => s.file)
  const tab = useAppStore((s) => s.sidebarTab)
  const setTab = useAppStore((s) => s.setSidebarTab)
  // 没有文档时大纲无意义，强制显示文件树；搜索不依赖当前文档
  const active = file || tab === 'search' ? tab : 'files'

  return (
    <aside className="sidebar">
      <div className="sidebar-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={active === 'outline'}
          className={active === 'outline' ? 'active' : ''}
          onClick={() => setTab('outline')}
        >
          大纲
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={active === 'files'}
          className={active === 'files' ? 'active' : ''}
          onClick={() => setTab('files')}
        >
          文件
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={active === 'search'}
          className={active === 'search' ? 'active' : ''}
          onClick={() => setTab('search')}
        >
          搜索
        </button>
      </div>
      <div className="sidebar-body">
        {active === 'outline' ? <Outline /> : active === 'files' ? <FileTree /> : <SearchPanel />}
      </div>
    </aside>
  )
}
