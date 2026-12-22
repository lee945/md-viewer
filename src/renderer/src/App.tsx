import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { EditorView } from '@codemirror/view'
import { useAppStore, registerContentGetter } from './stores/app.store'
import { useReadingStore } from './stores/reading.store'
import { samePath } from './stores/persist'
import Sidebar from './components/Sidebar'
import OutlinePanel from './components/OutlinePanel'
import TabBar from './components/TabBar'
import StatusBar from './components/StatusBar'
import Preview from './components/Preview'
import SplitLayout from './components/SplitLayout'
import Welcome from './components/Welcome'
import TableGridDialog from './components/TableGridDialog'
import ImageViewer from './components/ImageViewer'
import ImageMenu from './components/ImageMenu'
import EditorPane from './editor/EditorPane'
import {
  installImageActions,
  registerEditorImageGetter,
  registerImageDoc
} from './image/actions'
import { imageAtSelection } from './editor/image-at'
import { useImageStore } from './stores/image.store'
import { insertTable } from './editor/table-insert'
import { renderMarkdown } from '@renderer/markdown/render'
import { buildStandaloneHtml, inlineExportImages, inlineKatexCss, renderMermaidForExport } from './export/exportDoc'
import { FONT_STACKS } from '@shared/reading'
import { shouldAutoSave } from './editor/autosave'
import {
  DRAFT_WRITE_DELAY_MS,
  formatDraftTime,
  sameDraftContent,
  shouldOfferRecovery
} from './stores/drafts'
import { paletteToVars, themeVarsCss, THEMES } from '@shared/themes'
import { normalizeNewlines } from '@shared/text'

/** 复用同一个 <style> 元素，避免每次主题变化都往 head 里堆节点 */
function ensureStyle(id: string): HTMLStyleElement {
  const found = document.getElementById(id)
  if (found instanceof HTMLStyleElement) return found
  const style = document.createElement('style')
  style.id = id
  document.head.appendChild(style)
  return style
}

