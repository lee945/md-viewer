import { app, BrowserWindow, dialog, ipcMain, nativeTheme, protocol, shell } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { IPC } from '../shared/ipc'
import type {
  ColorScheme,
  FileOpenResult,
  ImageSaveMode,
  IpcErrorCode,
  IpcResult,
  PrefsState,
  SaveMeta,
  ViewMode
} from '../shared/types'
import { normalizeReading, READING_DEFAULTS } from '../shared/reading'
import { normalizePreset } from '../shared/themes'
import { buildMenu } from './menu'
import { registerAssetProtocol } from './services/assets'
import { copyImageToClipboard, revealImage, saveImageAs } from './services/imageClip'
import { findMarkdownArg } from './services/argv'
import { listDirectory } from './services/dir'
import { createEntry, renameEntry } from './services/fileops'
import { searchWorkspace } from './services/search'
import { readMarkdownFile, writeMarkdownFile } from './services/text'
import { ensureThemesDir, listCustomThemes, openThemesFolder, readCustomTheme } from './themes'
import { clearDraft, isDraftKey, listDrafts, readDraft, writeDraft } from './services/drafts'
import { DirWatchers, FileWatcher, type WatchFactory } from './services/watcher'
import {
  applyWorkspace,
  dropWorkspace,
  getWorkspaceRoot,
  isInsideWorkspace,
  listWorkspaceRoots,
  resolveExistingDir
} from './services/workspace'
import { isPathInside } from '../shared/paths'

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'md-asset',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true }
  }
])

let mainWindow: BrowserWindow | null = null
/** 最近一次获得焦点的窗口（主窗口关闭后只剩独立窗口时，second-instance 仍能找到它） */
let lastActiveWindow: BrowserWindow | null = null
let startupFile: string | null = null
let rendererReady = false
let pendingPath: string | null = null
let currentFilePath: string | null = null
let rendererDirty = false
let allowClose = false

/** 独立窗口（新窗口打开文档）的脏状态与关闭许可，按 webContents.id 记录 */
const detachedWindows = new Map<number, { dirty: boolean; allowClose: boolean }>()

function detachedState(contentsId: number): { dirty: boolean; allowClose: boolean } {
  let state = detachedWindows.get(contentsId)
  if (!state) {
    state = { dirty: false, allowClose: false }
    detachedWindows.set(contentsId, state)
  }
  return state
}

/** 渲染进程同步过来的偏好，仅用于菜单选中态 */
let prefs: PrefsState = {
  reading: { ...READING_DEFAULTS },
  theme: 'dark',
  preset: 'github',
  viewMode: 'ir',
  imageSaveMode: 'doc',
  autoSaveMinutes: 5,
  customTheme: null,
  restoreTabs: false
}

const isDev = Boolean(process.env['ELECTRON_RENDERER_URL'])

/** 未打包运行时窗口/任务栏图标用仓库里的 build/icon.png；打包后由 exe 自带图标 */
function windowIcon(): string | undefined {
  if (app.isPackaged) return undefined
  const candidate = path.join(app.getAppPath(), 'build', 'icon.png')
  return fs.existsSync(candidate) ? candidate : undefined
}

const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.bmp', '.avif'])

const IMAGE_MIME_EXT: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'image/svg+xml': '.svg',
  'image/bmp': '.bmp',
  'image/avif': '.avif'
}

/** 在目录中找一个不重名的文件名：base.ext、base-1.ext、base-2.ext… */
async function uniqueAssetName(dir: string, base: string, ext: string): Promise<string> {
  let name = `${base}${ext}`
  for (let n = 1; ; n++) {
    try {
      await fs.promises.access(path.join(dir, name))
      name = `${base}-${n}${ext}`
    } catch {
      return name
    }
  }
}

/** 按偏好决定图片保存目录；ask 模式弹出目录选择（限工作区内），取消返回 null */
async function resolveImageDir(docPath: string, owner: number): Promise<string | null> {
  const docDir = path.dirname(docPath)
  if (prefs.imageSaveMode === 'ask') {
    const win = BrowserWindow.getFocusedWindow() ?? mainWindow
    const result = await dialog.showOpenDialog(win ?? mainWindow!, {
      title: '选择图片保存位置',
      defaultPath: docDir,
      properties: ['openDirectory', 'createDirectory']
    })
    if (result.canceled || result.filePaths.length === 0) return null
    const chosen = path.resolve(result.filePaths[0])
    // 图片必须能被 md-asset 协议提供，否则预览无法显示
    if (!isInsideWorkspace(owner, chosen)) {
      throw Object.assign(new Error('图片目录必须位于工作区内'), { code: 'EACCES' })
    }
    return chosen
  }
  if (prefs.imageSaveMode === 'assets') return path.join(docDir, 'assets')
  const base = path.basename(docPath, path.extname(docPath))
  return path.join(docDir, base)
}

/** 图片文件相对文档目录的 Markdown 引用路径 */
function imageLink(docPath: string, filePath: string): string {
  const rel = path.relative(path.dirname(docPath), filePath).split(path.sep).join('/')
  return rel.startsWith('..') ? rel : `./${rel}`
}

const watchFactory: WatchFactory = (target, onChange) => {
  try {
    const watcher = fs.watch(target, { persistent: false }, () => onChange())
    watcher.on('error', () => watcher.close())
    return { close: () => watcher.close() }
  } catch {
    return { close: () => undefined }
  }
}

