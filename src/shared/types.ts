import type { ThemePreset } from './themes'

export type ColorScheme = 'light' | 'dark'

export type FontFamilyKey = 'default' | 'serif' | 'kai'

export interface ReadingSettings {
  fontSize: number
  fontFamily: FontFamilyKey
  lineHeight: number
  contentWidth: number | null
  /** 专注模式：非当前段落变暗（即时渲染 / 所见即所得生效） */
  focusMode: boolean
  /** 打字机模式：光标所在行始终停在视口中线 */
  typewriterMode: boolean
  /** 代码块显示行号（预览、即时渲染、导出统一生效） */
  codeLineNumbers: boolean
}

/** 未保存草稿摘要（不含正文） */
export interface DraftSummary {
  key: string
  originalPath: string
  savedAt: number
  size: number
}

/** 读回的草稿正文 */
export interface DraftContent {
  originalPath: string
  savedAt: number
  content: string
}

export interface PrefsState {
  reading: ReadingSettings
  theme: ColorScheme
  preset: ThemePreset
  viewMode: ViewMode
  imageSaveMode: ImageSaveMode
  /** 自动保存间隔（分钟），0 表示关闭 */
  autoSaveMinutes: number
  /** 自定义主题名（themes 目录里的 css 文件名去掉扩展名），null 表示用内置配色 */
  customTheme: string | null
  /** 启动时是否恢复上次的标签页（默认关，只重开上次文档） */
  restoreTabs: boolean
}

/** ir = 即时渲染（当前行显源码）、wysiwyg = 标记恒隐藏、split = 源码+预览分屏 */
export type ViewMode = 'ir' | 'wysiwyg' | 'split'

/** doc = 文档同名文件夹（note.md → note/）、assets = ./assets、ask = 每次询问 */
export type ImageSaveMode = 'doc' | 'assets' | 'ask'

export interface SaveMeta {
  encoding: string
  hasBOM: boolean
  lineEnding: 'LF' | 'CRLF'
}

export interface FileInfo {
  path: string
  content: string
  /** 实际用于解码的编码名，例如 utf8 / gb18030 / utf16le */
  encoding: string
  hasBOM: boolean
  lineEnding: 'LF' | 'CRLF'
  size: number
  mtime: number
}

export interface FileOpenResult {
  file: FileInfo
  workspaceRoot: string
}

export type IpcErrorCode =
  | 'ENOENT'
  | 'EACCES'
  | 'ENOTDIR'
  | 'EISDIR'
  | 'ECONFLICT'
  | 'EEXIST'
  | 'EINVAL'
  /** 文件不在当前窗口的工作区里，已改在新窗口打开 */
  | 'EEXTERNAL'
  | 'UNKNOWN'

export type IpcResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; code?: IpcErrorCode }

export interface RecentEntry {
  path: string
  time: number
}

export interface DirEntry {
  name: string
  path: string
  isDir: boolean
  /** 修改时间（毫秒），用于文件树按时间排序 */
  mtime: number
}

export interface SearchMatch {
  /** 1 起始的行号 */
  line: number
  /** 命中在源行内的 0 起始列号（用于打开后定位） */
  column: number
  length: number
  /** 展示用行文本（过长时围绕命中截断） */
  text: string
  /** 命中在展示文本中的 0 起始列号（用于高亮） */
  displayColumn: number
}

export interface SearchFileResult {
  path: string
  name: string
  matches: SearchMatch[]
}

export interface SearchResult {
  files: SearchFileResult[]
  matchCount: number
  /** 是否因上限提前结束（还有未展示的结果） */
  truncated: boolean
}

