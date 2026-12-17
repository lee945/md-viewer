import { describe, expect, it } from 'vitest'
import { WorkspaceRoots } from '../src/main/services/workspaceRoots'

describe('WorkspaceRoots（每个窗口各自的工作区）', () => {
  it('窗口之间互不影响', () => {
    const roots = new WorkspaceRoots()
    roots.set(1, 'C:\\docs')
    roots.set(2, 'D:\\notes')
    expect(roots.get(1)).toBe('C:\\docs')
    expect(roots.get(2)).toBe('D:\\notes')
    expect(roots.isInside(1, 'C:\\docs\\a.md')).toBe(true)
    expect(roots.isInside(1, 'D:\\notes\\a.md')).toBe(false)
    expect(roots.isInside(2, 'D:\\notes\\sub\\a.md')).toBe(true)
  })

  it('没设根的窗口一律不算在内部', () => {
    const roots = new WorkspaceRoots()
    expect(roots.get(9)).toBeNull()
    expect(roots.isInside(9, 'C:\\docs\\a.md')).toBe(false)
  })

  it('根目录本身算在内部，兄弟目录与 .. 越界不算', () => {
    const roots = new WorkspaceRoots()
    roots.set(1, 'C:\\docs')
    expect(roots.isInside(1, 'C:\\docs')).toBe(true)
    expect(roots.isInside(1, 'C:\\docs2\\a.md')).toBe(false)
    expect(roots.isInside(1, 'C:\\docs\\..\\evil.md')).toBe(false)
    expect(roots.isInside(1, 'C:\\docs\\sub\\..\\ok.md')).toBe(true)
  })

  it('remove 或 set(null) 只清掉那个窗口，不影响别人', () => {
    const roots = new WorkspaceRoots()
    roots.set(1, 'C:\\docs')
    roots.set(2, 'D:\\notes')
    roots.remove(1)
    expect(roots.get(1)).toBeNull()
    expect(roots.get(2)).toBe('D:\\notes')
    roots.set(2, null)
    expect(roots.get(2)).toBeNull()
    expect(roots.all()).toEqual([])
  })

  it('all() 给出所有窗口的根（md-asset 按并集放行）', () => {
    const roots = new WorkspaceRoots()
    roots.set(1, 'C:\\docs')
    roots.set(2, 'D:\\notes')
    expect(roots.all().slice().sort()).toEqual(['C:\\docs', 'D:\\notes'])
  })
})
