import path from 'node:path'

/**
 * 每个窗口各自的工作区根目录（按 webContents.id 存）。
 *
 * 纯路径逻辑，不依赖 electron，方便单测。
 */
export class WorkspaceRoots {
  private readonly roots = new Map<number, string>()

  get(owner: number): string | null {
    return this.roots.get(owner) ?? null
  }

  set(owner: number, root: string | null): void {
    if (root) this.roots.set(owner, path.resolve(root))
    else this.roots.delete(owner)
  }

  remove(owner: number): void {
    this.roots.delete(owner)
  }

  all(): string[] {
    return Array.from(this.roots.values())
  }

  isInside(owner: number, target: string): boolean {
    const root = this.get(owner)
    if (!root) return false
    const rel = path.relative(root, path.resolve(target))
    return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
  }
}
