import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import {
  clearAllDrafts,
  clearDraft,
  draftKey,
  isDraftKey,
  listDrafts,
  readDraft,
  writeDraft
} from '../src/main/services/drafts'

const dir = path.join(os.tmpdir(), `mdv-drafts-test-${process.pid}-${Date.now()}`)

afterAll(async () => {
  await fs.rm(dir, { recursive: true, force: true })
})

describe('draftKey', () => {
  it('大小写与斜杠差异映射到同一个 key', () => {
    expect(draftKey('C:\\Docs\\a.md')).toBe(draftKey('c:/docs/A.MD'))
  })

  it('不同文件得到不同 key', () => {
    expect(draftKey('C:\\a.md')).not.toBe(draftKey('C:\\b.md'))
  })

  it('key 形如 sha256', () => {
    expect(isDraftKey(draftKey('C:\\a.md'))).toBe(true)
    expect(isDraftKey('../../etc/passwd')).toBe(false)
  })
})

describe('草稿读写', () => {
  it('写入后能列出并读回正文', async () => {
    await writeDraft(dir, 'C:\\Docs\\note.md', '第一版正文')
    const list = await listDrafts(dir)
    const entry = list.find((item) => item.originalPath === 'C:\\Docs\\note.md')
    expect(entry).toBeTruthy()
    expect(entry?.size).toBe(5)

    const draft = await readDraft(dir, entry!.key)
    expect(draft?.content).toBe('第一版正文')
    expect(draft?.savedAt).toBeGreaterThan(0)
  })

  it('同一文件重复写入只保留一份（覆盖）', async () => {
    await writeDraft(dir, 'C:\\Docs\\repeat.md', '旧内容')
    await writeDraft(dir, 'C:\\Docs\\repeat.md', '新内容')
    const list = (await listDrafts(dir)).filter((item) => item.originalPath === 'C:\\Docs\\repeat.md')
    expect(list).toHaveLength(1)
    const draft = await readDraft(dir, list[0].key)
    expect(draft?.content).toBe('新内容')
  })

  it('clearDraft 只删对应文件', async () => {
    await writeDraft(dir, 'C:\\Docs\\keep.md', '保留')
    await writeDraft(dir, 'C:\\Docs\\drop.md', '删除')
    await clearDraft(dir, 'C:\\Docs\\drop.md')
    const paths = (await listDrafts(dir)).map((item) => item.originalPath)
    expect(paths).toContain('C:\\Docs\\keep.md')
    expect(paths).not.toContain('C:\\Docs\\drop.md')
  })

  it('坏 key 读不到内容', async () => {
    expect(await readDraft(dir, '../secret')).toBeNull()
    expect(await readDraft(dir, 'not-a-key')).toBeNull()
  })

  it('clearAllDrafts 清空目录', async () => {
    await clearAllDrafts(dir)
    expect(await listDrafts(dir)).toEqual([])
  })
})