function broadcast(channel: string, payload: unknown): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(channel, payload)
  }
}

const dirWatchers = new DirWatchers(watchFactory, (dir) => broadcast(IPC.dirChanged, dir))

// 每个窗口盯自己当前打开的文件，外部改动时广播（渲染进程按当前文件过滤）
const fileWatchers = new Map<number, FileWatcher>()

function watchFileFor(owner: number, filePath: string): void {
  let watcher = fileWatchers.get(owner)
  if (!watcher) {
    watcher = new FileWatcher(watchFactory, (path) => broadcast(IPC.fileChanged, path))
    fileWatchers.set(owner, watcher)
  }
  watcher.set(filePath)
}

/** 窗口关闭：摘掉它的文件监听与工作区根 */
function forgetWindowResources(owner: number): void {
  fileWatchers.get(owner)?.clear()
  fileWatchers.delete(owner)
  dropWorkspace(owner)
}

function setWorkspaceRoot(root: string | null, owner: number): void {
  applyWorkspace(owner, root)
  // 不再被任何窗口的工作区覆盖的目录监听作废，其余窗口的监听保留
  const roots = listWorkspaceRoots()
  dirWatchers.removeWhere((dir) => !roots.some((item) => isPathInside(item, dir)))
}

function isAppUrl(url: string): boolean {
  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (devUrl) return url.startsWith(devUrl)
  return url.startsWith('file://')
}

function isTrusted(event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent): boolean {
  return isAppUrl(event.senderFrame?.url ?? '')
}

function updateTitle(): void {
  if (!mainWindow) return
  const root = getWorkspaceRoot(mainWindow.webContents.id)
  const name = currentFilePath ? path.basename(currentFilePath) : root ? path.basename(root) : null
  const prefix = rendererDirty ? '● ' : ''
  mainWindow.setTitle(name ? `${prefix}${name} — MD Viewer` : 'MD Viewer')
}

async function promptUnsavedClose(): Promise<void> {
  if (!mainWindow) return
  const { response } = await dialog.showMessageBox(mainWindow, {
    type: 'warning',
    title: '未保存的修改',
    message: '当前文件有未保存的修改。',
    detail: '关闭窗口前是否保存？',
    buttons: ['保存并退出', '不保存', '取消'],
    defaultId: 0,
    cancelId: 2,
    noLink: true
  })
  if (response === 2 || !mainWindow) return
  if (response === 1) {
    allowClose = true
    mainWindow.close()
    return
  }
  mainWindow.webContents.send(IPC.requestSaveAndClose)
}

async function promptDetachedClose(win: BrowserWindow, contentsId: number): Promise<void> {
  if (win.isDestroyed()) return
  const { response } = await dialog.showMessageBox(win, {
    type: 'warning',
    title: '未保存的修改',
    message: '当前文件有未保存的修改。',
    detail: '关闭窗口前是否保存？',
    buttons: ['保存并关闭', '不保存', '取消'],
    defaultId: 0,
    cancelId: 2,
    noLink: true
  })
  if (response === 2 || win.isDestroyed()) return
  if (response === 1) {
    detachedState(contentsId).allowClose = true
    win.close()
    return
  }
  win.webContents.send(IPC.requestSaveAndClose)
}

/** 在独立窗口打开文档：文件路径通过查询参数交给渲染进程 */
function createDetachedWindow(filePath: string, workspaceRoot: string | null): void {
  const win = new BrowserWindow({
    width: 1200,
    height: 820,
    minWidth: 720,
    minHeight: 480,
    show: false,
    backgroundColor: '#22272e',
    title: 'MD Viewer',
    icon: windowIcon(),
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: false,
      devTools: isDev
    }
  })
  const contentsId = win.webContents.id
  // 这个窗口自己的工作区：区外文件开的新窗口就是该文件所在目录，其余情况继承请求方
  applyWorkspace(contentsId, workspaceRoot)
  win.once('ready-to-show', () => win.show())
  win.on('close', (event) => {
    const state = detachedState(contentsId)
    if (state.allowClose || !state.dirty) return
    event.preventDefault()
    void promptDetachedClose(win, contentsId)
  })
  win.on('closed', () => {
    detachedWindows.delete(contentsId)
    forgetWindowResources(contentsId)
  })
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (event, url) => {
    if (!isAppUrl(url)) event.preventDefault()
  })
  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (devUrl) {
    const url = new URL(devUrl)
    url.searchParams.set('file', filePath)
    void win.loadURL(url.toString())
  } else {
    void win.loadFile(path.join(__dirname, '../renderer/index.html'), {
      query: { file: filePath }
    })
  }
}

/**
 * 菜单命令要发给「用户正在操作的那个窗口」：现在除了主窗口还有独立窗口（区外文件自动新开），
 * 以前一律 mainWindow.webContents.send，在独立窗口里点导出/保存/视图菜单没反应
 *（命令发去了主窗口，甚至是一个只有欢迎页的窗口）。
 */
function menuTargetWindow(win: BrowserWindow | null | undefined): BrowserWindow | null {
  if (win && !win.isDestroyed()) return win
  const focused = BrowserWindow.getFocusedWindow()
  if (focused && !focused.isDestroyed()) return focused
  if (mainWindow && !mainWindow.isDestroyed()) return mainWindow
  return BrowserWindow.getAllWindows().find((w) => !w.isDestroyed()) ?? null
}

