import { create } from 'zustand'
import type {
  ColorScheme,
  FileInfo,
  FileOpenResult,
  ImageSaveMode,
  RecentEntry,
  SearchMatch,
  SearchResult,
  ViewMode
} from '@shared/types'
import { isPathInside } from '@shared/paths'
import { normalizeAutoSaveMinutes } from '@renderer/editor/autosave'
import { normalizePreset, type ThemePreset } from '@shared/themes'
import { normalizeNewlines, isContentDirty } from '@shared/text'
import {
  keepOnlyTab,
  keepTabsUpTo,
  loadLastFile,
  loadRecentFiles,
  loadRecentWorkspaces,
  loadTabs,
  loadWorkspace,
  nextTabsAfterOpen,
  pruneRecent,
  pushRecent,
  samePath,
  saveLastFile,
  saveRecentFiles,
  saveRecentWorkspaces,
  saveTabs,
  saveWorkspace
} from './persist'

export interface OutlineItem {
  id: string
  level: number
  text: string
}

/** 点击搜索结果后待执行的编辑器定位 */
export interface SearchJump {
  path: string
  line: number
  column: number
  length: number
  nonce: number
}

interface AppState {
  file: FileInfo | null
  workspaceRoot: string | null
  loading: boolean
  error: string | null
  theme: ColorScheme
  preset: ThemePreset
  /** 选中的自定义主题名（themes 目录里的 css），null = 只用内置配色 */
  customTheme: string | null
  /** 自定义主题的 CSS 文本（空表示没加载/没选） */
  customThemeCss: string
  viewMode: ViewMode
  imageSaveMode: ImageSaveMode
  /** 自动保存间隔（分钟），0 = 关闭 */
  autoSaveMinutes: number
  dirty: boolean
  savedContent: string | null
  saving: boolean
  outline: OutlineItem[]
  activeId: string | null
  recentFiles: RecentEntry[]
  recentWorkspaces: RecentEntry[]
  /** 打开标签页的绝对路径（最近打开顺序） */
  tabs: string[]
  /** 启动时恢复上次的标签页（默认关：只重开上次文档，避免标签无限积压） */
  restoreTabs: boolean
  searchQuery: string
  searchResults: SearchResult | null
  searching: boolean
  searchError: string | null
  pendingJump: SearchJump | null
  bootstrap(): Promise<void>
  openDialog(): Promise<void>
  openPath(path: string): Promise<void>
  /** 在"当前标签"里打开：已有该文件的标签就切过去，否则替换当前标签（不新增标签） */
  openPathInCurrentTab(path: string): Promise<void>
  switchTab(path: string): Promise<void>
  closeTab(path: string): Promise<void>
  /** 只留这一个标签（必要时先切过去） */
  closeOtherTabs(path: string): Promise<void>
  /** 关掉它右侧的所有标签 */
  closeTabsToRight(path: string): Promise<void>
  /** 关掉全部标签（不退出应用） */
  closeAllTabs(): Promise<void>
  setRestoreTabs(value: boolean): void
  openWorkspaceDialog(): Promise<void>
  openWorkspace(path: string): Promise<void>
  openRecentFile(path: string): Promise<void>
  openRecentWorkspace(path: string): Promise<void>
  toggleTheme(): void
  setTheme(theme: ColorScheme): void
  setPreset(preset: ThemePreset): void
  /** 切换自定义主题：null 表示回到内置配色；会顺带异步加载 CSS */
  setCustomTheme(name: string | null): Promise<void>
  /** 重新读一遍当前自定义主题（改完 css 不用重启） */
  reloadCustomTheme(): Promise<void>
  setViewMode(mode: ViewMode): void
  setImageSaveMode(mode: ImageSaveMode): void
  setAutoSaveMinutes(minutes: number): void
  setContent(content: string): void
  /** silent：后台保存（自动保存），遇到外部修改冲突时不弹对话框 */
  save(content: string, options?: { silent?: boolean }): Promise<boolean>
  reloadFromDisk(): Promise<void>
  /** 保留本地内容时同步磁盘 mtime（接受当前外部版本，下次保存直接覆盖） */
  adoptDiskMtime(): Promise<void>
  /** 当前文档被删除/移动后清空编辑器区 */
  closeFile(): void
  setError(message: string): void
  setOutline(outline: OutlineItem[]): void
  setActiveId(id: string | null): void
  setSearchQuery(query: string): void
  runSearch(): Promise<void>
  openSearchResult(path: string, match: SearchMatch): Promise<void>
  clearJump(nonce: number): void
  clearError(): void
}

