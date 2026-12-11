import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { searchWorkspace } from '../src/main/services/search'

let dir = ''

beforeAll(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'mdv-search-'))
  await writeFile(path.join(dir, 'a.md'), '# Hello\nhello world\nHELLO\n')
  await writeFile(path.join(dir, 'b.txt'), 'nothing here\n')
  await writeFile(path.join(dir, 'skip.bin'), 'hello binary\n')
  await mkdir(path.join(dir, 'sub'))
  await writeFile(path.join(dir, 'sub', 'c.md'), 'hello nested\n')
  await mkdir(path.join(dir, 'node_modules'))
  await writeFile(path.join(dir, 'node_modules', 'd.md'), 'hello ignored\n')
  // 单文件命中数超过上限时，不应中断其他文件的遍历
  await writeFile(path.join(dir, 'many.md'), Array.from({ length: 50 }, () => 'hit').join('\n'))
  await writeFile(path.join(dir, 'other.md'), 'hit once\n')
})

afterAll(async () => {
  if (dir) await rm(dir, { recursive: true, force: true })
})

describe('searchWorkspace', () => {
  it('按行命中、忽略大小写，返回行号与列号', async () => {
    const result = await searchWorkspace(dir, 'hello')
    expect(result.files.map((item) => item.name).sort()).toEqual(['a.md', 'c.md'])
    const a = result.files.find((item) => item.name === 'a.md')
    expect(a?.matches.map((match) => match.line)).toEqual([1, 2, 3])
    expect(a?.matches[0]).toMatchObject({ column: 2, length: 5 })
    expect(result.matchCount).toBe(4)
    expect(result.truncated).toBe(false)
  })

  it('只搜索白名单扩展名', async () => {
    const result = await searchWorkspace(dir, 'hello')
    expect(result.files.some((item) => item.name === 'skip.bin')).toBe(false)
  })

  it('跳过大目录', async () => {
    const result = await searchWorkspace(dir, 'ignored')
    expect(result.files).toHaveLength(0)
  })

  it('单文件命中上限不中断其他文件', async () => {
    const result = await searchWorkspace(dir, 'hit')
    expect(result.files.map((item) => item.name).sort()).toEqual(['many.md', 'other.md'])
    expect(result.files.find((item) => item.name === 'many.md')?.matches).toHaveLength(40)
    expect(result.files.find((item) => item.name === 'other.md')?.matches).toHaveLength(1)
    expect(result.truncated).toBe(false)
  })

  it('无结果时返回空列表', async () => {
    const result = await searchWorkspace(dir, 'zzz-not-found')
    expect(result.matchCount).toBe(0)
    expect(result.files).toEqual([])
  })
})
