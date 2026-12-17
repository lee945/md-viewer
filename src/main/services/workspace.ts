import fs from 'node:fs/promises'
import path from 'node:path'
import { setAssetRoots } from './assets'
import { WorkspaceRoots } from './workspaceRoots'

const roots = new WorkspaceRoots()

/** 某个窗口的工作区根（没有就 null） */
export function getWorkspaceRoot(owner: number): string | null {
  return roots.get(owner)
}

/** 所有窗口的工作区根（md-asset 协议按并集放行） */
export function listWorkspaceRoots(): string[] {
  return roots.all()
}

/** 工作区根同时是图片资源授权根之一 */
export function applyWorkspace(owner: number, root: string | null): void {
  roots.set(owner, root)
  setAssetRoots(roots.all())
}

/** 窗口关闭时摘掉它的根 */
export function dropWorkspace(owner: number): void {
  roots.remove(owner)
  setAssetRoots(roots.all())
}

export function isInsideWorkspace(owner: number, target: string): boolean {
  return roots.isInside(owner, target)
}

export async function resolveExistingDir(input: string): Promise<string> {
  const resolved = path.resolve(input)
  const stat = await fs.stat(resolved)
  if (!stat.isDirectory()) {
    throw Object.assign(new Error('所选路径不是文件夹'), { code: 'ENOTDIR' })
  }
  // 无读取权限时在此抛出 EACCES，避免打开一个读不了的工区
  await fs.readdir(resolved)
  return resolved
}
