import markdownCss from '@renderer/styles/markdown.css?raw'
import katexCss from 'katex/dist/katex.min.css?raw'
import type { ColorScheme } from '@shared/types'
import { paletteToVars, THEMES, type ThemePreset } from '@shared/themes'
import { renderMermaidSvg, mermaidErrorMessage } from '@renderer/markdown/mermaid'

const IMG_RE = /src="(md-asset:\/\/local\/\?p=[^"]+)"/g

// KaTeX 的字体通过 Vite 打成静态资源，导出时转 base64 内联，保证单文件可用
const katexFonts = import.meta.glob('../../../../node_modules/katex/dist/fonts/*.woff2', {
  query: '?url',
  import: 'default',
  eager: true
}) as Record<string, string>

let katexCssPromise: Promise<string> | null = null

function toBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer)
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(binary)
}

/** KaTeX 样式 + 内联字体，导出 HTML 离线也能正确排版公式 */
export function inlineKatexCss(): Promise<string> {
  if (!katexCssPromise) {
    katexCssPromise = (async () => {
      let css = katexCss
      for (const [path, url] of Object.entries(katexFonts)) {
        const name = path.split('/').pop()
        if (!name) continue
        if (!css.includes(`url(fonts/${name})`)) continue
        try {
          const response = await fetch(url)
          if (!response.ok) continue
          const data = toBase64(await response.arrayBuffer())
          css = css.split(`url(fonts/${name})`).join(`url(data:font/woff2;base64,${data})`)
        } catch {
          // 单个字体失败时保留原引用
        }
      }
      return css
    })()
  }
  return katexCssPromise
}

const MERMAID_RE = /<div class="mermaid-block" data-mermaid="([^"]*)"[^>]*><\/div>/g

/** 导出时把 Mermaid 占位替换为渲染好的 SVG */
export async function renderMermaidForExport(html: string, scheme: ColorScheme): Promise<string> {
  let output = html
  for (const match of html.matchAll(MERMAID_RE)) {
    const source = decodeURIComponent(match[1])
    try {
      const svg = await renderMermaidSvg(source, scheme)
      output = output.replace(match[0], `<div class="mermaid-block">${svg}</div>`)
    } catch (error) {
      const text = mermaidErrorMessage(error)
      output = output.replace(
        match[0],
        `<pre class="mermaid-error">Mermaid 渲染失败：${escapeHtml(text)}</pre>`
      )
    }
  }
  return output
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/** 把 HTML 中的 md-asset 本地图片内联为 data URL，导出文件单文件可用 */
export async function inlineExportImages(html: string): Promise<string> {
  const urls = new Set<string>()
  for (const match of html.matchAll(IMG_RE)) urls.add(match[1])
  if (urls.size === 0) return html
  const embedded = new Map<string, string>()
  for (const url of urls) {
    try {
      const param = new URL(url).searchParams.get('p')
      if (!param) continue
      const result = await window.api.readAssetDataUrl(param)
      if (result.ok) embedded.set(url, result.data)
    } catch {
      // 缺失的图片保留原引用，不阻断导出
    }
  }
  if (embedded.size === 0) return html
  return html.replace(IMG_RE, (full, url: string) => {
    const data = embedded.get(url)
    return data ? `src="${data}"` : full
  })
}

/** 拼出自包含的 HTML：主题变量 + 阅读样式 + 渲染结果 */
export function buildStandaloneHtml(options: {
  bodyHtml: string
  title: string
  preset: ThemePreset
  scheme: ColorScheme
  /** PDF 导出用：强制白色纸张背景，不受当前深浅色主题影响 */
  whitePage?: boolean
  /** 额外样式（如内联字体的 KaTeX 样式） */
  extraCss?: string
  /** 代码块显示行号（与预览一致） */
  codeLineNumbers?: boolean
  /** 自定义主题 CSS（放在内置变量之后，与预览里一样能覆盖配色） */
  customCss?: string
}): string {
  const vars = paletteToVars(THEMES[options.preset].scheme[options.scheme])
  const rootVars = Object.entries(vars)
    .map(([key, value]) => `${key}: ${value};`)
    .join(' ')
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(options.title)}</title>
<style>
:root {
  color-scheme: ${options.scheme};
  ${rootVars}
  --reading-font-size: 15px;
  --reading-line-height: 1.75;
  --reading-font-family: 'Segoe UI', 'Microsoft YaHei', 'PingFang SC', 'Noto Sans SC', system-ui, sans-serif;
  --content-max-width: 860px;
}
html, body { margin: 0; padding: 0; background: var(--bg); color: var(--text); }
body { font-family: 'Segoe UI', 'Microsoft YaHei', 'PingFang SC', 'Noto Sans SC', system-ui, sans-serif; }
.markdown-body { padding: 40px 32px; }
${markdownCss}
${options.extraCss ?? ''}
${options.customCss ?? ''}
${
  options.whitePage
    ? `:root { --bg: #ffffff; }
html, body, .markdown-body { background: #ffffff; }`
    : ''
}
@media print {
  html, body { background: #ffffff; }
  .markdown-body { max-width: none; padding: 0; }
  .copy-btn, .code-lang-tag { display: none; }
}
</style>
</head>
<body>
<article class="markdown-body${options.codeLineNumbers ? ' code-lines' : ''}">${options.bodyHtml}</article>
</body>
</html>`
}
