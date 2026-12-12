import type { DraftSummary } from '@shared/types'
import { samePath } from '@renderer/stores/persist'

/** 改动后多久把草稿写到磁盘（毫秒）：太频繁写盘没必要，太慢又容易丢内容 */
export const DRAFT_WRITE_DELAY_MS = 15_000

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
