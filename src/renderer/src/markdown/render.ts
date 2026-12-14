import { md } from './parser'
import { ensureLanguages, highlightCode } from './highlighter'
import { hasRawHtmlToken, sanitizeHtml } from './sanitize'
import type { ColorScheme } from '@shared/types'
import type { ThemePreset } from '@shared/themes'

let currentPreset: ThemePreset = 'github'
let currentScheme: ColorScheme = 'light'

md.options.highlight = (code: string, lang: string): string =>
  highlightCode(code, lang, currentPreset, currentScheme)

const FENCE_RE = /^ {0,3}(?:```|~~~)\s*([\w#+.-]+)?/gm

function collectFenceLanguages(source: string): string[] {
  const langs: string[] = []
  for (const match of source.matchAll(FENCE_RE)) {
    if (match[1]) langs.push(match[1])
  }
  return langs
}

export async function renderMarkdown(
  source: string,
  options: { docPath: string; preset: ThemePreset; scheme: ColorScheme }
): Promise<string> {
  currentPreset = options.preset
  currentScheme = options.scheme
  await ensureLanguages(collectFenceLanguages(source))
  const env = { docPath: options.docPath }
  // 自己 parse 一次，顺便看有没有原始 HTML：没有就不必跑 DOMPurify（大文档省一大截）
  const tokens = md.parse(source, env)
  const raw = hasRawHtmlToken(tokens)
  const html = md.renderer.render(tokens, md.options, env)
  return raw ? sanitizeHtml(html) : html
}