export default function App() {
  const file = useAppStore((s) => s.file)
  const workspaceRoot = useAppStore((s) => s.workspaceRoot)
  const theme = useAppStore((s) => s.theme)
  const preset = useAppStore((s) => s.preset)
  const viewMode = useAppStore((s) => s.viewMode)
  const imageSaveMode = useAppStore((s) => s.imageSaveMode)
  const autoSaveMinutes = useAppStore((s) => s.autoSaveMinutes)
  const dirty = useAppStore((s) => s.dirty)
  const error = useAppStore((s) => s.error)
  const clearError = useAppStore((s) => s.clearError)
  const openDialog = useAppStore((s) => s.openDialog)
  const openPath = useAppStore((s) => s.openPath)
  const openWorkspaceDialog = useAppStore((s) => s.openWorkspaceDialog)
  const reloadFromDisk = useAppStore((s) => s.reloadFromDisk)
  const adoptDiskMtime = useAppStore((s) => s.adoptDiskMtime)
  const bootstrap = useAppStore((s) => s.bootstrap)
  const reading = useReadingStore((s) => s.settings)
  const customThemeCss = useAppStore((s) => s.customThemeCss)
  const customTheme = useAppStore((s) => s.customTheme)
  const restoreTabs = useAppStore((s) => s.restoreTabs)
  const notice = useImageStore((s) => s.notice)
  const [external, setExternal] = useState<{ path: string; deleted: boolean } | null>(null)
  const [grid, setGrid] = useState<{ x: number; y: number } | null>(null)
  const editorViewRef = useRef<EditorView | null>(null)

  const handleEditorReady = useCallback((view: EditorView | null) => {
    editorViewRef.current = view
  }, [editorViewRef])

  const getEditorView = useCallback(() => editorViewRef.current, [editorViewRef])

  const saveNow = useCallback(async (doc?: string) => {
    const state = useAppStore.getState()
    if (!state.file) return false
    const path = state.file.path
    const content = doc ?? editorViewRef.current?.state.doc.toString() ?? state.file.content
    const ok = await state.save(content)
    // 落盘成功：草稿已经没用了
    if (ok) void window.api.clearDraft(path)
    return ok
  }, [])

  /** 自动保存用：静默保存，冲突时不弹对话框 */
  const autoSaveNow = useCallback(async () => {
    const state = useAppStore.getState()
    if (!state.file) return false
    const path = state.file.path
    const content = editorViewRef.current?.state.doc.toString() ?? state.file.content
    const ok = await state.save(content, { silent: true })
    if (ok) void window.api.clearDraft(path)
    return ok
  }, [])

  /**
   * 建表弹层：锚在光标下方；没有光标坐标（滚动出视口等）时退到编辑区左上角。
   */
  const openTableGrid = useCallback(() => {
    const state = useAppStore.getState()
    const view = editorViewRef.current
    if (!state.file || !view) {
      state.setError('先打开一个文档再插入表格')
      return
    }
    const coords = view.coordsAtPos(view.state.selection.main.head)
    const rect = view.dom.getBoundingClientRect()
    setGrid(
      coords
        ? { x: coords.left, y: coords.bottom + 6 }
        : { x: rect.left + 48, y: rect.top + 72 }
    )
  }, [])

  const pickTable = useCallback((rows: number, cols: number) => {
    setGrid(null)
    const view = editorViewRef.current
    if (!view) return
    insertTable(view, rows, cols, useAppStore.getState().viewMode === 'split')
  }, [])

  // 自动保存：定时静默保存；文件被外部改动或正在保存时跳过，把决定权留给用户
  const externalRef = useRef(external)
  externalRef.current = external
  useEffect(() => {
    if (autoSaveMinutes <= 0) return
    const timer = window.setInterval(() => {
      const state = useAppStore.getState()
      if (
        !shouldAutoSave({
          dirty: state.dirty,
          saving: state.saving,
          hasFile: state.file !== null,
          externalChanged: externalRef.current !== null
        })
      ) {
        return
      }
      void autoSaveNow()
    }, autoSaveMinutes * 60_000)
    return () => window.clearInterval(timer)
  }, [autoSaveMinutes, autoSaveNow])

  // 未保存草稿：有改动时定期把内容写到应用数据目录，崩溃后可恢复
  const draftTimerRef = useRef(0)
  const draftRef = useRef<{ path: string; savedAt: number } | null>(null)
  const [draft, setDraft] = useState<{ content: string; savedAt: number } | null>(null)
  useEffect(() => {
    const path = file?.path ?? null
    if (draftTimerRef.current) window.clearTimeout(draftTimerRef.current)
    if (!path || !dirty) return
    draftTimerRef.current = window.setTimeout(() => {
      draftTimerRef.current = 0
      const state = useAppStore.getState()
      const current = state.file
      if (!current || current.path !== path || !state.dirty) return
      const content = editorViewRef.current?.state.doc.toString() ?? current.content
      void window.api.writeDraft(path, content).then((result) => {
        if (result.ok) draftRef.current = { path, savedAt: Date.now() }
      })
    }, DRAFT_WRITE_DELAY_MS)
    return () => {
      if (draftTimerRef.current) window.clearTimeout(draftTimerRef.current)
    }
  }, [file?.path, dirty, file?.content])

  // 启动时检查有没有上次没保存下来的草稿
  useEffect(() => {
    if (!file) return
    let cancelled = false
    void window.api.listDrafts().then(async (result) => {
      if (cancelled || !result.ok) return
      const current = useAppStore.getState().file
      if (!current) return
      const hit = result.data.find((item) => shouldOfferRecovery(item, current.path))
      if (!hit) return
      const read = await window.api.readDraft(hit.key)
      if (cancelled || !read.ok || !read.data) return
      // 草稿与磁盘内容一致说明没有未保存内容，直接清掉
      if (sameDraftContent(read.data.content, current.content)) {
        void window.api.clearDraft(current.path)
        return
      }
      setDraft({ content: read.data.content, savedAt: read.data.savedAt })
    })
    return () => {
      cancelled = true
    }
    // 只在切换到新文件时检查一次
  }, [file?.path])

  const exportAs = useCallback(async (format: 'html' | 'pdf') => {
    const state = useAppStore.getState()
    const file = state.file
    if (!file) {
      state.setError('没有可导出的文档')
      return
    }
    const source = editorViewRef.current?.state.doc.toString() ?? file.content
    // PDF 固定白色纸张 + 浅色配色，避免深色主题把整页铺黑
    const exportScheme = format === 'pdf' ? 'light' : state.theme
    try {
      const body = await renderMarkdown(source, {
        docPath: file.path,
        preset: state.preset,
        scheme: exportScheme
      })
      const inlined = await inlineExportImages(body)
      const withMermaid = await renderMermaidForExport(inlined, exportScheme)
      const extraCss = await inlineKatexCss()
      const title = file.path.split(/[\\/]/).pop() ?? 'document'
      const html = buildStandaloneHtml({
        bodyHtml: withMermaid,
        title,
        preset: state.preset,
        scheme: exportScheme,
        whitePage: format === 'pdf',
        extraCss,
        customCss: state.customThemeCss,
        codeLineNumbers: useReadingStore.getState().settings.codeLineNumbers
      })
      const base = file.path.replace(/\.[^./\\]+$/, '')
      const target = `${base}.${format}`
      const result =
        format === 'html'
          ? await window.api.exportHtml(target, html)
          : await window.api.exportPdf(target, html)
      if (!result.ok) state.setError(result.error)
    } catch (error) {
      state.setError(error instanceof Error ? error.message : String(error))
    }
  }, [])

  /**
   * 主题变量统一走样式表注入（而不是行内样式）：
   * 行内样式优先级最高，自定义主题的 `:root { --bg: … }` 就盖不掉了。
   */
  useLayoutEffect(() => {
    const vars: Record<string, string> = {
      ...paletteToVars(THEMES[preset].scheme[theme]),
      '--reading-font-size': `${reading.fontSize}px`,
      '--reading-font-family': FONT_STACKS[reading.fontFamily],
      '--reading-line-height': String(reading.lineHeight),
      '--content-max-width': reading.contentWidth ? `${reading.contentWidth}px` : 'none'
    }
    ensureStyle('md-theme-vars').textContent = themeVarsCss(vars)
  }, [theme, preset, reading])

  useLayoutEffect(() => {
    const root = document.documentElement
    root.dataset['theme'] = theme
    root.dataset['themePreset'] = preset
    // 老版本把变量写在行内，清掉它，否则会盖住样式表里的值
    for (const name of Object.keys(paletteToVars(THEMES[preset].scheme[theme]))) {
      root.style.removeProperty(name)
    }
    for (const name of [
      '--reading-font-size',
      '--reading-font-family',
      '--reading-line-height',
      '--content-max-width'
    ]) {
      root.style.removeProperty(name)
    }
    window.api.setThemeSource(theme)
  }, [theme, preset])

  // 自定义主题：变量样式表之后再插一份，同优先级下后写的规则生效
  useLayoutEffect(() => {
    ensureStyle('md-custom-theme').textContent = customThemeCss
  }, [customThemeCss])

  // 启动时如果选着自定义主题，把 css 读进来
  useEffect(() => {
    void useAppStore.getState().reloadCustomTheme()
  }, [])

  useEffect(() => {
    window.api.syncPrefs({
      reading,
      theme,
      preset,
      viewMode,
      imageSaveMode,
      autoSaveMinutes,
      customTheme,
      restoreTabs
    })
  }, [reading, theme, preset, viewMode, imageSaveMode, autoSaveMinutes, customTheme, restoreTabs])

  useEffect(() => {
    window.api.setDirty(dirty)
  }, [dirty])

  useEffect(() => {
    registerContentGetter(() => editorViewRef.current?.state.doc.toString() ?? null)
    return () => registerContentGetter(null)
  }, [])

  // 图片：选中 + Ctrl+C 复制位图（跨预览与编辑器）
  useEffect(() => {
    registerImageDoc(() => {
      const state = useAppStore.getState()
      return state.file ? { path: state.file.path, content: state.file.content } : null
    })
    registerEditorImageGetter(() => {
      const view = editorViewRef.current
      const path = useAppStore.getState().file?.path ?? null
      return view && path ? imageAtSelection(view.state, path) : null
    })
    const uninstall = installImageActions()
    return () => {
      uninstall()
      registerEditorImageGetter(null)
    }
  }, [])

  useEffect(() => {
    const offReading = window.api.onMenuSetReading((patch) => {
      useReadingStore.getState().setReading(patch)
    })
    const offTheme = window.api.onMenuSetTheme((next) => {
      useAppStore.getState().setTheme(next)
    })
    const offPreset = window.api.onMenuSetPreset((next) => {
      useAppStore.getState().setPreset(next)
    })
    const offCustomTheme = window.api.onMenuSetCustomTheme((name) => {
      void useAppStore.getState().setCustomTheme(name)
    })
    const offRestoreTabs = window.api.onMenuSetRestoreTabs((value) => {
      useAppStore.getState().setRestoreTabs(value)
    })
    const offCloseAllTabs = window.api.onMenuCloseAllTabs(() => {
      void useAppStore.getState().closeAllTabs()
    })
    const offSave = window.api.onMenuSaveFile(() => {
      void saveNow()
    })
    const offInsertTable = window.api.onMenuInsertTable(() => {
      openTableGrid()
    })
    const offMode = window.api.onMenuSetViewMode((mode) => {
      useAppStore.getState().setViewMode(mode)
    })
    const offImageSave = window.api.onMenuSetImageSaveMode((mode) => {
      useAppStore.getState().setImageSaveMode(mode)
    })
    const offAutoSave = window.api.onMenuSetAutoSave((minutes) => {
      useAppStore.getState().setAutoSaveMinutes(minutes)
    })
    const offSaveClose = window.api.onRequestSaveAndClose(() => {
      void saveNow().then((ok) => {
        if (ok) window.api.closeConfirmed()
      })
    })
    return () => {
      offReading()
      offTheme()
      offPreset()
      offCustomTheme()
      offRestoreTabs()
      offCloseAllTabs()
      offSave()
      offMode()
      offImageSave()
      offAutoSave()
      offSaveClose()
      offInsertTable()
    }
  }, [saveNow, openTableGrid])

  useEffect(() => {
    const offHtml = window.api.onMenuExportHtml(() => {
      void exportAs('html')
    })
    const offPdf = window.api.onMenuExportPdf(() => {
      void exportAs('pdf')
    })
    return () => {
      offHtml()
      offPdf()
    }
  }, [exportAs])

  useEffect(() => {
    // 只在换文件时清掉外部修改提示：输入会替换 file 对象，用对象当依赖会把提示误清
    setExternal(null)
  }, [file?.path])

  useEffect(() => {
    const off = window.api.onFileChanged((path) => {
      void window.api.readFileSnapshot(path).then((result) => {
        const latest = useAppStore.getState().file
        if (!latest || !samePath(path, latest.path)) return
        if (!result.ok) {
          if (result.code === 'ENOENT') setExternal({ path, deleted: true })
          return
        }
        if (normalizeNewlines(result.data.content) !== normalizeNewlines(latest.content)) {
          setExternal({ path, deleted: false })
        }
      })
    })
    return off
  }, [])

  useEffect(() => {
    void bootstrap()
  }, [bootstrap])

  useEffect(() => {
    const offOpen = window.api.onOpenFileFromMain((path) => {
      void openPath(path)
    })
    const offMenu = window.api.onMenuOpenFile(() => {
      void openDialog()
    })
    const offFolder = window.api.onMenuOpenFolder(() => {
      void openWorkspaceDialog()
    })
    return () => {
      offOpen()
      offMenu()
      offFolder()
    }
  }, [openPath, openDialog, openWorkspaceDialog])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === 'o') {
        event.preventDefault()
        void openDialog()
        return
      }
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === 's') {
        event.preventDefault()
        void saveNow()
      }
    }
    const preventDefault = (event: DragEvent): void => {
      event.preventDefault()
    }
    const onDrop = (event: DragEvent): void => {
      // 编辑器内的图片拖拽已处理并阻止冒泡；其余情况按文件打开
      if (event.defaultPrevented) return
      event.preventDefault()
      const dropped = event.dataTransfer?.files?.[0]
      if (!dropped) return
      const path = window.api.getPathForFile(dropped)
      if (path && /\.(md|markdown|mdown|mkd|txt)$/i.test(path)) void openPath(path)
    }

    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('dragover', preventDefault)
    window.addEventListener('drop', onDrop)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('dragover', preventDefault)
      window.removeEventListener('drop', onDrop)
    }
  }, [openDialog, openPath, saveNow])

  return (
    <div className="app">
      <div className="app-body">
        {file || workspaceRoot ? (
          <>
            <Sidebar />
            <div className="editor-column">
              <TabBar />
              {file ? (
                <SplitLayout
                  editor={
                    <EditorPane
                      onReady={handleEditorReady}
                      onContent={(doc) => useAppStore.getState().setContent(doc)}
                      onSave={(doc) => {
                        void saveNow(doc)
                      }}
                    />
                  }
                  preview={<Preview getEditorView={getEditorView} />}
                />
              ) : (
                <Welcome />
              )}
            </div>
            {file && <OutlinePanel />}
          </>
        ) : (
          <Welcome />
        )}
      </div>
      {draft && (
        <div className="external-banner draft-banner" role="status">
          <span>
            检测到未保存的草稿（{formatDraftTime(draft.savedAt)}保存），可能是上次异常退出留下的
          </span>
          <button
            type="button"
            onClick={() => {
              const content = draft.content
              setDraft(null)
              const state = useAppStore.getState()
              // 恢复成「有改动」的状态，让用户决定保存还是丢弃
              state.setContent(content)
            }}
          >
            恢复草稿
          </button>
          <button
            type="button"
            onClick={() => {
              const path = useAppStore.getState().file?.path
              setDraft(null)
              if (path) void window.api.clearDraft(path)
            }}
          >
            丢弃
          </button>
        </div>
      )}
      {grid && (
        <TableGridDialog anchor={grid} onPick={pickTable} onClose={() => setGrid(null)} />
      )}
      <ImageViewer />
      <ImageMenu />
      {notice && (
        <div className="toast-info" role="status">
          {notice}
        </div>
      )}
      <StatusBar />
      {external && (
        <div className="external-banner" role="status">
          <span>
            {external.deleted
              ? '文件已被删除或移动'
              : dirty
                ? '文件已在外部修改，本地有未保存的更改'
                : '文件已在外部修改'}
          </span>
          {!external.deleted && (
            <button
              type="button"
              onClick={() => {
                setExternal(null)
                void reloadFromDisk()
              }}
            >
              {dirty ? '重新加载（丢弃本地）' : '重新加载'}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setExternal(null)
              // 保留本地=接受磁盘现状，同步 mtime 后下次保存不再假装冲突
              if (dirty && !external.deleted) void adoptDiskMtime()
            }}
          >
            {dirty && !external.deleted ? '保留本地' : '忽略'}
          </button>
        </div>
      )}
      {error && (
        <div className="toast-error" role="alert">
          <span>{error}</span>
          <button type="button" onClick={clearError}>
            关闭
          </button>
        </div>
      )}
    </div>
  )
}
