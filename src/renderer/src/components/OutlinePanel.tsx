import Outline from './Outline'
import { usePanelStore } from '@renderer/stores/panel.store'

/** 右侧面板：文档大纲。收起后不占位，展开按钮在标签栏右端 */
export default function OutlinePanel() {
  const collapsed = usePanelStore((s) => s.collapsed.right)
  const toggle = usePanelStore((s) => s.toggle)

  if (collapsed) return null

  return (
    <aside className="outline-panel" aria-label="大纲面板">
      <div className="panel-head">
        <span className="panel-title">大纲</span>
        <button
          type="button"
          className="panel-toggle"
          title="收起大纲"
          aria-label="收起大纲"
          onClick={() => toggle('right')}
        >
          »
        </button>
      </div>
      <div className="sidebar-body">
        <Outline />
      </div>
    </aside>
  )
}
