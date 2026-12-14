/**
 * 图片地址解析：把页面上 <img> 的 src 还原成本地文件路径。
 *
 * 渲染进程里本地图片是 `md-asset://local/?p=<绝对路径>`（见 markdown/paths.ts），
 * 主进程要复制/定位图片时需要真实路径；远程地址与 data URL 返回 null。
 */
export function imageSrcToPath(src: string): string | null {
  if (!src) return null

  if (src.startsWith('md-asset:')) {
    try {
      const value = new URL(src).searchParams.get('p')
      return value ? value : null
    } catch {
      return null
    }
  }

  if (/^file:/i.test(src)) {
    try {
      let pathname = decodeURIComponent(new URL(src).pathname)
      // file:///C:/a.png → /C:/a.png，去掉盘符前的斜杠
      if (/^\/[a-zA-Z]:/.test(pathname)) pathname = pathname.slice(1)
      // UNC：file://server/share/a.png → \\server\share\a.png
      const host = new URL(src).host
      const combined = host ? `//${host}${pathname}` : pathname
      return combined.replace(/\//g, '\\')
    } catch {
      return null
    }
  }

  if (/^[a-zA-Z]:[\\/]/.test(src) || src.startsWith('\\\\')) return src
  return null
}

/** 图片地址是否可以在资源管理器里定位 */
export function isLocalImageSrc(src: string): boolean {
  return imageSrcToPath(src) !== null
}

/** 从地址里取一个像文件名的展示名（远程地址取最后一段，data URL 给个占位） */
export function imageDisplayName(src: string): string {
  const local = imageSrcToPath(src)
  if (local) {
    const parts = local.split(/[\\/]/).filter(Boolean)
    return parts[parts.length - 1] ?? 'image'
  }
  if (/^data:/i.test(src)) return 'image'
  try {
    const pathname = new URL(src).pathname
    const parts = pathname.split('/').filter(Boolean)
    return decodeURIComponent(parts[parts.length - 1] ?? '') || src
  } catch {
    return src
  }
}
