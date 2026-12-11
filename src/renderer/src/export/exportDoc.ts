import markdownCss from '@renderer/styles/markdown.css?raw'
import type { ColorScheme } from '@shared/types'
import { paletteToVars, THEMES, type ThemePreset } from '@shared/themes'

const IMG_RE = /src="(md-asset:\/\/local\/\?p=[^"]+)"/g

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
<article class="markdown-body">${options.bodyHtml}</article>
</body>
</html>`
}
