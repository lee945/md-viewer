import { BrowserWindow, ClipboardItem, clipboard, dialog, nativeImage, net, shell } from 'electron'
import fs from 'node:fs/promises'
import path from 'node:path'
import { imageDisplayName, imageSrcToPath } from '../../shared/image'

const MAX_REMOTE_BYTES = 40 * 1024 * 1024

interface ImageSource {
  /** 本地文件路径（远程图片与 data URL 为 null） */
  filePath: string | null
  bytes(): Promise<Buffer>
}

function sourceOf(src: string): ImageSource {
  const filePath = imageSrcToPath(src)
  if (filePath) {
    return { filePath, bytes: () => fs.readFile(filePath) }
  }
  if (/^data:image\//i.test(src)) {
    return {
      filePath: null,
      bytes: async () => {
        const base64 = src.slice(src.indexOf(',') + 1)
        return Buffer.from(base64, 'base64')
      }
    }
  }
  if (/^https?:/i.test(src)) {
    return {
      filePath: null,
      bytes: async () => {
        const response = await net.fetch(src)
        if (!response.ok) throw new Error(`下载图片失败（HTTP ${response.status}）`)
        const data = Buffer.from(await response.arrayBuffer())
        if (data.byteLength === 0) throw new Error('图片内容为空')
        if (data.byteLength > MAX_REMOTE_BYTES) throw new Error('远程图片过大')
        return data
      }
    }
  }
  throw new Error('不支持的图片地址')
}

/** 交给系统解码；本地文件优先走路径（BMP/ICO 等格式只能这样解开） */
async function loadNativeImage(src: string): Promise<Electron.NativeImage> {
  const source = sourceOf(src)
  if (source.filePath) {
    const fromPath = nativeImage.createFromPath(source.filePath)
    if (!fromPath.isEmpty()) return fromPath
  }
  const fromBuffer = nativeImage.createFromBuffer(await source.bytes())
  if (!fromBuffer.isEmpty()) return fromBuffer
  throw new Error('这张图片无法解码（SVG 等矢量格式暂不支持复制）')
}

/**
 * 复制图片位图到剪贴板：粘到微信/Word/PPT 里是图片，而不是 Markdown 文本。
 * Electron 40+ 的 clipboard 走 W3C 那套接口，位图统一按 PNG 的 Blob 写进去。
 */
export async function copyImageToClipboard(src: string): Promise<{ width: number; height: number }> {
  const image = await loadNativeImage(src)
  const png = image.toPNG()
  if (png.byteLength === 0) throw new Error('这张图片无法编码为位图')
  await clipboard.write([
    new ClipboardItem({
      'image/png': new Blob([new Uint8Array(png)], { type: 'image/png' })
    })
  ])
  const size = image.getSize()
  return { width: size.width, height: size.height }
}

/** 图片另存为（保持原始编码，不重新压缩）；用户取消返回 null */
export async function saveImageAs(
  src: string,
  win: BrowserWindow | null
): Promise<{ path: string } | null> {
  const source = sourceOf(src)
  const name = imageDisplayName(src)
  const options: Electron.SaveDialogOptions = {
    title: '图片另存为',
    defaultPath: source.filePath ?? name,
    filters: [
      { name: '图片', extensions: [path.extname(name).replace('.', '') || 'png'] },
      { name: '所有文件', extensions: ['*'] }
    ]
  }
  const result = win
    ? await dialog.showSaveDialog(win, options)
    : await dialog.showSaveDialog(options)
  if (result.canceled || !result.filePath) return null
  await fs.writeFile(result.filePath, await source.bytes())
  return { path: result.filePath }
}

/** 在资源管理器中定位图片文件（远程/内嵌图片忽略） */
export function revealImage(src: string): void {
  const filePath = imageSrcToPath(src)
  if (filePath) shell.showItemInFolder(filePath)
}