type SetState = (partial: Partial<AppState>) => void
type GetState = () => AppState

const THEME_KEY = 'mdv.theme'
const RESTORE_TABS_KEY = 'mdv.restoreTabs'
const PRESET_KEY = 'mdv.theme-preset'
const CUSTOM_THEME_KEY = 'mdv.custom-theme'
const VIEW_MODE_KEY = 'mdv.viewMode'
const IMAGE_SAVE_KEY = 'mdv.image-save'

let queue: Promise<void> = Promise.resolve()

/** 独立窗口（?file=）与主窗口共享 localStorage，但不读写标签与上次文档，避免互相污染 */
const detachedWindow = new URLSearchParams(window.location.search).has('file')

/** 只采纳最后一次搜索的结果，避免慢请求覆盖新关键词 */
let searchToken = 0

/** 打开类操作串行执行，避免启动恢复、双击、第二实例互相覆盖 */
function enqueue(task: () => Promise<void>): Promise<void> {
  queue = queue.then(task, task)
  return queue
}

/** 编辑器是编辑态权威；打开/关闭走脏检查时从这里取最新内容 */
let contentGetter: (() => string | null) | null = null

export function registerContentGetter(getter: (() => string | null) | null): void {
  contentGetter = getter
}

/** 单栏编辑模式下大纲点击跳转由编辑器实现，分屏时回退到预览 DOM 滚动 */
let outlineJumper: ((id: string) => boolean) | null = null

export function registerOutlineJumper(jumper: ((id: string) => boolean) | null): void {
  outlineJumper = jumper
}

export function jumpToOutline(id: string): boolean {
  return outlineJumper?.(id) ?? false
}

function latestContent(state: AppState): string {
  return contentGetter?.() ?? state.file?.content ?? ''
}

async function confirmLoseChanges(get: GetState): Promise<boolean> {
  const state = get()
  if (!state.dirty || !state.file) return true
  const choice = await window.api.confirmDiscard()
  if (choice === 'cancel') return false
  if (choice === 'save') return get().save(latestContent(state))
  return true
}

