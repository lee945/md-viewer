/**
 * 渲染进程内部（CodeMirror 文档）统一用 LF；磁盘上的文件可能是 CRLF。
 * 比较"有没有改过"、判断草稿/外部修改之前，都先归一化，免得只是换行符不同就被当成有改动。
 */
export function normalizeNewlines(text: string): string {
  return text.replace(/\r\n?/g, '\n')
}

/** 当前文档是否和已保存的内容不同（仅换行符差异不算） */
export function isContentDirty(doc: string, saved: string | null): boolean {
  if (saved === null) return true
  return normalizeNewlines(doc) !== normalizeNewlines(saved)
}
