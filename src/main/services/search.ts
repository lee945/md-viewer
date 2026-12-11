import fs from 'node:fs/promises'
import path from 'node:path'
import type { SearchFileResult, SearchMatch, SearchResult } from '../../shared/types'
import { readMarkdownFile } from './text'

const SEARCHABLE_EXT = new Set(['.md', '.markdown', '.mdown', '.mkd', '.txt'])
const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  '.svn',
  '.hg',
  'dist',
  'out',
  'release',
  'build',
  '.cache',
  '.next'
])
const MAX_FILES = 4000
const MAX_FILE_SIZE = 2 * 1024 * 1024
const MAX_MATCHES = 400
const MAX_MATCHES_PER_FILE = 40
const SNIPPET_LENGTH = 240
const SNIPPET_LEAD = 60

/** 在工作区内递归搜索文本文件；字面量匹配、忽略大小写，带文件数/命中数上限 */
export async function searchWorkspace(root: string, rawQuery: string): Promise<SearchResult> {
  const query = rawQuery.trim()
  const needle = query.toLocaleLowerCase()
  const files: SearchFileResult[] = []
  let matchCount = 0
  let scanned = 0
  let truncated = false

  const walk = async (dir: string): Promise<void> => {
    if (truncated) return
    let entries: import('node:fs').Dirent[]
    try {
      entries = await fs.readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    entries.sort((a, b) => a.name.localeCompare(b.name))
    for (const entry of entries) {
      if (truncated) return
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue
        await walk(full)
        continue
      }
      if (!entry.isFile()) continue
      if (!SEARCHABLE_EXT.has(path.extname(entry.name).toLowerCase())) continue
      if (++scanned > MAX_FILES) {
        truncated = true
        return
      }
      let size = 0
      try {
        size = (await fs.stat(full)).size
      } catch {
        continue
      }
      if (size > MAX_FILE_SIZE) continue
      let content: string
      try {
        content = (await readMarkdownFile(full)).content
      } catch {
        continue
      }
      const matches: SearchMatch[] = []
      const lines = content.split(/\r\n|\n|\r/)
      for (let index = 0; index < lines.length; index++) {
        // 单文件命中上限只截断该文件，不中断整个工作区的遍历
        if (matches.length >= MAX_MATCHES_PER_FILE) break
        if (matchCount >= MAX_MATCHES) {
          truncated = true
          break
        }
        const line = lines[index]
        const haystack = line.toLocaleLowerCase()
        let from = haystack.indexOf(needle)
        while (from >= 0) {
          const start = Math.max(0, Math.min(from - SNIPPET_LEAD, line.length - SNIPPET_LENGTH))
          matches.push({
            line: index + 1,
            column: from,
            length: query.length,
            text: line.slice(start, start + SNIPPET_LENGTH),
            displayColumn: from - start
          })
          matchCount++
          if (matchCount >= MAX_MATCHES) {
            truncated = true
            break
          }
          if (matches.length >= MAX_MATCHES_PER_FILE) break
          from = haystack.indexOf(needle, from + Math.max(1, query.length))
        }
        if (truncated) break
      }
      if (matches.length > 0) files.push({ path: full, name: entry.name, matches })
      if (truncated) return
    }
  }

  await walk(root)
  return { files, matchCount, truncated }
}