function initialTheme(): ColorScheme {
  const saved = localStorage.getItem(THEME_KEY)
  if (saved === 'light' || saved === 'dark') return saved
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

function initialPreset(): ThemePreset {
  return normalizePreset(localStorage.getItem(PRESET_KEY))
}

function initialCustomTheme(): string | null {
  const saved = localStorage.getItem(CUSTOM_THEME_KEY)
  return saved && saved.trim() ? saved : null
}

/** 默认不恢复标签页：只重开上次的文档，避免标签像记事本一样一直积压 */
function initialRestoreTabs(): boolean {
  return localStorage.getItem(RESTORE_TABS_KEY) === '1'
}

function initialViewMode(): ViewMode {
  const saved = localStorage.getItem(VIEW_MODE_KEY)
  if (saved === 'ir' || saved === 'wysiwyg' || saved === 'split') return saved
  // 旧版本值迁移：阅读/单栏编辑统一落到即时渲染
  if (saved === 'read' || saved === 'edit') return 'ir'
  return 'ir'
}

function initialImageSaveMode(): ImageSaveMode {
  const saved = localStorage.getItem(IMAGE_SAVE_KEY)
  if (saved === 'assets' || saved === 'ask') return saved
  return 'doc'
}

const AUTO_SAVE_KEY = 'mdv.autosave'

function initialAutoSaveMinutes(): number {
  return normalizeAutoSaveMinutes(localStorage.getItem(AUTO_SAVE_KEY))
}

function applyFile(
  get: GetState,
  set: SetState,
  data: FileOpenResult,
  options?: { replaceCurrent?: boolean }
): void {
  const recentFiles = pushRecent(get().recentFiles, { path: data.file.path, time: Date.now() })
  saveRecentFiles(recentFiles)
  // 独立窗口不写"上次的工作区"：主窗口的工作区才是启动时要自动打开的那个
  if (!detachedWindow) saveWorkspace(data.workspaceRoot)
  if (!detachedWindow) saveLastFile(data.file.path)
  const existingTabs = get().tabs
  // 已打开的文档保持原位；默认追加到末尾，replaceCurrent 时替换当前文档所在的标签
  const nextTabs = nextTabsAfterOpen(
    existingTabs,
    get().file?.path ?? null,
    data.file.path,
    options?.replaceCurrent === true
  )
  if (!detachedWindow) saveTabs(nextTabs)
  const previousRoot = get().workspaceRoot
  const workspaceChanged =
    !previousRoot || !samePath(previousRoot, data.workspaceRoot)
  // 编辑器内部是 LF：磁盘上是 CRLF 时先归一化，避免一打开就被当成"有改动"
  const content = normalizeNewlines(data.file.content)
  set({
    file: { ...data.file, content },
    workspaceRoot: data.workspaceRoot,
    recentFiles,
    tabs: nextTabs,
    loading: false,
    savedContent: content,
    dirty: false,
    outline: [],
    activeId: null,
    // 工作区变了，旧的搜索结果不再适用
    ...(workspaceChanged ? { searchResults: null, searchError: null, pendingJump: null } : {})
  })
}

function applyWorkspaceRoot(get: GetState, set: SetState, root: string): void {
  const recentWorkspaces = pushRecent(get().recentWorkspaces, { path: root, time: Date.now() })
  saveRecentWorkspaces(recentWorkspaces)
  // 独立窗口的工作区是临时的，不覆盖主窗口记下的那个
  if (!detachedWindow) saveWorkspace(root)
  const current = get()
  // 当前文件不再属于新工作区时清空预览
  const keepFile = current.file !== null && isPathInside(root, current.file.path)
  if (!keepFile && !detachedWindow) saveLastFile(null)
  const nextTabs = current.tabs.filter((tab) => isPathInside(root, tab))
  if (keepFile && current.file && !nextTabs.some((tab) => samePath(tab, current.file!.path))) {
    nextTabs.push(current.file.path)
  }
  if (!detachedWindow) saveTabs(nextTabs)
  set({
    workspaceRoot: root,
    recentWorkspaces,
    loading: false,
    tabs: nextTabs,
    file: keepFile ? current.file : null,
    savedContent: keepFile ? current.savedContent : null,
    dirty: keepFile ? current.dirty : false,
    outline: keepFile ? current.outline : [],
    activeId: keepFile ? current.activeId : null,
    searchResults: null,
    searchError: null,
    pendingJump: null
  })
}

export const useAppStore = create<AppState>((set, get) => ({
  file: null,
  workspaceRoot: null,
  loading: false,
  error: null,
  theme: initialTheme(),
  preset: initialPreset(),
  customTheme: initialCustomTheme(),
  customThemeCss: '',
  viewMode: initialViewMode(),
  imageSaveMode: initialImageSaveMode(),
  autoSaveMinutes: initialAutoSaveMinutes(),
  dirty: false,
  savedContent: null,
  saving: false,
  outline: [],
  activeId: null,
  recentFiles: [],
  recentWorkspaces: [],
  tabs: detachedWindow || !initialRestoreTabs() ? [] : loadTabs(),
  restoreTabs: initialRestoreTabs(),
  searchQuery: '',
  searchResults: null,
  searching: false,
  searchError: null,
  pendingJump: null,

  async bootstrap() {
    // 不恢复标签页时把上次的列表清掉，免得以后打开恢复开关时突然冒出一堆积压标签
    if (!detachedWindow && !get().restoreTabs) saveTabs([])
    // 先取上次打开的文档：恢复工作区时会清空 lastFile（此刻还没有当前文档）
    const last = loadLastFile()
    set({ recentFiles: loadRecentFiles(), recentWorkspaces: loadRecentWorkspaces() })

    // 启动参数带了文件（双击 .md / 文件关联，或进程重启后补发的启动文件）：
    // 直接在当前窗口打开它，不要走「区外文件 → 另开窗口」那条路。
    // 上次的工作区如果还包含这个文件就沿用（子树还看得到）；不包含就换成文件所在目录。
    const startupPath = await window.api.takeStartupFile()
    if (startupPath) {
      const savedRoot = !detachedWindow ? loadWorkspace() : null
      if (savedRoot && isPathInside(savedRoot, startupPath)) {
        const restored = await window.api.openWorkspace(savedRoot)
        if (restored.ok) set({ workspaceRoot: restored.data })
        else saveWorkspace(null)
      }
      await get().openPath(startupPath)
      return
    }

    // 主进程是工作区根的唯一权威；持久化值只在主进程为空时用于恢复
    const current = await window.api.getWorkspace()
    if (!current.ok) {
      set({ error: current.error })
    } else if (current.data) {
      set({ workspaceRoot: current.data })
    } else if (!detachedWindow) {
      const saved = loadWorkspace()
      if (saved) {
        const result = await window.api.openWorkspace(saved)
        if (result.ok) {
          set({ workspaceRoot: result.data })
        } else {
          saveWorkspace(null)
          if (result.code !== 'ENOENT' && result.code !== 'ENOTDIR') set({ error: result.error })
        }
      }
    }

    // 独立窗口通过查询参数指定要打开的文档，不做会话恢复
    const queryFile = new URLSearchParams(window.location.search).get('file')
    if (queryFile) {
      await get().openPath(queryFile)
      return
    }
    // 会话恢复：重开上次的文档（仅限仍在工作区内）
    if (!last) return
    const root = get().workspaceRoot
    if (!root || !isPathInside(root, last)) {
      saveLastFile(null)
      return
    }
    const result = await window.api.openPath(last)
    if (result.ok) applyFile(get, set, result.data)
    else saveLastFile(null)
  },

  async openDialog() {
    return enqueue(async () => {
      if (!(await confirmLoseChanges(get))) return
      set({ loading: true, error: null })
      const result = await window.api.openFileDialog()
      if (!result.ok) {
        // 区外文件主进程已改在新窗口打开，这里不算错误
        if (result.code === 'EEXTERNAL') {
          set({ loading: false })
          return
        }
        set({ loading: false, error: result.error })
        return
      }
      if (!result.data) {
        set({ loading: false })
        return
      }
      applyFile(get, set, result.data)
    })
  },

  async openPath(path) {
    return enqueue(async () => {
      if (!(await confirmLoseChanges(get))) return
      set({ loading: true, error: null })
      const result = await window.api.openPath(path)
      if (!result.ok) {
        if (result.code === 'EEXTERNAL') {
          set({ loading: false })
          return
        }
        if (result.code === 'ENOENT' || result.code === 'ENOTDIR') {
          const recentFiles = pruneRecent(get().recentFiles, path)
          saveRecentFiles(recentFiles)
          const tabs = get().tabs.filter((tab) => !samePath(tab, path))
          if (!detachedWindow) saveTabs(tabs)
          set({ loading: false, error: result.error, recentFiles, tabs })
        } else {
          set({ loading: false, error: result.error })
        }
        return
      }
      applyFile(get, set, result.data)
    })
  },

  async openPathInCurrentTab(path) {
    return enqueue(async () => {
      if (!(await confirmLoseChanges(get))) return
      set({ loading: true, error: null })
      const result = await window.api.openPath(path)
      if (!result.ok) {
        if (result.code === 'EEXTERNAL') {
          set({ loading: false })
          return
        }
        if (result.code === 'ENOENT' || result.code === 'ENOTDIR') {
          const recentFiles = pruneRecent(get().recentFiles, path)
          saveRecentFiles(recentFiles)
          const tabs = get().tabs.filter((tab) => !samePath(tab, path))
          if (!detachedWindow) saveTabs(tabs)
          set({ loading: false, error: result.error, recentFiles, tabs })
        } else {
          set({ loading: false, error: result.error })
        }
        return
      }
      applyFile(get, set, result.data, { replaceCurrent: true })
    })
  },

  async switchTab(path) {
    const current = get().file
    if (current && samePath(current.path, path)) return
    return get().openPath(path)
  },

  async closeTab(path) {
    const current = get().file
    const isActive = current !== null && samePath(current.path, path)
    if (isActive && !(await confirmLoseChanges(get))) return
    // 放弃修改后直接切换，不再二次询问
    if (isActive && get().dirty) set({ dirty: false })
    const remaining = get().tabs.filter((tab) => !samePath(tab, path))
    if (!detachedWindow) saveTabs(remaining)
    set({ tabs: remaining })
    if (!isActive) return
    const next = remaining[remaining.length - 1]
    if (next) {
      void get().openPath(next)
      return
    }
    if (!detachedWindow) saveLastFile(null)
    set({
      file: null,
      savedContent: null,
      dirty: false,
      saving: false,
      outline: [],
      activeId: null,
      pendingJump: null
    })
    window.api.setDirty(false)
  },

  async closeOtherTabs(path) {
    const current = get().file
    if (!current || !samePath(current.path, path)) {
      if (!(await confirmLoseChanges(get))) return
      const result = await window.api.openPath(path)
      if (!result.ok) {
        if (result.code === 'EEXTERNAL') return
        set({ error: result.error })
        return
      }
      applyFile(get, set, result.data)
    }
    const keep = keepOnlyTab(get().tabs, path)
    if (!detachedWindow) {
      saveTabs(keep)
      saveLastFile(path)
    }
    set({ tabs: keep })
  },

  async closeTabsToRight(path) {
    const current = get().file
    const keep = keepTabsUpTo(get().tabs, path)
    const activeKept = current !== null && keep.some((tab) => samePath(tab, current.path))
    if (!activeKept && !(await confirmLoseChanges(get))) return
    if (!detachedWindow) saveTabs(keep)
    set({ tabs: keep })
    if (activeKept) return
    const next = keep[keep.length - 1]
    if (next) void get().openPath(next)
  },

  async closeAllTabs() {
    if (!(await confirmLoseChanges(get))) return
    if (!detachedWindow) {
      saveTabs([])
      saveLastFile(null)
    }
    set({
      tabs: [],
      file: null,
      savedContent: null,
      dirty: false,
      saving: false,
      outline: [],
      activeId: null,
      pendingJump: null
    })
    window.api.setDirty(false)
  },

  setRestoreTabs(value) {
    localStorage.setItem(RESTORE_TABS_KEY, value ? '1' : '0')
    set({ restoreTabs: value })
  },

  async openWorkspaceDialog() {
    return enqueue(async () => {
      if (!(await confirmLoseChanges(get))) return
      set({ loading: true, error: null })
      const result = await window.api.openWorkspaceDialog()
      if (!result.ok) {
        set({ loading: false, error: result.error })
        return
      }
      if (!result.data) {
        set({ loading: false })
        return
      }
      applyWorkspaceRoot(get, set, result.data)
    })
  },

  async openWorkspace(path) {
    return enqueue(async () => {
      if (!(await confirmLoseChanges(get))) return
      set({ loading: true, error: null })
      const result = await window.api.openWorkspace(path)
      if (!result.ok) {
        if (result.code === 'ENOENT' || result.code === 'ENOTDIR') {
          const recentWorkspaces = pruneRecent(get().recentWorkspaces, path)
          saveRecentWorkspaces(recentWorkspaces)
          set({ loading: false, error: result.error, recentWorkspaces })
        } else {
          set({ loading: false, error: result.error })
        }
        return
      }
      applyWorkspaceRoot(get, set, result.data)
    })
  },

  async openRecentFile(path) {
    await get().openPath(path)
  },

  async openRecentWorkspace(path) {
    await get().openWorkspace(path)
  },

  toggleTheme() {
    set((state) => {
      const theme: ColorScheme = state.theme === 'dark' ? 'light' : 'dark'
      localStorage.setItem(THEME_KEY, theme)
      return { theme }
    })
  },

  setTheme(theme) {
    localStorage.setItem(THEME_KEY, theme)
    set({ theme })
  },

  setPreset(preset) {
    localStorage.setItem(PRESET_KEY, preset)
    set({ preset })
  },

  async setCustomTheme(name) {
    if (name) localStorage.setItem(CUSTOM_THEME_KEY, name)
    else localStorage.removeItem(CUSTOM_THEME_KEY)
    if (!name) {
      set({ customTheme: null, customThemeCss: '' })
      return
    }
    set({ customTheme: name })
    const css = await window.api.readTheme(name)
    // 读取期间用户可能又换了主题，别用旧结果覆盖新选择
    if (get().customTheme !== name) return
    if (css === null) {
      set({ customThemeCss: '', error: `主题「${name}」读取失败，可能已被删除或改名` })
      return
    }
    set({ customThemeCss: css })
    // 上一次读取失败的提示自动收掉
    if (get().error?.startsWith('主题「')) set({ error: null })
  },

  async reloadCustomTheme() {
    const name = get().customTheme
    if (!name) return
    const css = await window.api.readTheme(name)
    if (get().customTheme !== name) return
    // 上一次读取失败的提示自动收掉，别让用户手动关
    const clearStaleThemeError = (): void => {
      if (get().error?.startsWith('主题「')) set({ error: null })
    }
    if (css === null) {
      set({ customThemeCss: '', error: `主题「${name}」读取失败，可能已被删除或改名` })
      return
    }
    set({ customThemeCss: css })
    clearStaleThemeError()
  },

  setViewMode(mode) {
    localStorage.setItem(VIEW_MODE_KEY, mode)
    set({ viewMode: mode })
  },

  setImageSaveMode(mode) {
    localStorage.setItem(IMAGE_SAVE_KEY, mode)
    set({ imageSaveMode: mode })
  },

  setAutoSaveMinutes(minutes) {
    const value = normalizeAutoSaveMinutes(minutes)
    localStorage.setItem(AUTO_SAVE_KEY, String(value))
    set({ autoSaveMinutes: value })
  },

  setContent(content) {
    const { file, savedContent } = get()
    if (!file) return
    // 编辑器里是 LF，磁盘上可能是 CRLF：只差换行符不算改动
    const dirty = isContentDirty(content, savedContent)
    set({ file: { ...file, content }, dirty })
  },

  async save(content, options) {
    const state = get()
    const file = state.file
    if (!file || state.saving) return false
    set({ saving: true })
    const meta = { encoding: file.encoding, hasBOM: file.hasBOM, lineEnding: file.lineEnding }
    let result = await window.api.saveFile(file.path, content, meta, file.mtime)
    if (!result.ok && result.code === 'ECONFLICT') {
      // 自动保存等后台场景不做交互：跳过本次保存，把冲突交给用户处理
      if (options?.silent) {
        set({ saving: false, error: '文件已在外部修改，自动保存已跳过' })
        return false
      }
      const overwrite = await window.api.confirmOverwrite()
      if (!overwrite) {
        set({ saving: false })
        return false
      }
      const snapshot = await window.api.readFileSnapshot(file.path)
      result = await window.api.saveFile(
        file.path,
        content,
        meta,
        snapshot.ok ? snapshot.data.mtime : undefined
      )
    }
    if (!result.ok) {
      set({ saving: false, error: result.error })
      return false
    }
    const saved = result.data
    set({
      file: { ...saved, content: normalizeNewlines(content) },
      savedContent: normalizeNewlines(content),
      dirty: false,
      saving: false
    })
    return true
  },

  async reloadFromDisk() {
    const file = get().file
    if (!file) return
    const result = await window.api.readFileSnapshot(file.path)
    if (!result.ok) {
      set({ error: result.error })
      return
    }
    set({
      file: { ...result.data, content: normalizeNewlines(result.data.content) },
      savedContent: normalizeNewlines(result.data.content),
      dirty: false
    })
  },

  /** 用户选择「保留本地」：接受磁盘当前版本，仅同步 mtime，避免后续保存一直撞冲突 */
  async adoptDiskMtime() {
    const file = get().file
    if (!file) return
    const result = await window.api.readFileSnapshot(file.path)
    if (!result.ok) return
    const current = get().file
    if (!current || !samePath(current.path, file.path)) return
    set({ file: { ...current, mtime: result.data.mtime } })
  },

  setOutline(outline) {
    set({ outline })
  },

  closeFile() {
    const current = get().file
    const remaining = current
      ? get().tabs.filter((tab) => !samePath(tab, current.path))
      : get().tabs
    if (!detachedWindow) {
      saveTabs(remaining)
      saveLastFile(null)
    }
    set({
      file: null,
      savedContent: null,
      dirty: false,
      saving: false,
      outline: [],
      activeId: null,
      pendingJump: null,
      tabs: remaining
    })
    window.api.setDirty(false)
    const next = remaining[remaining.length - 1]
    if (next) void get().openPath(next)
  },

  setError(message) {
    set({ error: message })
  },

  setActiveId(id) {
    set({ activeId: id })
  },

  setSearchQuery(query) {
    set({ searchQuery: query })
  },

  async runSearch() {
    const query = get().searchQuery.trim()
    if (!query) {
      searchToken++
      set({ searchResults: null, searching: false, searchError: null })
      return
    }
    if (!get().workspaceRoot) {
      set({ searchResults: null, searching: false, searchError: '尚未打开工作区' })
      return
    }
    const token = ++searchToken
    set({ searching: true, searchError: null })
    const result = await window.api.searchWorkspace(query)
    if (token !== searchToken) return
    if (!result.ok) {
      set({ searching: false, searchResults: null, searchError: result.error })
      return
    }
    set({ searching: false, searchResults: result.data, searchError: null })
  },

  async openSearchResult(path, match) {
    const current = get().file
    if (!current || !samePath(current.path, path)) await get().openPathInCurrentTab(path)
    const file = get().file
    if (!file || !samePath(file.path, path)) return
    set({
      pendingJump: {
        path: file.path,
        line: match.line,
        column: match.column,
        length: match.length,
        nonce: Date.now() + Math.random()
      }
    })
  },

  clearJump(nonce) {
    if (get().pendingJump?.nonce === nonce) set({ pendingJump: null })
  },

  clearError() {
    set({ error: null })
  }
}))