function sendMenu(win: BrowserWindow | null | undefined, channel: string, ...args: unknown[]): void {
  menuTargetWindow(win)?.webContents.send(channel, ...args)
}

function refreshMenu(): void {
  buildMenu({
    openFile: (win) => sendMenu(win, IPC.menuOpenFile),
    openFolder: (win) => sendMenu(win, IPC.menuOpenFolder),
    saveFile: (win) => sendMenu(win, IPC.menuSaveFile),
    insertTable: (win) => sendMenu(win, IPC.menuInsertTable),
    exportHtml: (win) => sendMenu(win, IPC.menuExportHtml),
    exportPdf: (win) => sendMenu(win, IPC.menuExportPdf),
    setReading: (patch, win) => sendMenu(win, IPC.menuSetReading, patch),
    setTheme: (theme, win) => sendMenu(win, IPC.menuSetTheme, theme),
    setPreset: (preset, win) => sendMenu(win, IPC.menuSetPreset, preset),
    setCustomTheme: (name, win) => sendMenu(win, IPC.menuSetCustomTheme, name),
    openThemesFolder: () => openThemesFolder(),
    reloadThemes: (win) => {
      refreshMenu()
      // 顺带让渲染进程重读一遍 css（改完主题不用重启）
      sendMenu(win, IPC.menuSetCustomTheme, prefs.customTheme)
    },
    setViewMode: (mode, win) => sendMenu(win, IPC.menuSetViewMode, mode),
    setImageSaveMode: (mode, win) => sendMenu(win, IPC.menuSetImageSaveMode, mode),
    setAutoSave: (minutes, win) => sendMenu(win, IPC.menuSetAutoSave, minutes),
    setRestoreTabs: (value, win) => sendMenu(win, IPC.menuSetRestoreTabs, value),
    closeAllTabs: (win) => sendMenu(win, IPC.menuCloseAllTabs),
    prefs,
    customThemes: listCustomThemes()
  })
}

function errorCode(err: unknown): IpcErrorCode {
  const code = (err as NodeJS.ErrnoException | null)?.code
  if (
    code === 'ENOENT' ||
    code === 'EACCES' ||
    code === 'ENOTDIR' ||
    code === 'EISDIR' ||
    code === 'ECONFLICT' ||
    code === 'EEXIST' ||
    code === 'EINVAL'
  ) {
    return code
  }
  return 'UNKNOWN'
}

function errorResult(err: unknown): IpcResult<never> {
  return {
    ok: false,
    error: err instanceof Error ? err.message : String(err),
    code: errorCode(err)
  }
}

async function openFileByPath(
  filePath: string,
  owner: number
): Promise<IpcResult<FileOpenResult>> {
  try {
    const info = await readMarkdownFile(filePath)
    const currentRoot = getWorkspaceRoot(owner)
    if (!currentRoot) {
      // 还没有工作区（第一次打开）：文件所在目录成为这个窗口的工作区
      setWorkspaceRoot(path.dirname(info.path), owner)
    } else if (!isInsideWorkspace(owner, info.path)) {
      // 当前工作区以外的文件：不动这个窗口的工作区，另开一个窗口（工作区 = 该文件所在目录）
      createDetachedWindow(info.path, path.dirname(info.path))
      return { ok: false, error: '文件不在当前工作区，已在新窗口打开', code: 'EEXTERNAL' }
    }
    const workspaceRoot = getWorkspaceRoot(owner) ?? path.dirname(info.path)
    watchFileFor(owner, info.path)
    if (mainWindow && mainWindow.webContents.id === owner) {
      currentFilePath = info.path
      rendererDirty = false
      updateTitle()
    }
    return { ok: true, data: { file: info, workspaceRoot } }
  } catch (err) {
    return errorResult(err)
  }
}

async function applyWorkspacePath(dirPath: string, owner: number): Promise<IpcResult<string>> {
  try {
    const root = await resolveExistingDir(dirPath)
    setWorkspaceRoot(root, owner)
    if (mainWindow && mainWindow.webContents.id === owner) {
      currentFilePath = null
      rendererDirty = false
      updateTitle()
    }
    return { ok: true, data: root }
  } catch (err) {
    return errorResult(err)
  }
}

function flushPending(): void {
  if (!pendingPath || !rendererReady || !mainWindow) return
  mainWindow.webContents.send(IPC.openFileFromMain, pendingPath)
  pendingPath = null
}

/** 把「双击 / 文件关联第二次启动」的文档交给一个已有窗口；可以是主窗口，也可以是独立窗口 */
function sendOpenToWindow(win: BrowserWindow, filePath: string): void {
  if (win.isDestroyed()) return
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
  const deliver = (): void => {
    if (!win.isDestroyed()) win.webContents.send(IPC.openFileFromMain, filePath)
  }
  if (win === mainWindow) {
    if (rendererReady) deliver()
    else pendingPath = filePath
    return
  }
  if (win.webContents.isLoading()) win.webContents.once('did-finish-load', deliver)
  else deliver()
}

