import { useEffect, useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { imageSrcToPath } from '@shared/image'
import { useImageStore } from '@renderer/stores/image.store'
import { copyImage, openImage, saveImage } from '@renderer/image/actions'

/** 图片右键菜单：查看大图 / 复制 / 另存为 / 定位 */
export default function ImageMenu() {
  const menu = useImageStore((s) => s.menu)
  const closeMenu = useImageStore((s) => s.closeMenu)
  const menuRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!menu) return
    const onMouseDown = (event: MouseEvent): void => {
      if (menuRef.current?.contains(event.target as Node)) return
      closeMenu()
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') closeMenu()
    }
    document.addEventListener('mousedown', onMouseDown, true)
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('mousedown', onMouseDown, true)
      document.removeEventListener('keydown', onKeyDown, true)
    }
  }, [menu, closeMenu])

  // 菜单别超出窗口
  useLayoutEffect(() => {
    const el = menuRef.current
    if (!menu || !el) return
    const rect = el.getBoundingClientRect()
    el.style.left = `${Math.max(8, Math.min(menu.x, window.innerWidth - rect.width - 8))}px`
    el.style.top = `${Math.max(8, Math.min(menu.y, window.innerHeight - rect.height - 8))}px`
  }, [menu])

  if (!menu) return null

  const localPath = imageSrcToPath(menu.src)
  const embedded = menu.src.startsWith('data:')

  return createPortal(
    <div
      className="tree-menu img-menu"
      ref={menuRef}
      role="menu"
      style={{ left: menu.x, top: menu.y }}
      onContextMenu={(event) => event.preventDefault()}
    >
      <button
        type="button"
        onClick={() => {
          closeMenu()
          openImage({ src: menu.src, alt: menu.alt })
        }}
      >
        查看大图
      </button>
      <button
        type="button"
        onClick={() => {
          closeMenu()
          copyImage({ src: menu.src, alt: menu.alt })
        }}
      >
        复制图片
      </button>
      <button
        type="button"
        onClick={() => {
          closeMenu()
          void navigator.clipboard.writeText(localPath ?? menu.src)
        }}
      >
        {localPath ? '复制图片路径' : '复制图片地址'}
      </button>
      {!embedded && (
        <button
          type="button"
          onClick={() => {
            closeMenu()
            void saveImage(menu.src)
          }}
        >
          图片另存为…
        </button>
      )}
      {localPath && (
        <>
          <div className="tree-menu-sep" />
          <button
            type="button"
            onClick={() => {
              closeMenu()
              window.api.revealImage(menu.src)
            }}
          >
            在资源管理器中显示
          </button>
        </>
      )}
    </div>,
    document.body
  )
}
