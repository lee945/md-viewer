import { useEffect, useRef } from 'react'
import { useAppStore } from '@renderer/stores/app.store'

const DEBOUNCE_MS = 300

function relativeDir(root: string, file: string): string {
  const norm = (value: string): string => value.replace(/\//g, '\\')
  const base = norm(root).replace(/\\$/, '')
  const full = norm(file)
  if (!full.toLowerCase().startsWith(base.toLowerCase() + '\\')) return ''
  const rel = full.slice(base.length + 1)
  const index = rel.lastIndexOf('\\')
  return index > 0 ? rel.slice(0, index).replace(/\\/g, '/') : ''
}

function MatchText({
  text,
  column,
  length
}: {
  text: string
  column: number
  length: number
}) {
  const before = text.slice(0, column)
  const hit = text.slice(column, column + length)
  const after = text.slice(column + length)
  return (
    <>
      {before}
      <mark>{hit}</mark>
      {after}
    </>
  )
}

export default function SearchPanel() {
  const workspaceRoot = useAppStore((s) => s.workspaceRoot)
  const query = useAppStore((s) => s.searchQuery)
  const results = useAppStore((s) => s.searchResults)
  const searching = useAppStore((s) => s.searching)
  const error = useAppStore((s) => s.searchError)
  const setQuery = useAppStore((s) => s.setSearchQuery)
  const runSearch = useAppStore((s) => s.runSearch)
  const openResult = useAppStore((s) => s.openSearchResult)
  const timerRef = useRef(0)

  useEffect(
    () => () => {
      if (timerRef.current) window.clearTimeout(timerRef.current)
    },
    []
  )

  const searchNow = (): void => {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current)
      timerRef.current = 0
    }
    void runSearch()
  }

  const onChange = (value: string): void => {
    setQuery(value)
    if (timerRef.current) window.clearTimeout(timerRef.current)
    timerRef.current = window.setTimeout(() => {
      timerRef.current = 0
      void runSearch()
    }, DEBOUNCE_MS)
  }

  const hasRoot = Boolean(workspaceRoot)
  const showResults = hasRoot && query.trim().length > 0

  return (
    <div className="search-panel">
      <input
        className="search-input"
        value={query}
        placeholder={hasRoot ? '在工作区搜索…' : '先打开文件夹作为工作区'}
        spellCheck={false}
        disabled={!hasRoot}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') searchNow()
        }}
      />
      {!hasRoot && <p className="search-hint">先打开一个文件夹作为工作区，才能全文搜索。</p>}
      {showResults && (
        <div className="search-results">
          {searching && <p className="search-hint">搜索中…</p>}
          {error && <p className="search-hint error">{error}</p>}
          {!searching && !error && results && (
            <p className="search-hint">
              {results.matchCount === 0
                ? '没有找到匹配'
                : `${results.files.length} 个文件，${results.matchCount} 处匹配${results.truncated ? '（结果过多，已截断）' : ''}`}
            </p>
          )}
          {results?.files.map((item) => (
            <div key={item.path} className="search-file">
              <div className="search-file-name" title={item.path}>
                <span className="search-file-title">{item.name}</span>
                <span className="search-file-dir">{relativeDir(workspaceRoot ?? '', item.path)}</span>
              </div>
              {item.matches.map((match) => (
                <button
                  key={`${match.line}:${match.column}`}
                  type="button"
                  className="search-match"
                  title={`第 ${match.line} 行`}
                  onClick={() => void openResult(item.path, match)}
                >
                  <span className="search-line">{match.line}</span>
                  <span className="search-text">
                    <MatchText
                      text={match.text}
                      column={match.displayColumn}
                      length={match.length}
                    />
                  </span>
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
