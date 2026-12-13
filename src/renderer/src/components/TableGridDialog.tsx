import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { TABLE_INSERT_MAX_COLS, TABLE_INSERT_MAX_ROWS } from '@renderer/markdown/table-source'

/** 网格最多画到 8 × 8，更大的表格用下面的数字框输入 */
const GRID_ROWS = 8
const GRID_COLS = 8

export interface TableGridDialogProps {
  /** 弹层左上角（屏幕坐标），由调用方按光标位置算好 */
  anchor: { x: number; y: number }
  onPick(rows: number, cols: number): void
  onClose(): void
}

function clampSize(value: number, max: number): number {
  if (!Number.isFinite(value)) return 1
  return Math.min(max, Math.max(1, Math.round(value)))
}

function parseSize(text: string, fallback: number, max: number): number {
  const value = Number.parseInt(text, 10)
  return clampSize(Number.isNaN(value) ? fallback : value, max)
}

/**
 * 建表弹层：拖过网格选行列数，或直接输入行列数。
 * 网格计数含表头行（选 3 × 4 = 表头 + 2 行数据）。
 */
export default function TableGridDialog({ anchor, onPick, onClose }: TableGridDialogProps) {
  const [rows, setRows] = useState('3')
  const [cols, setCols] = useState('3')
  const [hover, setHover] = useState<{ row: number; col: number } | null>(null)
  const rowsRef = useRef<HTMLInputElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)

  // 落在屏幕外时向里收，别让弹层被窗口切掉
  useLayoutEffect(() => {
    const panel = panelRef.current
    if (!panel) return
    const rect = panel.getBoundingClientRect()
    panel.style.left = `${Math.max(8, Math.min(anchor.x, window.innerWidth - rect.width - 8))}px`
    panel.style.top = `${Math.max(8, Math.min(anchor.y, window.innerHeight - rect.height - 8))}px`
  }, [anchor])

  useEffect(() => {
    const input = rowsRef.current
    if (!input) return
    input.focus()
    input.select()
  }, [])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
        return
      }
      if (event.key === 'Enter') {
        event.preventDefault()
        onPick(
          parseSize(rows, 3, TABLE_INSERT_MAX_ROWS),
          parseSize(cols, 3, TABLE_INSERT_MAX_COLS)
        )
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [rows, cols, onPick, onClose])

  // 悬停网格时同步数字框：悬停到 4 × 5 直接按回车也建 4 × 5
  const track = (row: number, col: number): void => {
    setHover({ row, col })
    setRows(String(row))
    setCols(String(col))
  }

  const activeRows = hover?.row ?? parseSize(rows, 3, TABLE_INSERT_MAX_ROWS)
  const activeCols = hover?.col ?? parseSize(cols, 3, TABLE_INSERT_MAX_COLS)

  return (
    <div
      className="table-grid-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="table-grid-panel" ref={panelRef} role="dialog" aria-label="插入表格">
        <div className="table-grid-title">选择表格大小</div>
        <div
          className="table-grid"
          onMouseLeave={() => setHover(null)}
          // 点在格子之间的缝隙里时按当前悬停的大小建表，不浪费这一下点击（点格子本身由按钮处理）
          onClick={(event) => {
            if (event.target === event.currentTarget && hover) onPick(hover.row, hover.col)
          }}
        >
          {Array.from({ length: GRID_ROWS }, (_, row) =>
            Array.from({ length: GRID_COLS }, (_, col) => {
              const on = row < activeRows && col < activeCols
              return (
                <button
                  key={`${row}-${col}`}
                  type="button"
                  tabIndex={-1}
                  className={on ? 'table-grid-cell on' : 'table-grid-cell'}
                  aria-label={`${row + 1} 行 ${col + 1} 列`}
                  onMouseEnter={() => track(row + 1, col + 1)}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => onPick(row + 1, col + 1)}
                />
              )
            })
          )}
        </div>
        <div className="table-grid-size">{`${activeRows} 行 × ${activeCols} 列（含表头）`}</div>
        <div className="table-grid-inputs">
          <label>
            行
            <input
              ref={rowsRef}
              type="number"
              min={1}
              max={TABLE_INSERT_MAX_ROWS}
              value={rows}
              onChange={(event) => setRows(event.target.value)}
              onFocus={() => setHover(null)}
            />
          </label>
          <label>
            列
            <input
              type="number"
              min={1}
              max={TABLE_INSERT_MAX_COLS}
              value={cols}
              onChange={(event) => setCols(event.target.value)}
              onFocus={() => setHover(null)}
            />
          </label>
        </div>
        <div className="table-grid-actions">
          <button type="button" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="primary"
            onClick={() =>
              onPick(
                parseSize(rows, 3, TABLE_INSERT_MAX_ROWS),
                parseSize(cols, 3, TABLE_INSERT_MAX_COLS)
              )
            }
          >
            插入
          </button>
        </div>
      </div>
    </div>
  )
}