/** second-instance 的落点：优先用户实际在用的窗口，其次最近活跃的，再退回主窗口 / 任一窗口 */
function pickOpenTargetWindow(): BrowserWindow | null {
  const alive = (win: BrowserWindow | null | undefined): win is BrowserWindow => win != null && !win.isDestroyed()
  const focused = BrowserWindow.getFocusedWindow()
  if (alive(focused)) return focused
  if (alive(lastActiveWindow)) return lastActiveWindow
  if (alive(mainWindow)) return mainWindow
  return BrowserWindow.getAllWindows().find(alive) ?? null
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 820,
    minWidth: 720,
    minHeight: 480,
    show: false,
    backgroundColor: '#22272e',
    title: 'MD Viewer',
    icon: windowIcon(),
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: false,
      devTools: isDev
    }
  })

  mainWindow.once('ready-to-show', () => mainWindow?.show())

  mainWindow.on('close', (event) => {
    if (allowClose || !rendererDirty) return
    event.preventDefault()
    void promptUnsavedClose()
  })

  mainWindow.on('closed', () => {
    mainWindow = null
    rendererReady = false
  })

  mainWindow.webContents.on('did-finish-load', () => {
    rendererReady = true
    flushPending()
  })

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!isAppUrl(url)) event.preventDefault()
  })

  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (devUrl) {
    void mainWindow.loadURL(devUrl)
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'))
  }
}

