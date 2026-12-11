import fs from 'node:fs/promises'
import path from 'node:path'

const FORBIDDEN_NAME = /[\\/:*?"<>|]/

/** 返回错误说明；合法返回 null */
export function validateEntryName(raw: string): string | null {
  const name = raw.trim()
  if (!name) return '名称不能为空'
  if (name === '.' || name === '..') return '无效的名称'
  if (name.length > 120) return '名称过长'
  if (FORBIDDEN_NAME.test(name)) return '名称不能包含 \\ / : * ? " < > |'
  for (const ch of name) {
    if (ch.charCodeAt(0) < 32) return '名称包含无效字符'
  }
  if (name.endsWith('.')) return '名称不能以点结尾'
  if (name.endsWith(' ')) return '名称不能以空格结尾'
  return null
}

function fail(message: string, code: string): Error {
  return Object.assign(new Error(message), { code })
}

/** 目标必须位于工作区内（允许等于根） */
function resolveInside(root: string, target: string): string {
  const resolvedRoot = path.resolve(root)
  const resolved = path.resolve(target)
  const rel = path.relative(resolvedRoot, resolved)
  if (rel !== '' && (rel.startsWith('..') || path.isAbsolute(rel))) {
    throw fail('路径超出工作区范围', 'EACCES')
  }
  return resolved
}

async function assertMissing(target: string): Promise<void> {
  try {
    await fs.access(target)
  } catch {
    return
  }
  throw fail('同名文件或文件夹已存在', 'EEXIST')
}

/** 在 dir 下新建文件（无扩展名补 .md）或文件夹，返回新路径 */
export async function createEntry(
  root: string,
  dir: string,
  rawName: string,
  isDir: boolean
): Promise<string> {
  const invalid = validateEntryName(rawName)
  if (invalid) throw fail(invalid, 'EINVAL')
  const base = resolveInside(root, dir)
  let name = rawName.trim()
  if (!isDir && !/\.[a-z0-9]+$/i.test(name)) name += '.md'
  const target = path.join(base, name)
  resolveInside(root, target)
  await assertMissing(target)
  if (isDir) await fs.mkdir(target)
  else await fs.writeFile(target, '', { flag: 'wx' })
  return target
}

/** 只改名字，不移动位置，返回新路径 */
export async function renameEntry(
  root: string,
  target: string,
  rawName: string
): Promise<string> {
  const invalid = validateEntryName(rawName)
  if (invalid) throw fail(invalid, 'EINVAL')
  const from = resolveInside(root, target)
  const to = path.join(path.dirname(from), rawName.trim())
  if (to === from) return from
  await assertMissing(to)
  await fs.rename(from, to)
  return to
}
