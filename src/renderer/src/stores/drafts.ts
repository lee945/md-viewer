import type { DraftSummary } from '@shared/types'
import { normalizeNewlines } from '@shared/text'
import { samePath } from '@renderer/stores/persist'

/** 改动后多久把草稿写到磁盘（毫秒）：太频繁写盘没必要，太慢又容易丢内容 */
export const DRAFT_WRITE_DELAY_MS = 15_000

/** 去掉空行和行尾空白后的文本，用来做「只差空行」的比较 */
function dropBlankLines(text: string): string {
  return text
    .split('\n')
    .map((line) => line.replace(/\s+$/, ''))
    .filter((line) => line !== '')
    .join('\n')
}

/**
 * 草稿和当前文档是不是同一份内容。
 * 换行风格（CRLF / LF）不算改动；旧版本「打开就变已修改」时还会把代码块围栏前的空行吃掉，
 * 这种只差空行的草稿也视为相同（不然一打开就弹「检测到未保存的草稿」）。
 */
export function sameDraftContent(draft: string, current: string): boolean {
  const a = normalizeNewlines(draft)
  const b = normalizeNewlines(current)
  if (a.replace(/\s+$/, '') === b.replace(/\s+$/, '')) return true
  return dropBlankLines(a) === dropBlankLines(b)
}

/**
 * 判断某个草稿是否值得提示恢复：
 * - 必须对应当前打开的文件
 * - 草稿内容要和磁盘（或编辑器当前内容）不同，否则没有意义
 */
export function shouldOfferRecovery(
  draft: Pick<DraftSummary, 'originalPath'> | null,
  currentPath: string | null
): boolean {
  if (!draft || !currentPath) return false
  return samePath(draft.originalPath, currentPath)
}

/** 草稿保存时间的人类可读描述 */
export function formatDraftTime(savedAt: number, now = Date.now()): string {
  const diff = Math.max(0, now - savedAt)
  const minute = 60_000
  if (diff < minute) return '刚刚'
  if (diff < 60 * minute) return `${Math.floor(diff / minute)} 分钟前`
  if (diff < 24 * 60 * minute) return `${Math.floor(diff / (60 * minute))} 小时前`
  return new Date(savedAt).toLocaleString()
}
