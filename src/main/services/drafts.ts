import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'

/** 草稿文件里保存的内容 */
export interface StoredDraft {
  originalPath: string
  savedAt: number
  content: string
}

/** 列表项：不含正文，避免一次读回所有草稿 */
export interface DraftSummary {
  key: string
  originalPath: string
  savedAt: number
  size: number
}

export const DRAFT_MAX_BYTES = 20 * 1024 * 1024
const KEY_RE = /^[a-f0-9]{64}$/

/** 路径 → 草稿文件名（大小写不敏感，和 Windows 路径语义一致） */
export function draftKey(filePath: string): string {
  const normalized = path.resolve(filePath).replace(/\//g, '\\').toLowerCase()
  return crypto.createHash('sha256').update(normalized, 'utf8').digest('hex')
}

export function isDraftKey(value: unknown): value is string {
  return typeof value === 'string' && KEY_RE.test(value)
}

function draftFile(dir: string, key: string): string {
  return path.join(dir, `${key}.json`)
}

/** 原子写入草稿（先写临时文件再 rename），避免半截 JSON */
export async function writeDraft(
  dir: string,
  originalPath: string,
  content: string
): Promise<void> {
  if (content.length * 2 > DRAFT_MAX_BYTES * 2) throw new Error('草稿过大，已跳过')
  const key = draftKey(originalPath)
  const payload: StoredDraft = { originalPath, savedAt: Date.now(), content }
  await fs.mkdir(dir, { recursive: true })
  const target = draftFile(dir, key)
  const temp = `${target}.${process.pid}.tmp`
  await fs.writeFile(temp, JSON.stringify(payload), 'utf8')
  await fs.rename(temp, target)
}

/** 读取所有草稿摘要（坏文件跳过） */
export async function listDrafts(dir: string): Promise<DraftSummary[]> {
  let entries: string[]
  try {
    entries = await fs.readdir(dir)
  } catch {
    return []
  }
  const out: DraftSummary[] = []
  for (const name of entries) {
    if (!name.endsWith('.json')) continue
    const key = name.slice(0, -'.json'.length)
    if (!isDraftKey(key)) continue
    try {
      const raw = await fs.readFile(path.join(dir, name), 'utf8')
      const data = JSON.parse(raw) as Partial<StoredDraft>
      if (typeof data.originalPath !== 'string' || typeof data.content !== 'string') continue
      out.push({
        key,
        originalPath: data.originalPath,
        savedAt: typeof data.savedAt === 'number' ? data.savedAt : 0,
        size: data.content.length
      })
    } catch {
      // 坏文件忽略，下次写入会覆盖
    }
  }
  return out.sort((a, b) => b.savedAt - a.savedAt)
}

/** 按 key 读回草稿正文 */
export async function readDraft(dir: string, key: string): Promise<StoredDraft | null> {
  if (!isDraftKey(key)) return null
  try {
    const raw = await fs.readFile(draftFile(dir, key), 'utf8')
    const data = JSON.parse(raw) as Partial<StoredDraft>
    if (
      typeof data.originalPath !== 'string' ||
      typeof data.content !== 'string' ||
      typeof data.savedAt !== 'number'
    ) {
      return null
    }
    return { originalPath: data.originalPath, savedAt: data.savedAt, content: data.content }
  } catch {
    return null
  }
}

/** 删除某个文件的草稿（保存成功后调用） */
export async function clearDraft(dir: string, originalPath: string): Promise<void> {
  await fs.rm(draftFile(dir, draftKey(originalPath)), { force: true })
}

/** 清空所有草稿 */
export async function clearAllDrafts(dir: string): Promise<void> {
  let entries: string[]
  try {
    entries = await fs.readdir(dir)
  } catch {
    return
  }
  await Promise.all(
    entries
      .filter((name) => name.endsWith('.json'))
      .map((name) => fs.rm(path.join(dir, name), { force: true }))
  )
}
