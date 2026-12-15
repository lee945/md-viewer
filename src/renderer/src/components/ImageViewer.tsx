import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { imageDisplayName, imageSrcToPath } from '@shared/image'
import { useImageStore } from '@renderer/stores/image.store'
import { copyImage, saveImage } from '@renderer/image/actions'

const MIN_SCALE = 0.02
const MAX_SCALE = 40
const FIT_PADDING = 32

interface View {
  scale: number
  x: number
  y: number
}

interface DragState {
  pointerId: number
  startX: number
  startY: number
  baseX: number
  baseY: number
}

/**
 * 全屏图片查看器：滚轮以光标为中心缩放、按住拖动平移、
 * 1:1 / 适应窗口、←/→ 在同一文档的图片之间切换、双击或 Esc 关闭。
 * 分屏预览和编辑器里的图片共用。
 */
export default function ImageViewer() {
  const viewer = useImageStore((s) => s.viewer)
  const closeViewer = useImageStore((s) => s.closeViewer)
  const stepViewer = useImageStore((s) => s.stepViewer)

  const imgRef = useRef<HTMLImageElement | null>(null)
  const viewRef = useRef<View>({ scale: 1, x: 0, y: 0 })
  const dragRef = useRef<DragState | null>(null)
  /** 用户手动缩放/平移过之后，窗口尺寸变化就不再强行重新适应 */
  const manualRef = useRef(false)
  const [percent, setPercent] = useState(100)
  const [dragging, setDragging] = useState(false)
  const [size, setSize] = useState<{ w: number; h: number } | null>(null)
  const [failed, setFailed] = useState(false)

  const src = viewer?.ref.src ?? null
  const alt = viewer?.ref.alt ?? ''
  const total = viewer?.list.length ?? 0
  const index = viewer?.index ?? 0
  const hasSiblings = total > 1

  const paint = useCallback(() => {
    const view = viewRef.current
    const img = imgRef.current
    if (img) img.style.transform = `translate3d(${view.x}px, ${view.y}px, 0) scale(${view.scale})`
    setPercent(Math.round(view.scale * 100))
  }, [])

  /** 缩放到完整放进窗口；小图不放大 */
  const fit = useCallback(() => {
    const img = imgRef.current
    const width = img?.naturalWidth ?? 0
    const height = img?.naturalHeight ?? 0
    if (!img || !width || !height) return
    const scale = Math.max(
      MIN_SCALE,
      Math.min(
        (window.innerWidth - FIT_PADDING * 2) / width,
        (window.innerHeight - FIT_PADDING * 2) / height,
        1
      )
    )
    viewRef.current = {
      scale,
      x: (window.innerWidth - width * scale) / 2,
      y: (window.innerHeight - height * scale) / 2
    }
    manualRef.current = false
    paint()
  }, [paint])

  /** 1:1 原始像素，居中 */
  const actualSize = useCallback(() => {
    const img = imgRef.current
    const width = img?.naturalWidth ?? 0
    const height = img?.naturalHeight ?? 0
    if (!img || !width || !height) return
    viewRef.current = {
      scale: 1,
      x: (window.innerWidth - width) / 2,
      y: (window.innerHeight - height) / 2
    }
    manualRef.current = true
    paint()
  }, [paint])

  /** 以 (cx, cy) 为锚点缩放：光标下的那个像素保持不动 */
  const zoomAt = useCallback(
    (cx: number, cy: number, factor: number) => {
      const view = viewRef.current
      const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, view.scale * factor))
      if (Math.abs(scale - view.scale) < 0.0001) return
      const ratio = scale / view.scale
      viewRef.current = {
        scale,
        x: cx - (cx - view.x) * ratio,
        y: cy - (cy - view.y) * ratio
      }
      manualRef.current = true
      paint()
    },
    [paint]
  )

  const zoomCenter = useCallback(
    (factor: number) => zoomAt(window.innerWidth / 2, window.innerHeight / 2, factor),
    [zoomAt]
  )

  const panBy = useCallback(
    (dx: number, dy: number) => {
      viewRef.current = { ...viewRef.current, x: viewRef.current.x + dx, y: viewRef.current.y + dy }
      manualRef.current = true
      paint()
    },
    [paint]
  )

  // 打开/关闭：锁住页面滚动
  useEffect(() => {
    if (!src) return
    document.documentElement.classList.add('img-viewer-open')
    return () => {
      document.documentElement.classList.remove('img-viewer-open')
    }
  }, [src])

  // 换图（含 ←/→ 翻页）：视图归零，等 onLoad 里再适应窗口
  useEffect(() => {
    if (!src) return
    viewRef.current = { scale: 1, x: 0, y: 0 }
    manualRef.current = false
    setSize(null)
    setFailed(false)
    setDragging(false)
    dragRef.current = null
  }, [src])

  // 窗口尺寸变化：没手动缩放/拖动过就重新适应，手动调过的保持原样
  useEffect(() => {
    if (!src) return
    const onResize = (): void => {
      if (!manualRef.current) fit()
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [src, fit])

  // 图片已解码（命中缓存时 onLoad 不一定触发）就直接适应窗口
  useLayoutEffect(() => {
    const img = imgRef.current
    if (!src || !img) return
    if (!img.complete || !img.naturalWidth) return
    setSize({ w: img.naturalWidth, h: img.naturalHeight })
    fit()
  }, [src, fit])

  useEffect(() => {
    if (!src) return
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        closeViewer()
        return
      }
      if (event.ctrlKey || event.metaKey || event.altKey) return
      if (event.key === '0') {
        event.preventDefault()
        event.stopPropagation()
        fit()
        return
      }
      if (event.key === '1') {
        event.preventDefault()
        event.stopPropagation()
        actualSize()
        return
      }
      if (event.key === '+' || event.key === '=') {
        event.preventDefault()
        event.stopPropagation()
        zoomCenter(1.25)
        return
      }
      if (event.key === '-' || event.key === '_') {
        event.preventDefault()
        event.stopPropagation()
        zoomCenter(0.8)
        return
      }
      if (event.key === 'PageUp' || event.key === 'PageDown') {
        event.preventDefault()
        event.stopPropagation()
        stepViewer(event.key === 'PageUp' ? -1 : 1)
        return
      }
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault()
        event.stopPropagation()
        // 有多张图时左右键翻页；只有一张时当平移用
        if (hasSiblings) stepViewer(event.key === 'ArrowLeft' ? -1 : 1)
        else panBy(event.key === 'ArrowLeft' ? -60 : 60, 0)
        return
      }
      if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        event.preventDefault()
        event.stopPropagation()
        panBy(0, event.key === 'ArrowUp' ? -60 : 60)
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [
    src,
    hasSiblings,
    closeViewer,
    fit,
    actualSize,
    zoomCenter,
    panBy,
    stepViewer
  ])

  useEffect(() => {
    if (!src) return
    const onWheel = (event: WheelEvent): void => {
      if (!event.deltaY) return
      event.preventDefault()
      // 触控板和滚轮统一按指数缩放，手感更线性
      const factor = Math.exp(
        event.deltaMode === 1 ? -event.deltaY * 0.05 : -event.deltaY * 0.0015
      )
      zoomAt(event.clientX, event.clientY, factor)
    }
    window.addEventListener('wheel', onWheel, { passive: false })
    return () => window.removeEventListener('wheel', onWheel)
  }, [src, zoomAt])

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return
    if ((event.target as Element).closest('.img-viewer-toolbar, .img-viewer-top, .img-viewer-nav')) {
      return
    }
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      baseX: viewRef.current.x,
      baseY: viewRef.current.y
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    setDragging(true)
  }

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    viewRef.current = {
      ...viewRef.current,
      x: drag.baseX + (event.clientX - drag.startX),
      y: drag.baseY + (event.clientY - drag.startY)
    }
    manualRef.current = true
    paint()
  }

  const endDrag = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (dragRef.current?.pointerId !== event.pointerId) return
    dragRef.current = null
    setDragging(false)
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }

  if (!viewer || !src) return null

  const localPath = imageSrcToPath(src)
  const name = imageDisplayName(src)
  const dimension = size ? `${size.w} × ${size.h}` : ''

  return createPortal(
    <div className={`img-viewer${dragging ? ' is-dragging' : ''}`} role="dialog" aria-label="图片查看">
      <div
        className="img-viewer-stage"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onDoubleClick={(event) => {
          if ((event.target as Element).closest('.img-viewer-toolbar, .img-viewer-top, .img-viewer-nav')) {
            return
          }
          closeViewer()
        }}
      >
        <img
          ref={imgRef}
          className="img-viewer-img"
          src={src}
          alt={alt}
          draggable={false}
          style={failed ? { visibility: 'hidden' } : undefined}
          onLoad={(event) => {
            const img = event.currentTarget
            setFailed(false)
            setSize({ w: img.naturalWidth, h: img.naturalHeight })
            fit()
          }}
          onError={() => {
            setFailed(true)
          }}
        />
        {failed && (
          <div className="img-viewer-failed" role="status">
            <div className="img-viewer-failed-title">图片加载失败</div>
            <div className="img-viewer-failed-name">{localPath ?? name}</div>
          </div>
        )}
      </div>

      <div className="img-viewer-top">
        <span className="img-viewer-title" title={localPath ?? src}>
          {name}
          {dimension && <span className="img-viewer-size">{dimension}</span>}
        </span>
        <button type="button" className="img-viewer-btn" title="关闭（Esc）" onClick={closeViewer}>
          ×
        </button>
      </div>

      {hasSiblings && (
        <>
          <button
            type="button"
            className="img-viewer-nav prev"
            title="上一张（←）"
            onClick={() => stepViewer(-1)}
          >
            ‹
          </button>
          <button
            type="button"
            className="img-viewer-nav next"
            title="下一张（→）"
            onClick={() => stepViewer(1)}
          >
            ›
          </button>
          <div className="img-viewer-count">
            {index + 1} / {total}
          </div>
        </>
      )}

      <div className="img-viewer-toolbar">
        <button type="button" className="img-viewer-btn" title="原始大小（1）" onClick={actualSize}>
          1:1
        </button>
        <button type="button" className="img-viewer-btn" title="适应窗口（0）" onClick={fit}>
          适应
        </button>
        <button
          type="button"
          className="img-viewer-btn"
          title="缩小（-）"
          onClick={() => zoomCenter(0.8)}
        >
          −
        </button>
        <span className="img-viewer-zoom">{percent}%</span>
        <button
          type="button"
          className="img-viewer-btn"
          title="放大（+）"
          onClick={() => zoomCenter(1.25)}
        >
          +
        </button>
        <span className="img-viewer-sep" />
        <button
          type="button"
          className="img-viewer-btn"
          title="复制图片（位图）"
          onClick={() => copyImage(src)}
        >
          复制图片
        </button>
        {!src.startsWith('data:') && (
          <button
            type="button"
            className="img-viewer-btn"
            title="另存为"
            onClick={() => void saveImage(src)}
          >
            另存为
          </button>
        )}
        {localPath && (
          <button
            type="button"
            className="img-viewer-btn"
            title={localPath}
            onClick={() => window.api.revealImage(src)}
          >
            在文件夹中显示
          </button>
        )}
      </div>

      <div className="img-viewer-hint">
        {hasSiblings ? '←/→ 切换图片 · ' : ''}
        滚轮缩放（以光标为中心） · 按住拖动平移 · 双击或 Esc 关闭
      </div>
    </div>,
    document.body
  )
}
