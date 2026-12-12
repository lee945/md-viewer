import type { ColorScheme } from '@shared/types'

let mermaidPromise: Promise<typeof import('mermaid').default> | null = null
let initializedScheme: ColorScheme | null = null
let counter = 0

async function getMermaid(scheme: ColorScheme): Promise<typeof import('mermaid').default> {
  if (!mermaidPromise) mermaidPromise = import('mermaid').then((mod) => mod.default)
  const mermaid = await mermaidPromise
  if (initializedScheme !== scheme) {
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      theme: scheme === 'dark' ? 'dark' : 'default',
      fontFamily: "'Segoe UI', 'Microsoft YaHei', 'PingFang SC', sans-serif"
    })
    initializedScheme = scheme
  }
  return mermaid
}

/** 压缩 Mermaid 的解析报错：只保留首行，避免整断长篇语法提示淹没正文 */
export function mermaidErrorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error)
  const firstLine = raw.split(/\r?\n/).find((line) => line.trim().length > 0) ?? raw
  const trimmed = firstLine.trim().slice(0, 120)
  return trimmed || '语法错误'
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/** 渲染 Mermaid 源码为 SVG 字符串（失败抛错由调用方展示） */
export async function renderMermaidSvg(source: string, scheme: ColorScheme): Promise<string> {
  const mermaid = await getMermaid(scheme)
  const id = `mdv-mermaid-${Date.now()}-${counter++}`
  const result = await mermaid.render(id, source)
  return result.svg
}

/** 把容器内 .mermaid-block 占位替换成 SVG；主题变化时强制重绘 */
export async function renderMermaidBlocks(root: HTMLElement, scheme: ColorScheme): Promise<boolean> {
  const blocks = Array.from(root.querySelectorAll<HTMLElement>('.mermaid-block'))
  if (blocks.length === 0) return false
  if (root.dataset['mermaidScheme'] !== scheme) {
    root.dataset['mermaidScheme'] = scheme
    for (const block of blocks) {
      delete block.dataset['rendered']
      block.textContent = '图表渲染中…'
    }
  }
  let changed = false
  for (const block of blocks) {
    if (block.dataset['rendered']) continue
    const source = decodeURIComponent(block.dataset['mermaid'] ?? '')
    if (!source.trim()) continue
    try {
      block.innerHTML = await renderMermaidSvg(source, scheme)
      block.classList.remove('mermaid-block-error')
      block.dataset['rendered'] = '1'
    } catch (error) {
      // 分屏预览里没法点回源码态，报错时把源码一起显示出来，方便直接照着改
      block.classList.add('mermaid-block-error')
      block.innerHTML = `<div class="mermaid-error">Mermaid 渲染失败：${escapeHtml(mermaidErrorMessage(error))}</div><pre class="mermaid-error-src"><code>${escapeHtml(source)}</code></pre>`
      block.dataset['rendered'] = 'error'
    }
    changed = true
  }
  return changed
}
