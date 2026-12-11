import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createEntry, renameEntry, validateEntryName } from '../src/main/services/fileops'

let root = ''

beforeAll(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'mdv-ops-'))
})

afterAll(async () => {
  if (root) await rm(root, { recursive: true, force: true })
})

describe('validateEntryName', () => {
  it('允许普通名称（含空格）', () => {
    expect(validateEntryName('笔记 2026.md')).toBeNull()
  })

  it('拒绝空名称与非法字符', () => {
    expect(validateEntryName('  ')).not.toBeNull()
    expect(validateEntryName('a/b.md')).not.toBeNull()
    expect(validateEntryName('a:b.md')).not.toBeNull()
    expect(validateEntryName('a|b.md')).not.toBeNull()
  })

  it('拒绝以点结尾的名称', () => {
    expect(validateEntryName('bad.')).not.toBeNull()
  })
})

describe('createEntry', () => {
  it('创建文件时自动补 .md', async () => {
    const target = await createEntry(root, root, '新建文件', false)
    expect(path.basename(target)).toBe('新建文件.md')
  })

  it('保留已有的扩展名', async () => {
    const target = await createEntry(root, root, 'notes.txt', false)
    expect(path.basename(target)).toBe('notes.txt')
  })

  it('创建文件夹', async () => {
    const target = await createEntry(root, root, '资料', true)
    const entries = await readdir(root)
    expect(entries).toContain('资料')
    expect(target.endsWith('资料')).toBe(true)
  })

  it('重名时报 EEXIST', async () => {
    await expect(createEntry(root, root, '新建文件.md', false)).rejects.toMatchObject({
      code: 'EEXIST'
    })
  })

  it('拒绝工作区外的目录', async () => {
    await expect(createEntry(root, path.dirname(root), 'x', false)).rejects.toMatchObject({
      code: 'EACCES'
    })
  })
})

describe('renameEntry', () => {
  it('改名并返回新路径', async () => {
    await writeFile(path.join(root, 'old.md'), '# old\n')
    const next = await renameEntry(root, path.join(root, 'old.md'), 'new.md')
    expect(path.basename(next)).toBe('new.md')
    const entries = await readdir(root)
    expect(entries).toContain('new.md')
    expect(entries).not.toContain('old.md')
  })

  it('改成已存在的名称报 EEXIST', async () => {
    await mkdir(path.join(root, 'existing'), { recursive: true })
    await writeFile(path.join(root, 'existing.md'), '')
    await expect(renameEntry(root, path.join(root, 'existing.md'), 'new.md')).rejects.toMatchObject(
      { code: 'EEXIST' }
    )
  })
})
