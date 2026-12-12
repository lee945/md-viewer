import { useEffect, useMemo, useRef, useState } from 'react'
import { useAppStore } from '@renderer/stores/app.store'
import { useReadingStore } from '@renderer/stores/reading.store'
import { countDocStats } from '@renderer/markdown/stats'

/** 底部状态栏：字数统计（点击看明细）+ 专注 / 打字机模式开关 */
export default function StatusBar() {
  const file = useAppStore((s) => s.file)
  const viewMode = useAppStore((s) => s.viewMode)
  const reading = useReadingStore((s) => s.settings)
  const setReading = useReadingStore((s) => s.setReading)
  const [detail, setDetail] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)

  const stats = useMemo(() => countDocStats(file?.content ?? ''), [file?.content])
  const rendering = viewMode !== 'split'

  useEffect(() => {
    if (!detail) return
    const onDown = (event: MouseEvent): void => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) setDetail(false)
    }
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setDetail(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [detail])

  if (!file) return null

  return (
    <div className="status-bar" role="status">
      <div className="status-modes">
        <button
          type="button"
          className={`status-toggle${reading.focusMode && rendering ? ' active' : ''}`}
          disabled={!rendering}
          title={rendering ? '专注模式：非当前段落变暗' : '分屏模式下不可用'}
          onClick={() => setReading({ focusMode: !reading.focusMode })}
        >
          专注
        </button>
        <button
          type="button"
          className={`status-toggle${reading.typewriterMode ? ' active' : ''}`}
          title="打字机模式：光标所在行保持在视口中线"
          onClick={() => setReading({ typewriterMode: !reading.typewriterMode })}
        >
          打字机
        </button>
      </div>
      <div className="status-count" ref={wrapRef}>
        {detail && (
          <div className="status-popover">
            <div className="status-row">
              <span>字数</span>
              <span>{stats.words}</span>
            </div>
            <div className="status-row">
              <span>字符（不含空格）</span>
              <span>{stats.charsNoSpace}</span>
            </div>
            <div className="status-row">
              <span>字符（含空格）</span>
              <span>{stats.chars}</span>
            </div>
            <div className="status-row">
              <span>段落</span>
              <span>{stats.paragraphs}</span>
            </div>
            <div className="status-row">
              <span>行数</span>
              <span>{stats.lines}</span>
            </div>
          </div>
        )}
        <button type="button" className="status-count-btn" onClick={() => setDetail((v) => !v)}>
          {stats.words} 字 · {stats.charsNoSpace} 字符 · {stats.lines} 行
        </button>
      </div>
    </div>
  )
}
