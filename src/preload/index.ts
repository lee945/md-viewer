import { contextBridge, ipcRenderer, webUtils } from 'electron'
import { IPC } from '../shared/ipc'
import type {
  ColorScheme,
  DesktopAPI,
  DirEntry,
  DraftContent,
  DraftSummary,
  FileInfo,
  FileOpenResult,
  ImageSaveMode,
  IpcResult,
  ReadingSettings,
  SaveMeta,
  SearchResult,
  ViewMode
} from '../shared/types'
import type { ThemePreset } from '../shared/themes'

function subscribe<T>(channel: string, cb: (payload: T) => void): () => void {
  const listener = (_event: Electron.IpcRendererEvent, payload: T): void => cb(payload)
  ipcRenderer.on(channel, listener)
  return () => {
    ipcRenderer.removeListener(channel, listener)
  }
}

const api: DesktopAPI = {
  openFileDialog: () =>
    ipcRenderer.invoke(IPC.openDialog) as Promise<IpcResult<FileOpenResult | null>>,
  openPath: (filePath) => ipcRenderer.invoke(IPC.openPath, filePath) as Promise<IpcResult<FileOpenResult>>,
  takeStartupFile: () => ipcRenderer.invoke(IPC.takeStartupFile) as Promise<string | null>,
  getPathForFile: (file) => {
    try {
      return webUtils.getPathForFile(file as File)
    } catch {
      return ''
    }
  },
  onOpenFileFromMain: (cb) => subscribe(IPC.openFileFromMain, cb),
  onMenuOpenFile: (cb) => subscribe(IPC.menuOpenFile, () => cb()),
  openWorkspaceDialog: () =>
    ipcRenderer.invoke(IPC.openWorkspaceDialog) as Promise<IpcResult<string | null>>,
  openWorkspace: (dirPath) =>
    ipcRenderer.invoke(IPC.openWorkspace, dirPath) as Promise<IpcResult<string>>,
  getWorkspace: () => ipcRenderer.invoke(IPC.getWorkspace) as Promise<IpcResult<string | null>>,
  onMenuOpenFolder: (cb) => subscribe(IPC.menuOpenFolder, () => cb()),
  setThemeSource: (theme: ColorScheme) => {
    ipcRenderer.send(IPC.setTheme, theme)
  },
  syncPrefs: (prefs) => {
    ipcRenderer.send(IPC.syncPrefs, prefs)
  },
  onMenuSetReading: (cb) => subscribe<Partial<ReadingSettings>>(IPC.menuSetReading, cb),
  onMenuSetTheme: (cb) => subscribe<ColorScheme>(IPC.menuSetTheme, cb),
  onMenuSetPreset: (cb) => subscribe<ThemePreset>(IPC.menuSetPreset, cb),
  onMenuSetCustomTheme: (cb) => subscribe<string | null>(IPC.menuSetCustomTheme, cb),
  onMenuSetRestoreTabs: (cb) => subscribe<boolean>(IPC.menuSetRestoreTabs, cb),
  onMenuCloseAllTabs: (cb) => subscribe(IPC.menuCloseAllTabs, () => cb()),
  listThemes: () => ipcRenderer.invoke(IPC.themesList) as Promise<string[]>,
  readTheme: (name: string) => ipcRenderer.invoke(IPC.themesRead, name) as Promise<string | null>,
  openThemesFolder: () => {
    ipcRenderer.send(IPC.themesOpenFolder)
  },
  openExternal: (url: string) => {
    ipcRenderer.send(IPC.openExternal, url)
  },
  listDir: (dirPath: string) => ipcRenderer.invoke(IPC.listDir, dirPath) as Promise<IpcResult<DirEntry[]>>,
  createEntry: (dirPath: string, name: string, isDir: boolean) =>
    ipcRenderer.invoke(IPC.fsCreate, dirPath, name, isDir) as Promise<IpcResult<{ path: string }>>,
  renameEntry: (targetPath: string, newName: string) =>
    ipcRenderer.invoke(IPC.fsRename, targetPath, newName) as Promise<IpcResult<{ path: string }>>,
  deleteEntry: (targetPath: string) =>
    ipcRenderer.invoke(IPC.fsDelete, targetPath) as Promise<IpcResult<{ path: string } | null>>,
  showInFolder: (targetPath: string) => {
    ipcRenderer.send(IPC.showInFolder, targetPath)
  },
  startDrag: (targetPath: string) => {
    ipcRenderer.send(IPC.startDrag, targetPath)
  },
  openInNewWindow: (filePath: string) => {
    ipcRenderer.send(IPC.openInNewWindow, filePath)
  },
  searchWorkspace: (query: string) =>
    ipcRenderer.invoke(IPC.workspaceSearch, query) as Promise<IpcResult<SearchResult>>,
  onFileChanged: (cb) => subscribe<string>(IPC.fileChanged, cb),
  onDirChanged: (cb) => subscribe<string>(IPC.dirChanged, cb),
  readFileSnapshot: (filePath: string) =>
    ipcRenderer.invoke(IPC.readFileSnapshot, filePath) as Promise<IpcResult<FileInfo>>,
  saveFile: (filePath: string, content: string, meta: SaveMeta, expectedMtime?: number) =>
    ipcRenderer.invoke(IPC.saveFile, filePath, content, meta, expectedMtime) as Promise<
      IpcResult<FileInfo>
    >,
  setDirty: (dirty: boolean) => {
    ipcRenderer.send(IPC.setDirty, dirty)
  },
  onMenuSaveFile: (cb) => subscribe(IPC.menuSaveFile, () => cb()),
  onMenuInsertTable: (cb) => subscribe(IPC.menuInsertTable, () => cb()),
  onMenuSetViewMode: (cb) => subscribe<ViewMode>(IPC.menuSetViewMode, cb),
  onMenuSetImageSaveMode: (cb) => subscribe<ImageSaveMode>(IPC.menuSetImageSaveMode, cb),
  onMenuSetAutoSave: (cb) => subscribe<number>(IPC.menuSetAutoSave, cb),
  confirmDiscard: () =>
    ipcRenderer.invoke(IPC.confirmDiscard) as Promise<'save' | 'discard' | 'cancel'>,
  confirmOverwrite: () => ipcRenderer.invoke(IPC.confirmOverwrite) as Promise<boolean>,
  onRequestSaveAndClose: (cb) => subscribe(IPC.requestSaveAndClose, () => cb()),
  closeConfirmed: () => {
    ipcRenderer.send(IPC.closeConfirmed)
  },
  copyImageToAssets: (srcPath: string, docPath: string) =>
    ipcRenderer.invoke(IPC.copyImageToAssets, srcPath, docPath) as Promise<IpcResult<string>>,
  saveImageBuffer: (data: Uint8Array, mime: string, docPath: string) =>
    ipcRenderer.invoke(IPC.saveImageBuffer, data, mime, docPath) as Promise<IpcResult<string>>,
  readAssetDataUrl: (filePath: string) =>
    ipcRenderer.invoke(IPC.readAssetDataUrl, filePath) as Promise<IpcResult<string>>,
  copyImage: (src: string) =>
    ipcRenderer.invoke(IPC.imageCopy, src) as Promise<IpcResult<{ width: number; height: number }>>,
  saveImageAs: (src: string) =>
    ipcRenderer.invoke(IPC.imageSaveAs, src) as Promise<IpcResult<{ path: string } | null>>,
  revealImage: (src: string) => {
    ipcRenderer.send(IPC.imageReveal, src)
  },
  exportHtml: (defaultPath: string, html: string) =>
    ipcRenderer.invoke(IPC.exportHtml, defaultPath, html) as Promise<
      IpcResult<{ path: string } | null>
    >,
  exportPdf: (defaultPath: string, html: string) =>
    ipcRenderer.invoke(IPC.exportPdf, defaultPath, html) as Promise<
      IpcResult<{ path: string } | null>
    >,
  onMenuExportHtml: (cb) => subscribe(IPC.menuExportHtml, () => cb()),
  onMenuExportPdf: (cb) => subscribe(IPC.menuExportPdf, () => cb()),
  writeDraft: (originalPath: string, content: string) =>
    ipcRenderer.invoke(IPC.draftWrite, originalPath, content) as Promise<IpcResult<null>>,
  listDrafts: () => ipcRenderer.invoke(IPC.draftList) as Promise<IpcResult<DraftSummary[]>>,
  readDraft: (key: string) =>
    ipcRenderer.invoke(IPC.draftRead, key) as Promise<IpcResult<DraftContent | null>>,
  clearDraft: (originalPath: string) =>
    ipcRenderer.invoke(IPC.draftClear, originalPath) as Promise<IpcResult<null>>
}

contextBridge.exposeInMainWorld('api', api)
