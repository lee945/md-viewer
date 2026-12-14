import { app, shell } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { themeNameOf } from '../shared/themes'

/** 自定义主题目录：`%APPDATA%\md-viewer\themes`（userData 下） */
export function themesDir(): string {
  return path.join(app.getPath('userData'), 'themes')
}

const EXAMPLE_CSS = `/* MD Viewer 自定义主题示例
 *
 * 1) 复制这个文件、改成别的名字（比如 my-theme.css），它就会出现在「视图 → 主题」里
 * 2) 只覆盖需要的变量即可；没写的沿用当前内置配色
 * 3) 深色模式用 :root[data-theme="dark"] 单独覆盖
 * 4) 也可以写任意 CSS 规则（标题装饰、打印版式等）
 *
 * 常用变量：
 *   --bg            窗口背景        --bg-elevated   面板/卡片背景
 *   --bg-hover      悬停背景        --text          正文前景色
 *   --text-muted    次要文字        --border        分割线
 *   --accent        强调色          --accent-text   强调色上的文字
 *   --code-bg       代码块背景      --danger        错误/危险色
 *   --shadow        阴影            --scrollbar-thumb / --scrollbar-thumb-hover
 */

:root {
  --accent: #e0623d;
  --accent-text: #fffaf7;
  --reading-line-height: 1.9;
}

:root[data-theme='dark'] {
  --bg: #17181b;
  --bg-elevated: #1f2126;
  --accent: #ff8a65;
  --text: #e8e8ea;
}
`

/** 目录不存在就建；空的往里放一份示例主题（用户直接改就能用） */
export function ensureThemesDir(): void {
  try {
    const dir = themesDir()
    fs.mkdirSync(dir, { recursive: true })
    const entries = fs.readdirSync(dir).filter((file) => /\.css$/i.test(file))
    if (entries.length === 0) {
      fs.writeFileSync(path.join(dir, 'example.css'), EXAMPLE_CSS, 'utf8')
    }
  } catch {
    // 目录不可用（权限等）就静默降级：没有自定义主题也能正常用
  }
}

/** 主题名列表（按名字排序，已经去掉 .css） */
export function listCustomThemes(): string[] {
  try {
    return fs
      .readdirSync(themesDir())
      .map((file) => themeNameOf(file))
      .filter((name): name is string => name !== null)
      .sort((a, b) => a.localeCompare(b, 'zh'))
  } catch {
    return []
  }
}

/** 读主题 CSS；名字不合法或读取失败返回 null */
export function readCustomTheme(name: string): string | null {
  const safe = themeNameOf(`${name}.css`)
  if (!safe) return null
  try {
    return fs.readFileSync(path.join(themesDir(), `${safe}.css`), 'utf8')
  } catch {
    return null
  }
}

export function openThemesFolder(): void {
  ensureThemesDir()
  void shell.openPath(themesDir())
}