function registerIpc(): void {
  ipcMain.handle(IPC.openDialog, async (event) => {
    if (!isTrusted(event)) return { ok: false, error: '未授权的调用来源' }
    const win = BrowserWindow.fromWebContents(event.sender)
    const result = await dialog.showOpenDialog(win ?? mainWindow!, {
      title: '打开 Markdown 文件',
      properties: ['openFile'],
      filters: [
        { name: 'Markdown', extensions: ['md', 'markdown', 'mdown', 'mkd'] },
        { name: '所有文件', extensions: ['*'] }
      ]
    })
    if (result.canceled || result.filePaths.length === 0) return { ok: true, data: null }
    return openFileByPath(result.filePaths[0], event.sender.id)
  })

  ipcMain.handle(IPC.openPath, async (event, filePath: unknown) => {
    if (!isTrusted(event)) return { ok: false, error: '未授权的调用来源' }
    if (typeof filePath !== 'string' || filePath.length === 0) {
      return { ok: false, error: '无效的文件路径' }
    }
    return openFileByPath(filePath, event.sender.id)
  })

  ipcMain.handle(IPC.openWorkspaceDialog, async (event) => {
    if (!isTrusted(event)) return { ok: false, error: '未授权的调用来源' }
    const win = BrowserWindow.fromWebContents(event.sender)
    const result = await dialog.showOpenDialog(win ?? mainWindow!, {
      title: '打开文件夹作为工作区',
      properties: ['openDirectory']
    })
    if (result.canceled || result.filePaths.length === 0) return { ok: true, data: null }
    return applyWorkspacePath(result.filePaths[0], event.sender.id)
  })

  ipcMain.handle(IPC.openWorkspace, async (event, dirPath: unknown) => {
    if (!isTrusted(event)) return { ok: false, error: '未授权的调用来源' }
    if (typeof dirPath !== 'string' || dirPath.length === 0 || dirPath.includes('\0')) {
      return { ok: false, error: '无效的文件夹路径' }
    }
    return applyWorkspacePath(dirPath, event.sender.id)
  })

  ipcMain.handle(IPC.getWorkspace, (event) => {
    if (!isTrusted(event)) return { ok: false, error: '未授权的调用来源' }
    return { ok: true, data: getWorkspaceRoot(event.sender.id) }
  })

  ipcMain.handle(IPC.takeStartupFile, () => {
    const file = startupFile
    startupFile = null
    return file
  })

  ipcMain.handle(IPC.listDir, async (event, dirPath: unknown) => {
    if (!isTrusted(event)) return { ok: false, error: '未授权的调用来源' }
    if (typeof dirPath !== 'string' || dirPath.length === 0) {
      return { ok: false, error: '无效的目录路径' }
    }
    const root = getWorkspaceRoot(event.sender.id)
    if (!root) return { ok: false, error: '尚未打开工作区' }
    try {
      const entries = await listDirectory(root, dirPath)
      dirWatchers.add(path.resolve(dirPath))
      return { ok: true, data: entries }
    } catch (err) {
      return errorResult(err)
    }
  })

  ipcMain.handle(IPC.fsCreate, async (event, dirPath: unknown, name: unknown, isDir: unknown) => {
    if (!isTrusted(event)) return { ok: false, error: '未授权的调用来源' }
    if (typeof dirPath !== 'string' || dirPath.length === 0 || dirPath.includes('\0')) {
      return { ok: false, error: '无效的目录路径' }
    }
    if (typeof name !== 'string' || name.trim().length === 0) {
      return { ok: false, error: '请输入名称' }
    }
    if (typeof isDir !== 'boolean') return { ok: false, error: '无效的参数' }
    const root = getWorkspaceRoot(event.sender.id)
    if (!root) return { ok: false, error: '尚未打开工作区' }
    if (!isInsideWorkspace(event.sender.id, dirPath)) return { ok: false, error: '目录不在工作区内' }
    try {
      return { ok: true, data: { path: await createEntry(root, dirPath, name, isDir) } }
    } catch (err) {
      return errorResult(err)
    }
  })

  ipcMain.handle(IPC.fsRename, async (event, targetPath: unknown, newName: unknown) => {
    if (!isTrusted(event)) return { ok: false, error: '未授权的调用来源' }
    if (typeof targetPath !== 'string' || targetPath.length === 0 || targetPath.includes('\0')) {
      return { ok: false, error: '无效的路径' }
    }
    if (typeof newName !== 'string' || newName.trim().length === 0) {
      return { ok: false, error: '请输入新的名称' }
    }
    const root = getWorkspaceRoot(event.sender.id)
    if (!root) return { ok: false, error: '尚未打开工作区' }
    if (!isInsideWorkspace(event.sender.id, targetPath)) {
      return { ok: false, error: '路径不在工作区内' }
    }
    try {
      return { ok: true, data: { path: await renameEntry(root, targetPath, newName) } }
    } catch (err) {
      return errorResult(err)
    }
  })

  ipcMain.handle(IPC.fsDelete, async (event, targetPath: unknown) => {
    if (!isTrusted(event)) return { ok: false, error: '未授权的调用来源' }
    if (typeof targetPath !== 'string' || targetPath.length === 0 || targetPath.includes('\0')) {
      return { ok: false, error: '无效的路径' }
    }
    if (!isInsideWorkspace(event.sender.id, targetPath)) {
      return { ok: false, error: '路径不在工作区内' }
    }
    const win = BrowserWindow.fromWebContents(event.sender)
    const name = path.basename(targetPath)
    const confirmed = await dialog.showMessageBox(win ?? mainWindow!, {
      type: 'warning',
      title: '删除',
      message: `确定删除「${name}」吗？`,
      detail: '会移入回收站，可以从回收站还原。',
      buttons: ['移入回收站', '取消'],
      defaultId: 1,
      cancelId: 1,
      noLink: true
    })
    if (confirmed.response !== 0) return { ok: true, data: null }
    try {
      await shell.trashItem(path.resolve(targetPath))
      return { ok: true, data: { path: targetPath } }
    } catch (err) {
      return errorResult(err)
    }
  })

  ipcMain.on(IPC.showInFolder, (event, target: unknown) => {
    if (!isTrusted(event)) return
    if (typeof target !== 'string' || target.length === 0 || target.includes('\0')) return
    if (!isInsideWorkspace(event.sender.id, target)) return
    shell.showItemInFolder(path.resolve(target))
  })

  // 从侧栏把文件/文件夹拖出去：交给系统做原生拖动，资源管理器 / 聊天窗口能拿到真实文件
  ipcMain.on(IPC.startDrag, async (event, target: unknown) => {
    if (!isTrusted(event)) return
    if (typeof target !== 'string' || target.length === 0 || target.includes('\0')) return
    if (!isInsideWorkspace(event.sender.id, target)) return
    const filePath = path.resolve(target)
    try {
      let icon = await app.getFileIcon(filePath, { size: 'normal' })
      if (icon.isEmpty()) icon = await app.getFileIcon(process.execPath, { size: 'normal' })
      if (icon.isEmpty()) return
      event.sender.startDrag({ file: filePath, icon })
    } catch {
      // 文件已被删除等情况下拖不出去，忽略即可
    }
  })

  ipcMain.on(IPC.openInNewWindow, (event, target: unknown) => {
    if (!isTrusted(event)) return
    if (typeof target !== 'string' || target.length === 0 || target.includes('\0')) return
    if (!isInsideWorkspace(event.sender.id, target)) return
    createDetachedWindow(path.resolve(target), getWorkspaceRoot(event.sender.id))
  })

  ipcMain.handle(IPC.workspaceSearch, async (event, query: unknown) => {
    if (!isTrusted(event)) return { ok: false, error: '未授权的调用来源' }
    if (typeof query !== 'string' || query.trim().length === 0 || query.length > 200) {
      return { ok: false, error: '无效的搜索关键词' }
    }
    const root = getWorkspaceRoot(event.sender.id)
    if (!root) return { ok: false, error: '尚未打开工作区' }
    try {
      return { ok: true, data: await searchWorkspace(root, query) }
    } catch (err) {
      return errorResult(err)
    }
  })

  ipcMain.handle(IPC.readFileSnapshot, async (event, filePath: unknown) => {
    if (!isTrusted(event)) return { ok: false, error: '未授权的调用来源' }
    if (typeof filePath !== 'string' || filePath.length === 0 || filePath.includes('\0')) {
      return { ok: false, error: '无效的文件路径' }
    }
    if (!isInsideWorkspace(event.sender.id, filePath)) return { ok: false, error: '文件不在工作区内' }
    try {
      return { ok: true, data: await readMarkdownFile(filePath) }
    } catch (err) {
      return errorResult(err)
    }
  })

  ipcMain.handle(
    IPC.saveFile,
    async (event, filePath: unknown, content: unknown, meta: unknown, expectedMtime: unknown) => {
      if (!isTrusted(event)) return { ok: false, error: '未授权的调用来源' }
      if (typeof filePath !== 'string' || filePath.length === 0 || filePath.includes('\0')) {
        return { ok: false, error: '无效的文件路径' }
      }
      if (typeof content !== 'string') return { ok: false, error: '无效的文件内容' }
      if (!isInsideWorkspace(event.sender.id, filePath)) {
        return { ok: false, error: '文件不在工作区内' }
      }
      const m = (typeof meta === 'object' && meta !== null ? meta : null) as Partial<SaveMeta> | null
      if (
        !m ||
        typeof m.encoding !== 'string' ||
        typeof m.hasBOM !== 'boolean' ||
        (m.lineEnding !== 'LF' && m.lineEnding !== 'CRLF')
      ) {
        return { ok: false, error: '无效的保存参数' }
      }
      try {
        const info = await writeMarkdownFile(
          filePath,
          content,
          { encoding: m.encoding, hasBOM: m.hasBOM, lineEnding: m.lineEnding },
          typeof expectedMtime === 'number' ? expectedMtime : undefined
        )
        // rename 后旧监听可能失效，重新挂载
        watchFileFor(event.sender.id, info.path)
        return { ok: true, data: info }
      } catch (err) {
        return errorResult(err)
      }
    }
  )

  ipcMain.on(IPC.setDirty, (event, dirty: unknown) => {
    if (!isTrusted(event)) return
    const value = Boolean(dirty)
    detachedState(event.sender.id).dirty = value
    if (mainWindow && event.sender === mainWindow.webContents) {
      rendererDirty = value
      updateTitle()
    }
  })

  ipcMain.handle(IPC.confirmDiscard, async (event) => {
    if (!isTrusted(event)) return 'cancel'
    const win = BrowserWindow.fromWebContents(event.sender)
    const { response } = await dialog.showMessageBox(win ?? mainWindow!, {
      type: 'warning',
      title: '未保存的修改',
      message: '当前文件有未保存的修改。',
      detail: '继续操作前是否保存？',
      buttons: ['保存', '不保存', '取消'],
      defaultId: 0,
      cancelId: 2,
      noLink: true
    })
    return response === 0 ? 'save' : response === 1 ? 'discard' : 'cancel'
  })

  ipcMain.handle(IPC.confirmOverwrite, async (event) => {
    if (!isTrusted(event)) return false
    const win = BrowserWindow.fromWebContents(event.sender)
    const { response } = await dialog.showMessageBox(win ?? mainWindow!, {
      type: 'warning',
      title: '文件冲突',
      message: '文件已在外部被修改。',
      detail: '覆盖磁盘上的外部修改吗？此操作不可撤销。',
      buttons: ['覆盖', '取消'],
      defaultId: 1,
      cancelId: 1,
      noLink: true
    })
    return response === 0
  })

  ipcMain.handle(IPC.closeConfirmed, (event) => {
    if (!isTrusted(event)) return
    if (mainWindow && event.sender === mainWindow.webContents) {
      allowClose = true
      mainWindow.close()
      return
    }
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return
    detachedState(event.sender.id).allowClose = true
    win.close()
  })

  ipcMain.handle(IPC.readAssetDataUrl, async (event, filePath: unknown) => {
    if (!isTrusted(event)) return { ok: false, error: '未授权的调用来源' }
    if (typeof filePath !== 'string' || filePath.length === 0 || filePath.includes('\0')) {
      return { ok: false, error: '无效的路径' }
    }
    if (!isInsideWorkspace(event.sender.id, filePath)) return { ok: false, error: '文件不在工作区内' }
    const ext = path.extname(filePath).toLowerCase()
    if (!IMAGE_EXTENSIONS.has(ext)) return { ok: false, error: '不支持的图片格式' }
    const mime =
      {
        '.png': 'image/png',
        '.jpg': 'image/jpeg',
        '.jpeg': 'image/jpeg',
        '.gif': 'image/gif',
        '.webp': 'image/webp',
        '.svg': 'image/svg+xml',
        '.avif': 'image/avif',
        '.bmp': 'image/bmp'
      }[ext] ?? 'application/octet-stream'
    try {
      const data = await fs.promises.readFile(filePath)
      if (data.length > 20 * 1024 * 1024) return { ok: false, error: '图片超过 20MB，无法内联' }
      return { ok: true, data: `data:${mime};base64,${data.toString('base64')}` }
    } catch (err) {
      return errorResult(err)
    }
  })

  ipcMain.handle(IPC.exportHtml, async (event, defaultPath: unknown, html: unknown) => {
    if (!isTrusted(event)) return { ok: false, error: '未授权的调用来源' }
    if (
      typeof defaultPath !== 'string' ||
      defaultPath.length === 0 ||
      defaultPath.includes('\0') ||
      typeof html !== 'string' ||
      html.length === 0
    ) {
      return { ok: false, error: '无效的导出参数' }
    }
    if (html.length > 120 * 1024 * 1024) return { ok: false, error: '导出内容过大' }
    const win = BrowserWindow.fromWebContents(event.sender)
    const result = await dialog.showSaveDialog(win ?? mainWindow!, {
      title: '导出 HTML',
      defaultPath,
      filters: [{ name: 'HTML 文档', extensions: ['html'] }]
    })
    if (result.canceled || !result.filePath) return { ok: true, data: null }
    try {
      await fs.promises.writeFile(result.filePath, html, 'utf8')
      return { ok: true, data: { path: result.filePath } }
    } catch (err) {
      return errorResult(err)
    }
  })

  ipcMain.handle(IPC.exportPdf, async (event, defaultPath: unknown, html: unknown) => {
    if (!isTrusted(event)) return { ok: false, error: '未授权的调用来源' }
    if (
      typeof defaultPath !== 'string' ||
      defaultPath.length === 0 ||
      defaultPath.includes('\0') ||
      typeof html !== 'string' ||
      html.length === 0
    ) {
      return { ok: false, error: '无效的导出参数' }
    }
    if (html.length > 120 * 1024 * 1024) return { ok: false, error: '导出内容过大' }
    const win = BrowserWindow.fromWebContents(event.sender)
    const result = await dialog.showSaveDialog(win ?? mainWindow!, {
      title: '导出 PDF',
      defaultPath,
      filters: [{ name: 'PDF 文档', extensions: ['pdf'] }]
    })
    if (result.canceled || !result.filePath) return { ok: true, data: null }
    const temp = path.join(app.getPath('temp'), `mdv-export-${process.pid}-${Date.now()}.html`)
    const pdfWin = new BrowserWindow({
      show: false,
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true
      }
    })
    try {
      await fs.promises.writeFile(temp, html, 'utf8')
      await pdfWin.loadFile(temp)
      const waitAssets = pdfWin.webContents.executeJavaScript(
        'Promise.all([document.fonts.ready, ...Array.from(document.images).filter((img) => !img.complete).map((img) => new Promise((resolve) => { img.onload = resolve; img.onerror = resolve }))])',
        true
      )
      await Promise.race([waitAssets, new Promise((resolve) => setTimeout(resolve, 4000))])
      const pdf = await pdfWin.webContents.printToPDF({ printBackground: true, pageSize: 'A4' })
      await fs.promises.writeFile(result.filePath, pdf)
      return { ok: true, data: { path: result.filePath } }
    } catch (err) {
      return errorResult(err)
    } finally {
      if (!pdfWin.isDestroyed()) pdfWin.destroy()
      await fs.promises.unlink(temp).catch(() => undefined)
    }
  })

  // 未保存草稿：崩溃 / 异常退出后用来恢复
  const draftDir = path.join(app.getPath('userData'), 'drafts')

  ipcMain.handle(IPC.draftWrite, async (event, originalPath: unknown, content: unknown) => {
    if (!isTrusted(event)) return { ok: false, error: '未授权的调用来源' }
    if (
      typeof originalPath !== 'string' ||
      originalPath.length === 0 ||
      originalPath.includes('\0') ||
      typeof content !== 'string'
    ) {
      return { ok: false, error: '无效的草稿参数' }
    }
    try {
      await writeDraft(draftDir, originalPath, content)
      return { ok: true, data: null }
    } catch (err) {
      return errorResult(err)
    }
  })

  ipcMain.handle(IPC.draftList, async (event) => {
    if (!isTrusted(event)) return { ok: false, error: '未授权的调用来源' }
    try {
      return { ok: true, data: await listDrafts(draftDir) }
    } catch (err) {
      return errorResult(err)
    }
  })

  ipcMain.handle(IPC.draftRead, async (event, key: unknown) => {
    if (!isTrusted(event)) return { ok: false, error: '未授权的调用来源' }
    if (!isDraftKey(key)) return { ok: false, error: '无效的草稿标识' }
    try {
      return { ok: true, data: await readDraft(draftDir, key) }
    } catch (err) {
      return errorResult(err)
    }
  })

  ipcMain.handle(IPC.draftClear, async (event, originalPath: unknown) => {
    if (!isTrusted(event)) return { ok: false, error: '未授权的调用来源' }
    if (typeof originalPath !== 'string' || originalPath.length === 0) {
      return { ok: false, error: '无效的草稿参数' }
    }
    try {
      await clearDraft(draftDir, originalPath)
      return { ok: true, data: null }
    } catch (err) {
      return errorResult(err)
    }
  })

  ipcMain.handle(IPC.copyImageToAssets, async (event, srcPath: unknown, docPath: unknown) => {
    if (!isTrusted(event)) return { ok: false, error: '未授权的调用来源' }
    if (typeof srcPath !== 'string' || !path.isAbsolute(srcPath)) {
      return { ok: false, error: '无效的图片路径' }
    }
    if (typeof docPath !== 'string' || !isInsideWorkspace(event.sender.id, docPath)) {
      return { ok: false, error: '文档不在工作区内' }
    }
    const ext = path.extname(srcPath).toLowerCase()
    if (!IMAGE_EXTENSIONS.has(ext)) return { ok: false, error: '不支持的图片格式' }
    try {
      const stat = await fs.promises.stat(srcPath)
      if (!stat.isFile()) return { ok: false, error: '不是文件' }
      const dir = await resolveImageDir(docPath, event.sender.id)
      if (!dir) return { ok: false, error: '已取消' }
      await fs.promises.mkdir(dir, { recursive: true })
      const base = path.basename(srcPath, ext).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_') || 'image'
      const name = await uniqueAssetName(dir, base, ext)
      await fs.promises.copyFile(srcPath, path.join(dir, name))
      return { ok: true, data: imageLink(docPath, path.join(dir, name)) }
    } catch (err) {
      return errorResult(err)
    }
  })

  ipcMain.handle(
    IPC.saveImageBuffer,
    async (event, data: unknown, mime: unknown, docPath: unknown) => {
      if (!isTrusted(event)) return { ok: false, error: '未授权的调用来源' }
      if (!(data instanceof Uint8Array)) return { ok: false, error: '无效的图片数据' }
      if (data.byteLength === 0) return { ok: false, error: '图片为空' }
      if (data.byteLength > 50 * 1024 * 1024) return { ok: false, error: '图片过大（超过 50MB）' }
      const ext = typeof mime === 'string' ? IMAGE_MIME_EXT[mime] : undefined
      if (!ext) return { ok: false, error: '不支持的图片格式' }
      if (typeof docPath !== 'string' || !isInsideWorkspace(event.sender.id, docPath)) {
        return { ok: false, error: '文档不在工作区内' }
      }
      try {
        const dir = await resolveImageDir(docPath, event.sender.id)
        if (!dir) return { ok: false, error: '已取消' }
        await fs.promises.mkdir(dir, { recursive: true })
        const base = `pasted-${Date.now()}`
        const name = await uniqueAssetName(dir, base, ext)
        await fs.promises.writeFile(path.join(dir, name), data)
        return { ok: true, data: imageLink(docPath, path.join(dir, name)) }
      } catch (err) {
        return errorResult(err)
      }
    }
  )

  ipcMain.handle(IPC.imageCopy, async (event, src: unknown) => {
    if (!isTrusted(event)) return { ok: false, error: '未授权的调用来源' }
    if (typeof src !== 'string' || src.length === 0) return { ok: false, error: '无效的图片地址' }
    try {
      return { ok: true, data: await copyImageToClipboard(src) }
    } catch (err) {
      return errorResult(err)
    }
  })

  ipcMain.handle(IPC.imageSaveAs, async (event, src: unknown) => {
    if (!isTrusted(event)) return { ok: false, error: '未授权的调用来源' }
    if (typeof src !== 'string' || src.length === 0) return { ok: false, error: '无效的图片地址' }
    try {
      const win = BrowserWindow.fromWebContents(event.sender) ?? mainWindow
      return { ok: true, data: await saveImageAs(src, win) }
    } catch (err) {
      return errorResult(err)
    }
  })

  ipcMain.on(IPC.imageReveal, (event, src: unknown) => {
    if (!isTrusted(event)) return
    if (typeof src === 'string') revealImage(src)
  })

  ipcMain.on(IPC.setTheme, (_event, theme: ColorScheme) => {
    nativeTheme.themeSource = theme === 'dark' ? 'dark' : 'light'
  })

  ipcMain.on(IPC.syncPrefs, (event, value: unknown) => {
    if (!isTrusted(event)) return
    const data = (typeof value === 'object' && value !== null ? value : {}) as Partial<PrefsState>
    const viewMode: ViewMode =
      data.viewMode === 'wysiwyg' || data.viewMode === 'split' ? data.viewMode : 'ir'
    const imageSaveMode: ImageSaveMode =
      data.imageSaveMode === 'assets' || data.imageSaveMode === 'ask' ? data.imageSaveMode : 'doc'
    const autoSaveMinutes = Number(data.autoSaveMinutes)
    prefs = {
      reading: normalizeReading(data.reading),
      theme: data.theme === 'light' ? 'light' : 'dark',
      preset: normalizePreset(data.preset),
      viewMode,
      imageSaveMode,
      autoSaveMinutes: [0, 1, 5, 10].includes(autoSaveMinutes) ? autoSaveMinutes : 5,
      customTheme:
        typeof data.customTheme === 'string' && data.customTheme.length > 0
          ? data.customTheme
          : null,
      restoreTabs: data.restoreTabs === true
    }
    refreshMenu()
  })

  // 自定义主题：目录在 userData/themes，列表与内容都按需读，不缓存
  ipcMain.handle(IPC.themesList, (event) => {
    if (!isTrusted(event)) return []
    return listCustomThemes()
  })

  ipcMain.handle(IPC.themesRead, (event, name: unknown) => {
    if (!isTrusted(event)) return null
    return typeof name === 'string' ? readCustomTheme(name) : null
  })

  ipcMain.on(IPC.themesOpenFolder, (event) => {
    if (!isTrusted(event)) return
    openThemesFolder()
  })

  ipcMain.on(IPC.openExternal, (_event, url: unknown) => {
    if (typeof url === 'string' && /^(https?:|mailto:)/i.test(url)) {
      void shell.openExternal(url)
    }
  })
}

const gotLock = app.requestSingleInstanceLock()

if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', (_event, argv) => {
    const target = findMarkdownArg(argv)
    const win = pickOpenTargetWindow()
    if (!win) {
      // 主窗口已关闭、也没有任何独立窗口存活：重新起一个窗口并把文档交给它
      if (!target) return
      startupFile = target
      createWindow()
      return
    }
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
    if (target) sendOpenToWindow(win, target)
  })

  app.on('browser-window-focus', (_event, win) => {
    lastActiveWindow = win
  })

  app.whenReady().then(() => {
    startupFile = findMarkdownArg(process.argv)
    registerAssetProtocol()
    registerIpc()
    ensureThemesDir()
    refreshMenu()
    createWindow()

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })

  app.on('before-quit', () => {
    dirWatchers.clear()
    for (const watcher of fileWatchers.values()) watcher.clear()
    fileWatchers.clear()
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}
