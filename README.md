# MD Viewer

简体中文 · [English](#english)

轻量、本地优先的 Markdown 阅读与编辑工具，自建 Typora 替代方案。

基于 Electron + React + TypeScript 构建，专注本地文档的舒适读写体验：正确的编码处理、Typora 式的就地渲染编辑、柔和的三套配色主题。

## 下载

前往 [Releases](https://github.com/lee945/md-viewer/releases) 下载 Windows 版本：

- `MD-Viewer-x.x.x-portable.exe`——免安装，双击即用
- `MD-Viewer-x.x.x-setup.exe`——NSIS 安装包，可创建桌面与开始菜单快捷方式

> 未配置代码签名，首次运行时 Windows SmartScreen 可能提示"未知发布者"，选择"仍要运行"即可。

## 功能

### 编辑（Typora 式三模式）

- **即时渲染（默认，Ctrl+1）**：当前行显示 Markdown 源码标记，其余行隐藏标记直接呈现排版；任务列表勾选框可点击
- **所见即所得（Ctrl+2）**：标记恒隐藏，纯渲染态编辑
- **分屏预览（Ctrl+3）**：左侧源码 + 右侧实时预览，分隔条可拖拽调比例，双向滚动同步
- 基于 CodeMirror 6：撤销/重做、查找替换、自动补全、软换行
- 切换标签页时保留各自的撤销历史与光标位置（内容被外部改动或丢弃修改时自动作废）
- 编辑器侧语法树大纲，随光标/滚动高亮当前标题，点击跳转

### 就地编辑块

- **代码块**：光标进入即以原样式就地编辑，围栏行暗色呈现，不弹出源码框；点左上角语言标签可切换语言（38 种常用语言或直接输入）
- **行号**：视图 → 阅读设置 → 代码块行号，预览、即时渲染与导出统一生效
- **目录**：正文中写 `[toc]` 即生成按标题层级嵌套的目录，点击条目跳到对应标题（预览、即时渲染、导出都支持）
- **表格**：渲染态直接编辑单元格，Tab / Shift+Tab 在单元格间移动；在空行输入 `|a|b|` 回车即生成表格；光标进入表格时表头上方浮出工具条，可增删行列、改当前列（或多选列）对齐，`Ctrl+Enter` 插行、`Ctrl+Shift+Backspace` 删行；把鼠标移到行列边界会出现细条，点一下就地插入行/列；跨单元格拖选后复制得到 Markdown 表格源码
- **图片**：拖拽或粘贴图片自动存入文档同名文件夹 / `assets`（可在设置中选择），在原位插入引用；双击图片打开全屏查看器（滚轮以光标为中心缩放、拖动平移、1:1 / 适应、`←/→` 切换同文档图片并显示 `3 / 6`），单击选中后 `Ctrl+C` 复制的是原图位图而不是 `![](x.png)`，右键可查看大图 / 复制图片 / 另存为 / 在资源管理器中显示

### 保存与文件

- **保留原始格式**：保存时沿用文件原有的编码（UTF-8 / UTF-8 BOM / UTF-16LE / UTF-16BE / GBK / GB18030）与换行符（LF / CRLF），逐字节无损
- **原子写**：临时文件 + rename，避免写到一半损坏
- **脏状态保护**：切换文件、关闭窗口时询问"保存 / 不保存 / 取消"
- **自动保存**：编辑 → 自动保存，可选关闭 / 1 / 5 / 10 分钟（默认 5 分钟）；文件被外部改动时跳过，不静默覆盖
- **崩溃恢复**：有未保存改动时把草稿写到应用数据目录；异常退出后重新打开文件会提示「恢复草稿 / 丢弃」
- **外部修改检测**：文件被其他程序改动或删除时顶部提示
- **文件变化监听**：目录内增删文件自动刷新文件树
- **标签页不堆积**：默认启动只重开上次的文档（可在 文件 → 启动时恢复标签页 打开）；右键标签可「关闭 / 关闭其他 / 关闭右侧 / 关闭全部」，中键关闭，文件 → 关闭全部标签页

### 阅读

- **Markdown 渲染**：GFM 表格、任务列表、脚注、内嵌 HTML（经安全清洗）；Shiki 语法高亮 + 代码块一键复制
- **数学公式**：KaTeX 渲染 `$...$` 行内与 `$$...$$` 块级公式，即时渲染下点击公式回到源码，导出时字体内联
- **Mermaid 图表**：` ```mermaid ` 代码块渲染为 SVG，跟随明暗主题重绘，导出 HTML / PDF 一并嵌入
- **提示块**：GitHub 风格 `> [!NOTE]` / `[!TIP]` / `[!IMPORTANT]` / `[!WARNING]` / `[!CAUTION]`，支持自定义标题
- **编码探测**：UTF-8（BOM / 无 BOM）、UTF-16、GBK / GB18030，中文文档不乱码
- **本地图片**：通过 `md-asset` 自定义协议加载，限定在文档所在目录；双击看大图、单击选中后 `Ctrl+C` 复制原图
- **工作区**：打开文件夹作为工作区、最近文件 / 最近工作区；当前文件永远位于工作区内
- **侧栏双选项卡**：大纲（滚动跟随、点击跳转）/ 文件树（文件夹展开、点击即开）
- **阅读设置**：字号、字体（默认 / 宋体 / 楷体）、行距、内容宽度四组预设
- **状态栏**：实时字数 / 字符 / 行数统计，点击查看字数明细；一键切换专注模式（非当前段落变暗）与打字机模式（光标行保持视口中线）
- **阅读记忆**：按文件恢复滚动位置（即时渲染 / 所见即所得与分屏预览各自记忆），顶部阅读进度条

### 主题

- 三套风格 × 深浅色：GitHub / Typora / Obsidian，代码高亮随风格与明暗联动切换
- **自定义主题**：把 CSS 文件放进 `%APPDATA%\md-viewer\themes\`（菜单「视图 → 主题 → 自定义主题 → 打开主题文件夹」），
  在菜单里选中即可生效，导出 HTML / PDF 也会带上；
  - 只覆盖需要的变量即可，没写的沿用当前内置配色；深色模式用 `:root[data-theme="dark"]` 单独覆盖
  - 可覆盖 `--bg` / `--bg-elevated` / `--bg-hover` / `--text` / `--text-muted` / `--border` / `--accent` /
    `--accent-text` / `--code-bg` / `--danger` / `--shadow` / `--scrollbar-thumb`，以及
    `--reading-font-size` / `--reading-font-family` / `--reading-line-height` / `--content-max-width`
  - 首次运行会在该目录生成 `example.css` 示例；改完 CSS 点「重新扫描主题」即时生效，不用重启

### 链接

- **Ctrl / Cmd + 左键**单击链接：内部锚点滚到对应标题，外部链接交给系统浏览器，相对路径 `.md` 在应用内打开
- 普通单击保持定位光标，不触发跳转

## 安全设计

- `contextIsolation` + `sandbox` + 禁用 `nodeIntegration`
- 渲染进程 CSP 限制资源加载，图片只允许 `self` / `data:` / `md-asset:`
- Markdown 输出经 DOMPurify 清洗（移除 script、style、iframe 及事件属性）：
  只有在文档含**原始 HTML**（markdown-it 的 `html_block` / `html_inline`）时才走清洗；
  纯 Markdown 的标签全部由 markdown-it 与 KaTeX / Shiki / 目录插件生成，内容已转义，跳过清洗省掉大量开销
- IPC 调用校验来源与参数，目录访问限定在当前文档 / 工作区内

## 开发

```bash
npm install        # 安装依赖
npm run dev        # 开发模式（带热更新）
npm run build      # 类型检查 + 构建
npm test           # 单元测试
```

若 `npm install` 时 Electron 二进制下载失败（国内网络常见），改用镜像：

```powershell
$env:ELECTRON_MIRROR='https://npmmirror.com/mirrors/electron/'
node node_modules/electron/install.js
```

## 运行与打包

```bash
npx electron .                      # 运行构建产物（先 npm run build）
npx electron . path\to\note.md      # 直接打开指定文档
npm run pack                        # 打包为免安装目录（release/win-unpacked）
npm run dist                        # 打包 portable exe + NSIS 安装包（release/）
```

打包同样需要镜像环境变量：

```powershell
$env:ELECTRON_MIRROR='https://npmmirror.com/mirrors/electron/'
$env:ELECTRON_BUILDER_BINARIES_MIRROR='https://npmmirror.com/mirrors/electron-builder-binaries/'
npm run dist
```

## 项目结构

```
src/
├── main/        # 主进程：窗口、菜单、IPC、文件读写、监听、md-asset 协议
├── preload/     # contextBridge 暴露的窄 API
├── renderer/    # React 界面：编辑器、预览、侧栏、主题、渲染管线
└── shared/      # 主进程与渲染进程共享的类型、IPC 通道、主题与阅读设置
tests/           # 渲染管线与文件读写单元测试（vitest + jsdom）
```

## 路线图

- [x] Phase 1：单文件 Markdown 阅读器
- [x] Phase 2：文件夹工作区、阅读体验、主题系统、文件变化监听
- [x] Phase 3：Markdown 编辑器（三模式 + 分屏滚动同步 + 编码无损保存 + 图片入稿 + 表格/代码块就地编辑）
- [x] Phase 4.1–4.4：工作区全文搜索、多标签与会话恢复、Windows 文件关联、导出 HTML / PDF
- [x] Phase 4.5：Mermaid 图表、KaTeX 公式、GitHub 风格提示块、自定义 CSS 主题
- [x] Phase 4.6：图片查看器与复制原图、自动保存与崩溃恢复、表格行列拖拽与建表网格
- [ ] 待办：插件式 Markdown 扩展、更多 Typora 式交互打磨

详细规划见本地开发规格书（`todo/task.md`，不入库）。

---

## English

A lightweight, local-first Markdown reading and editing tool — a self-built Typora alternative.

Built with Electron + React + TypeScript, focused on a comfortable local writing experience: correct encoding handling, Typora-style rendering while you edit, and three soft color themes.

### Download

Get the Windows build from [Releases](https://github.com/lee945/md-viewer/releases):

- `MD-Viewer-x.x.x-portable.exe` — portable, run it directly
- `MD-Viewer-x.x.x-setup.exe` — NSIS installer; creates desktop and Start Menu shortcuts

> The build is not code-signed. Windows SmartScreen may warn about an unknown publisher on first launch — choose "Run anyway".

### Features

#### Editing (three Typora-style modes)

- **Instant render (default, Ctrl+1)**: the current line shows Markdown marks; every other line hides them and shows the formatted result. Task-list checkboxes are clickable
- **WYSIWYG (Ctrl+2)**: marks always hidden; edit in rendered form
- **Split preview (Ctrl+3)**: source on the left, live preview on the right; draggable divider, bidirectional scroll sync
- Built on CodeMirror 6: undo/redo, find & replace, autocompletion, soft wrap
- Switching tabs preserves each tab's undo history and cursor position (invalidated when the file changes on disk or changes are discarded)
- Outline built from the editor's syntax tree; highlights the current heading while typing/scrolling, click to jump

#### In-place blocks

- **Code blocks**: put the cursor inside to edit in place with the original styling; fence lines are dimmed and no source popup appears. Click the language label at the top-left to switch languages (38 common languages or type your own)
- **Line numbers**: View → Reading → Code block line numbers; applies to preview, instant render and exports
- **Table of contents**: write `[toc]` in the body to generate a nested TOC; click an entry to jump (preview, instant render and exports)
- **Tables**: edit cells directly in the rendered view; Tab / Shift+Tab move between cells. Type `|a|b|` on an empty line and press Enter to create a table. A floating toolbar appears above the header when the cursor is inside a table: add or remove rows/columns, change the alignment of the current column (or a multi-column selection), `Ctrl+Enter` inserts a row, `Ctrl+Shift+Backspace` deletes one. Hover a row/column boundary to reveal a thin bar that inserts a row/column in place. Drag-select across cells and copy to get the Markdown table source
- **Images**: dropped or pasted images are saved automatically next to the document (same-named folder or `assets`, configurable) and referenced in place. Double-click an image to open the full-screen viewer (cursor-anchored wheel zoom, drag to pan, 1:1 / fit, `←/→` to move through the document's images with a `3 / 6` counter). Click to select and `Ctrl+C` copies the actual bitmap instead of `![](x.png)`. Right-click to view, copy the image, save as, or show in folder

#### Saving and files

- **Format preservation**: saves keep the original encoding (UTF-8 / UTF-8 BOM / UTF-16LE / UTF-16BE / GBK / GB18030) and line endings (LF / CRLF), byte for byte
- **Atomic writes**: temp file + rename, so an interrupted write cannot corrupt the file
- **Dirty protection**: asks "save / don't save / cancel" when switching files or closing
- **Auto save**: Edit → Auto save, off / 1 / 5 / 10 minutes (default 5); skipped when the file changed on disk, never silently overwrites
- **Crash recovery**: drafts of unsaved changes go to the app data folder; after an abnormal exit the next open offers "restore draft / discard"
- **External change detection**: a banner appears when another program modifies or deletes the file
- **File watching**: the file tree refreshes when files are added or removed
- **Tabs don't pile up**: on startup only the last document reopens (turn on File → Restore tabs at startup if you want them back). Right-click a tab to close / close others / close to the right / close all; middle-click closes; File → Close all tabs

#### Reading

- **Markdown rendering**: GFM tables, task lists, footnotes, inline HTML (sanitized); Shiki syntax highlighting with one-click code copy
- **Math**: KaTeX renders inline `$...$` and block `$$...$$` formulas; in instant render clicking a formula reveals its source; fonts are inlined on export
- **Mermaid**: ```` ```mermaid ```` fenced blocks render to SVG, redraw with the light/dark theme, and are embedded in HTML / PDF exports
- **Callouts**: GitHub-style `> [!NOTE]` / `[!TIP]` / `[!IMPORTANT]` / `[!WARNING]` / `[!CAUTION]`, with custom titles
- **Encoding detection**: UTF-8 (with / without BOM), UTF-16, GBK / GB18030 — Chinese documents do not turn into mojibake
- **Local images**: served through the `md-asset` custom protocol, restricted to the document's folder; double-click to view, click + `Ctrl+C` copies the bitmap
- **Workspace**: open a folder as a workspace, recent files / recent workspaces; the current file always lives inside the workspace
- **Two sidebar tabs**: outline (follows scrolling, click to jump) / file tree (expand folders, click to open)
- **Reading settings**: font size, font family (default / Song / Kai), line height, content width presets
- **Status bar**: live word / character / line stats, click for details; one-click focus mode (dim non-current paragraphs) and typewriter mode (cursor line stays centered)
- **Reading memory**: per-file scroll positions (instant render / WYSIWYG and split preview are remembered separately), reading progress bar at the top

#### Themes

- Three styles × light/dark: GitHub / Typora / Obsidian; code highlighting follows the style and scheme
- **Custom themes**: drop a CSS file into `%APPDATA%\md-viewer\themes\` (View → Theme → Custom theme → Open themes folder) and pick it in the menu; HTML / PDF exports include it
  - Override only the variables you need; missing ones fall back to the built-in palette. Use `:root[data-theme="dark"]` for dark-only overrides
  - Overridable: `--bg` / `--bg-elevated` / `--bg-hover` / `--text` / `--text-muted` / `--border` / `--accent` / `--accent-text` / `--code-bg` / `--danger` / `--shadow` / `--scrollbar-thumb`, plus `--reading-font-size` / `--reading-font-family` / `--reading-line-height` / `--content-max-width`
  - An `example.css` sample is generated on first run; "Rescan themes" applies edits without restarting

#### Links

- **Ctrl / Cmd + click** a link: internal anchors scroll to the heading, external links open in the system browser, relative `.md` links open in the app
- A plain click just places the cursor

### Security

- `contextIsolation` + `sandbox`, `nodeIntegration` disabled
- Renderer CSP restricts resource loading; images may only come from `self` / `data:` / `md-asset:`
- Markdown output is sanitized with DOMPurify (strips script, style, iframe and event attributes):
  it only runs when the document contains **raw HTML** (markdown-it `html_block` / `html_inline`);
  plain Markdown tags are all generated by markdown-it, KaTeX, Shiki and the TOC plugin with escaped
  content, so skipping the pass removes a large cost
- IPC validates the sender and arguments; directory access is limited to the current document / workspace

### Development

```bash
npm install        # install dependencies
npm run dev        # development mode with hot reload
npm run build      # type check + build
npm test           # unit tests
```

If the Electron binary download fails during `npm install` (common on some networks), use a mirror:

```powershell
$env:ELECTRON_MIRROR='https://npmmirror.com/mirrors/electron/'
node node_modules/electron/install.js
```

### Run and package

```bash
npx electron .                      # run the build (after npm run build)
npx electron . path\to\note.md      # open a specific document
npm run pack                        # unpacked directory (release/win-unpacked)
npm run dist                        # portable exe + NSIS installer (release/)
```

Packaging needs the mirror variables too:

```powershell
$env:ELECTRON_MIRROR='https://npmmirror.com/mirrors/electron/'
$env:ELECTRON_BUILDER_BINARIES_MIRROR='https://npmmirror.com/mirrors/electron-builder-binaries/'
npm run dist
```

### Project layout

```
src/
├── main/        # main process: window, menus, IPC, file IO, watchers, md-asset protocol
├── preload/     # narrow API exposed via contextBridge
├── renderer/    # React UI: editor, preview, sidebar, themes, rendering pipeline
└── shared/      # types, IPC channels, themes and reading settings shared by both sides
tests/           # unit tests for the rendering pipeline and file IO (vitest + jsdom)
```

### Roadmap

- [x] Phase 1: single-file Markdown reader
- [x] Phase 2: folder workspace, reading experience, themes, file watching
- [x] Phase 3: Markdown editor (three modes, split scroll sync, lossless encoding, image paste, in-place tables and code blocks)
- [x] Phase 4.1–4.4: workspace full-text search, tabs and session restore, Windows file association, HTML / PDF export
- [x] Phase 4.5: Mermaid, KaTeX, GitHub-style callouts, custom CSS themes
- [x] Phase 4.6: image viewer and copy-as-bitmap, auto save and crash recovery, table row/column dragging and the insert grid
- [ ] Todo: plugin-style Markdown extensions, more Typora-style interaction polish

The detailed plan lives in the local spec (`todo/task.md`, not tracked).

## License

MIT
