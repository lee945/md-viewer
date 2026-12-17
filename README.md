# MD Viewer

English · [简体中文](README.zh-CN.md)

A lightweight, local-first Markdown reading and editing tool — a self-built Typora alternative.

Built with Electron + React + TypeScript, focused on a comfortable local writing experience: correct encoding handling, Typora-style rendering while you edit, and three soft color themes.

## Download

Get the Windows build from [Releases](https://github.com/lee945/md-viewer/releases):

- `MD-Viewer-x.x.x-portable.exe` — portable, run it directly
- `MD-Viewer-x.x.x-setup.exe` — NSIS installer; creates desktop and Start Menu shortcuts

> The build is not code-signed. Windows SmartScreen may warn about an unknown publisher on first launch — choose "Run anyway".

## Features

### Editing (three Typora-style modes)

- **Instant render (default, Ctrl+1)**: the current line shows Markdown marks; every other line hides them and shows the formatted result. Task-list checkboxes are clickable
- **WYSIWYG (Ctrl+2)**: marks always hidden; edit in rendered form
- **Split preview (Ctrl+3)**: source on the left, live preview on the right; draggable divider, bidirectional scroll sync
- Built on CodeMirror 6: undo/redo, find & replace, autocompletion, soft wrap
- Switching tabs preserves each tab's undo history and cursor position (invalidated when the file changes on disk or changes are discarded)
- Outline built from the editor's syntax tree; highlights the current heading while typing/scrolling, click to jump

### In-place blocks

- **Code blocks**: put the cursor inside to edit in place with the original styling; fence lines are dimmed and no source popup appears. Click the language label at the top-left to switch languages (38 common languages or type your own)
- **Line numbers**: View → Reading → Code block line numbers; applies to preview, instant render and exports
- **Table of contents**: write `[toc]` in the body to generate a nested TOC; click an entry to jump (preview, instant render and exports)
- **Tables**: edit cells directly in the rendered view; Tab / Shift+Tab move between cells. Type `|a|b|` on an empty line and press Enter to create a table. A floating toolbar appears above the header when the cursor is inside a table: add or remove rows/columns, change the alignment of the current column (or a multi-column selection), `Ctrl+Enter` inserts a row, `Ctrl+Shift+Backspace` deletes one. Hover a row/column boundary to reveal a thin bar that inserts a row/column in place. Copying a selection inside a table gives plain text — one line per row, cells separated by tabs, with no header row or `| --- |`; to copy the Markdown source instead, Ctrl/Cmd+click the table to switch it back to source
- **Images**: dropped or pasted images are saved automatically next to the document (same-named folder or `assets`, configurable) and referenced in place. Double-click an image to open the full-screen viewer (cursor-anchored wheel zoom, drag to pan, 1:1 / fit, `←/→` to move through the document's images with a `3 / 6` counter). Click to select and `Ctrl+C` copies the actual bitmap instead of `![](x.png)`. Right-click to view, copy the image, save as, or show in folder

### Saving and files

- **Format preservation**: saves keep the original encoding (UTF-8 / UTF-8 BOM / UTF-16LE / UTF-16BE / GBK / GB18030) and line endings (LF / CRLF), byte for byte
- **Atomic writes**: temp file + rename, so an interrupted write cannot corrupt the file
- **Dirty protection**: asks "save / don't save / cancel" when switching files or closing
- **Auto save**: Edit → Auto save, off / 1 / 5 / 10 minutes (default 5); skipped when the file changed on disk, never silently overwrites
- **Crash recovery**: drafts of unsaved changes go to the app data folder; after an abnormal exit the next open offers "restore draft / discard"
- **External change detection**: a banner appears when another program modifies or deletes the file
- **File watching**: the file tree refreshes when files are added or removed
- **Tabs don't pile up**: on startup only the last document reopens (turn on File → Restore tabs at startup if you want them back). Clicking a file in the tree opens it in the current tab (or switches to its existing tab); right-click it and choose **New tab** to add one, or **Open in new window**. Right-click a tab to close / close others / close to the right / close all; middle-click closes; File → Close all tabs

### Reading

- **Markdown rendering**: GFM tables, task lists, footnotes, inline HTML (sanitized); Shiki syntax highlighting with one-click code copy
- **Math**: KaTeX renders inline `$...$` and block `$$...$$` formulas; in instant render clicking a formula reveals its source; fonts are inlined on export
- **Mermaid**: ```` ```mermaid ```` fenced blocks render to SVG, redraw with the light/dark theme, and are embedded in HTML / PDF exports
- **Callouts**: GitHub-style `> [!NOTE]` / `[!TIP]` / `[!IMPORTANT]` / `[!WARNING]` / `[!CAUTION]`, with custom titles
- **Encoding detection**: UTF-8 (with / without BOM), UTF-16, GBK / GB18030 — Chinese documents do not turn into mojibake
- **Local images**: served through the `md-asset` custom protocol, restricted to the document's folder; double-click to view, click + `Ctrl+C` copies the bitmap
- **Workspace**: every window has its own workspace (File → Open folder… to switch); the saved workspace reopens on launch; opening a file outside the workspace opens it in a **new window** (whose workspace is that file's folder) instead of replacing the current window's workspace; recent files / recent workspaces
- **Sidebar**: the left **Files** panel holds the always-visible search box on top and the file tree below; the right **Outline** panel follows scrolling and jumps on click. Each side has a collapse button that shrinks it to a narrow strip; files and folders can be dragged straight out of the tree into Explorer or other apps as real files
- **Reading settings**: font size, font family (default / Song / Kai), line height, content width presets
- **Status bar**: live word / character / line stats, click for details; one-click focus mode (dim non-current paragraphs) and typewriter mode (cursor line stays centered)
- **Reading memory**: per-file scroll positions (instant render / WYSIWYG and split preview are remembered separately), reading progress bar at the top

### Themes

- Three styles × light/dark: GitHub / Typora / Obsidian; code highlighting follows the style and scheme
- **Custom themes**: drop a CSS file into `%APPDATA%\md-viewer\themes\` (View → Theme → Custom theme → Open themes folder) and pick it in the menu; HTML / PDF exports include it
  - Override only the variables you need; missing ones fall back to the built-in palette. Use `:root[data-theme="dark"]` for dark-only overrides
  - Overridable: `--bg` / `--bg-elevated` / `--bg-hover` / `--text` / `--text-muted` / `--border` / `--accent` / `--accent-text` / `--code-bg` / `--danger` / `--shadow` / `--scrollbar-thumb`, plus `--reading-font-size` / `--reading-font-family` / `--reading-line-height` / `--content-max-width`
  - An `example.css` sample is generated on first run; "Rescan themes" applies edits without restarting

### Links

- **Ctrl / Cmd + click** a link: internal anchors scroll to the heading, external links open in the system browser, relative `.md` links open in the app
- A plain click just places the cursor

## Security

- `contextIsolation` + `sandbox`, `nodeIntegration` disabled
- Renderer CSP restricts resource loading; images may only come from `self` / `data:` / `md-asset:`
- Markdown output is sanitized with DOMPurify (strips script, style, iframe and event attributes):
  it only runs when the document contains **raw HTML** (markdown-it `html_block` / `html_inline`);
  plain Markdown tags are all generated by markdown-it, KaTeX, Shiki and the TOC plugin with escaped
  content, so skipping the pass removes a large cost
- IPC validates the sender and arguments; directory access is limited to the current document / workspace

## Development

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

## Run and package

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

## Project layout

```
src/
├── main/        # main process: window, menus, IPC, file IO, watchers, md-asset protocol
├── preload/     # narrow API exposed via contextBridge
├── renderer/    # React UI: editor, preview, sidebar, themes, rendering pipeline
└── shared/      # types, IPC channels, themes and reading settings shared by both sides
tests/           # unit tests for the rendering pipeline and file IO (vitest + jsdom)
```

## License

MIT