export interface DesktopAPI {
  openFileDialog(): Promise<IpcResult<FileOpenResult | null>>
  openPath(path: string): Promise<IpcResult<FileOpenResult>>
  takeStartupFile(): Promise<string | null>
  getPathForFile(file: unknown): string
  onOpenFileFromMain(cb: (path: string) => void): () => void
  onMenuOpenFile(cb: () => void): () => void
  openWorkspaceDialog(): Promise<IpcResult<string | null>>
  openWorkspace(path: string): Promise<IpcResult<string>>
  getWorkspace(): Promise<IpcResult<string | null>>
  onMenuOpenFolder(cb: () => void): () => void
  setThemeSource(theme: ColorScheme): void
  syncPrefs(prefs: PrefsState): void
  onMenuSetReading(cb: (patch: Partial<ReadingSettings>) => void): () => void
  onMenuSetTheme(cb: (theme: ColorScheme) => void): () => void
  onMenuSetPreset(cb: (preset: ThemePreset) => void): () => void
  /** 自定义主题列表（名字已去掉 .css） */
  listThemes(): Promise<string[]>
  /** 读一份自定义主题的 CSS；读不到返回 null */
  readTheme(name: string): Promise<string | null>
  openThemesFolder(): void
  onMenuSetCustomTheme(cb: (name: string | null) => void): () => void
  onMenuSetRestoreTabs(cb: (value: boolean) => void): () => void
  onMenuCloseAllTabs(cb: () => void): () => void
  openExternal(url: string): void
  listDir(path: string): Promise<IpcResult<DirEntry[]>>
  /** 在工作区内新建文件或文件夹，返回新路径 */
  createEntry(dirPath: string, name: string, isDir: boolean): Promise<IpcResult<{ path: string }>>
  /** 重命名文件或文件夹（仅改名），返回新路径 */
  renameEntry(targetPath: string, newName: string): Promise<IpcResult<{ path: string }>>
  /** 移入回收站；用户取消时 data 为 null */
  deleteEntry(targetPath: string): Promise<IpcResult<{ path: string } | null>>
  /** 在资源管理器中定位文件/文件夹 */
  showInFolder(targetPath: string): void
  /** 从侧栏把文件/文件夹拖到系统里（资源管理器、聊天窗口等能收到真实文件） */
  startDrag(targetPath: string): void
  /** 用新窗口打开文档 */
  openInNewWindow(filePath: string): void
  /** 在工作区内递归搜索文本文件（字面量、忽略大小写） */
  searchWorkspace(query: string): Promise<IpcResult<SearchResult>>
  onFileChanged(cb: (path: string) => void): () => void
  onDirChanged(cb: (dir: string) => void): () => void
  readFileSnapshot(path: string): Promise<IpcResult<FileInfo>>
  saveFile(
    path: string,
    content: string,
    meta: SaveMeta,
    expectedMtime?: number
  ): Promise<IpcResult<FileInfo>>
  setDirty(dirty: boolean): void
  onMenuSaveFile(cb: () => void): () => void
  onMenuInsertTable(cb: () => void): () => void
  onMenuSetViewMode(cb: (mode: ViewMode) => void): () => void
  onMenuSetImageSaveMode(cb: (mode: ImageSaveMode) => void): () => void
  /** 菜单里切换自动保存间隔（分钟，0 = 关闭） */
  onMenuSetAutoSave(cb: (minutes: number) => void): () => void
  /** 写入/清理未保存草稿（崩溃恢复用） */
  writeDraft(originalPath: string, content: string): Promise<IpcResult<null>>
  listDrafts(): Promise<IpcResult<DraftSummary[]>>
  readDraft(key: string): Promise<IpcResult<DraftContent | null>>
  clearDraft(originalPath: string): Promise<IpcResult<null>>
  confirmDiscard(): Promise<'save' | 'discard' | 'cancel'>
  confirmOverwrite(): Promise<boolean>
  onRequestSaveAndClose(cb: () => void): () => void
  closeConfirmed(): void
  /** 把图片复制到文档同目录的 assets/，返回 Markdown 可用的相对路径（如 ./assets/pic.png） */
  copyImageToAssets(srcPath: string, docPath: string): Promise<IpcResult<string>>
  /** 把剪贴板等来源的图片字节写入 assets/，返回 Markdown 相对路径 */
  saveImageBuffer(data: Uint8Array, mime: string, docPath: string): Promise<IpcResult<string>>
  /** 读取本地图片为 data URL（导出时内联图片用） */
  readAssetDataUrl(path: string): Promise<IpcResult<string>>
  /** 复制图片位图到剪贴板（本地 / md-asset / 远程 / data URL 都可以） */
  copyImage(src: string): Promise<IpcResult<{ width: number; height: number }>>
  /** 图片另存为，保持原始编码；用户取消时 data 为 null */
  saveImageAs(src: string): Promise<IpcResult<{ path: string } | null>>
  /** 在资源管理器中定位图片文件（远程/内嵌图片忽略） */
  revealImage(src: string): void
  /** 保存导出的 HTML；用户取消时 data 为 null */
  exportHtml(defaultPath: string, html: string): Promise<IpcResult<{ path: string } | null>>
  /** 打印为 PDF 并保存；用户取消时 data 为 null */
  exportPdf(defaultPath: string, html: string): Promise<IpcResult<{ path: string } | null>>
  onMenuExportHtml(cb: () => void): () => void
  onMenuExportPdf(cb: () => void): () => void
}
