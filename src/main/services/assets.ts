import { protocol } from 'electron'
import fs from 'node:fs/promises'
import path from 'node:path'

let allowedRoots: string[] = []

/** 所有打开窗口的工作区根；md-asset 协议按并集放行（每个窗口有自己的工作区） */
export function setAssetRoots(roots: string[]): void {
  allowedRoots = roots.map((root) => path.resolve(root))
}

const MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon'
}

function isInside(root: string, target: string): boolean {
  const rel = path.relative(root, target)
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel)
}

export function registerAssetProtocol(): void {
  protocol.handle('md-asset', async (request) => {
    try {
      const url = new URL(request.url)
      const rawPath = url.searchParams.get('p')
      if (!rawPath || allowedRoots.length === 0) {
        return new Response('not found', { status: 404 })
      }

      const target = path.resolve(rawPath)
      if (!allowedRoots.some((root) => isInside(root, target))) {
        return new Response('forbidden', { status: 403 })
      }

      // 符号链接可能指向工作区外，按真实路径再校验一次
      const realTarget = await fs.realpath(target)
      const realRoots = await Promise.all(
        allowedRoots.map((root) => fs.realpath(root).catch(() => null))
      )
      if (!realRoots.some((root) => root !== null && isInside(root, realTarget))) {
        return new Response('forbidden', { status: 403 })
      }

      const data = await fs.readFile(realTarget)
      const mime = MIME[path.extname(realTarget).toLowerCase()] ?? 'application/octet-stream'
      return new Response(new Uint8Array(data), {
        headers: { 'content-type': mime, 'cache-control': 'no-cache' }
      })
    } catch {
      return new Response('not found', { status: 404 })
    }
  })
}
