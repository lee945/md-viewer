import { Menu } from 'electron'
import type {
  ColorScheme,
  ImageSaveMode,
  PrefsState,
  ReadingSettings,
  ViewMode
} from '../shared/types'
import {
  CONTENT_WIDTH_OPTIONS,
  FONT_FAMILY_OPTIONS,
  FONT_SIZE_OPTIONS,
  LINE_HEIGHT_OPTIONS
} from '../shared/reading'
import { PRESET_OPTIONS, type ThemePreset } from '../shared/themes'

interface MenuHandlers {
  openFile(): void
  openFolder(): void
  saveFile(): void
  insertTable(): void
  exportHtml(): void
  exportPdf(): void
  setReading(patch: Partial<ReadingSettings>): void
  setTheme(theme: ColorScheme): void
  setPreset(preset: ThemePreset): void
  /** 选自定义主题；null 表示回到内置配色 */
  setCustomTheme(name: string | null): void
  openThemesFolder(): void
  reloadThemes(): void
  setViewMode(mode: ViewMode): void
  setImageSaveMode(mode: ImageSaveMode): void
  setAutoSave(minutes: number): void
  setRestoreTabs(value: boolean): void
  closeAllTabs(): void
  prefs: PrefsState
  /** themes 目录里现有的自定义主题名 */
  customThemes: string[]
}

const VIEW_MODE_OPTIONS: { value: ViewMode; label: string; accelerator: string }[] = [
  { value: 'ir', label: '即时渲染', accelerator: 'CmdOrCtrl+1' },
  { value: 'wysiwyg', label: '所见即所得', accelerator: 'CmdOrCtrl+2' },
  { value: 'split', label: '分屏预览', accelerator: 'CmdOrCtrl+3' }
]

const IMAGE_SAVE_OPTIONS: { value: ImageSaveMode; label: string }[] = [
  { value: 'doc', label: '文档同名文件夹（note）' },
  { value: 'assets', label: 'assets 文件夹' },
  { value: 'ask', label: '每次询问' }
]

const AUTO_SAVE_OPTIONS: { value: number; label: string }[] = [
  { value: 0, label: '关闭' },
  { value: 1, label: '每 1 分钟' },
  { value: 5, label: '每 5 分钟' },
  { value: 10, label: '每 10 分钟' }
]

export function buildMenu(handlers: MenuHandlers): void {
  const isDev = Boolean(process.env['ELECTRON_RENDERER_URL'])
  const { reading, theme, preset, viewMode, imageSaveMode, autoSaveMinutes, customTheme, restoreTabs } =
    handlers.prefs
  const customThemes = handlers.customThemes

  const template: Electron.MenuItemConstructorOptions[] = [
    {
      label: '文件',
      submenu: [
        { label: '打开文件…', accelerator: 'CmdOrCtrl+O', click: handlers.openFile },
        {
          label: '打开文件夹…',
          accelerator: 'CmdOrCtrl+Shift+O',
          click: handlers.openFolder
        },
        { type: 'separator' },
        { label: '保存', accelerator: 'CmdOrCtrl+S', click: handlers.saveFile },
        {
          label: '导出',
          submenu: [
            { label: '导出 HTML…', accelerator: 'CmdOrCtrl+Shift+E', click: handlers.exportHtml },
            { label: '导出 PDF…', click: handlers.exportPdf }
          ]
        },
        { type: 'separator' },
        {
          label: '启动时恢复标签页',
          type: 'checkbox',
          checked: restoreTabs,
          click: (item) => handlers.setRestoreTabs(item.checked)
        },
        { label: '关闭全部标签页', click: handlers.closeAllTabs },
        { type: 'separator' },
        { role: 'quit', label: '退出' }
      ]
    },
    {
      label: '编辑',
      submenu: [
        { role: 'undo', label: '撤销' },
        { role: 'redo', label: '重做' },
        { type: 'separator' },
        { role: 'cut', label: '剪切' },
        { role: 'copy', label: '复制' },
        { role: 'paste', label: '粘贴' },
        { role: 'selectAll', label: '全选' },
        { type: 'separator' },
        {
          id: 'insert-table',
          label: '插入表格…',
          accelerator: 'CmdOrCtrl+Shift+T',
          click: handlers.insertTable
        },
        { type: 'separator' },
        {
          label: '图片保存位置',
          submenu: IMAGE_SAVE_OPTIONS.map((option) => ({
            label: option.label,
            type: 'radio',
            checked: imageSaveMode === option.value,
            click: () => handlers.setImageSaveMode(option.value)
          }))
        },
        {
          label: '自动保存',
          submenu: AUTO_SAVE_OPTIONS.map((option) => ({
            label: option.label,
            type: 'radio',
            checked: autoSaveMinutes === option.value,
            click: () => handlers.setAutoSave(option.value)
          }))
        }
      ]
    },
    {
      label: '视图',
      submenu: [
        {
          label: '显示模式',
          submenu: VIEW_MODE_OPTIONS.map((option) => ({
            label: option.label,
            type: 'radio',
            accelerator: option.accelerator,
            checked: viewMode === option.value,
            click: () => handlers.setViewMode(option.value)
          }))
        },
        { type: 'separator' },
        {
          label: '阅读设置',
          submenu: [
            {
              label: '字号',
              submenu: FONT_SIZE_OPTIONS.map((size) => ({
                label: String(size),
                type: 'radio',
                checked: reading.fontSize === size,
                click: () => handlers.setReading({ fontSize: size })
              }))
            },
            {
              label: '字体',
              submenu: FONT_FAMILY_OPTIONS.map((option) => ({
                label: option.label,
                type: 'radio',
                checked: reading.fontFamily === option.value,
                click: () => handlers.setReading({ fontFamily: option.value })
              }))
            },
            {
              label: '行距',
              submenu: LINE_HEIGHT_OPTIONS.map((option) => ({
                label: option.label,
                type: 'radio',
                checked: reading.lineHeight === option.value,
                click: () => handlers.setReading({ lineHeight: option.value })
              }))
            },
            {
              label: '宽度',
              submenu: CONTENT_WIDTH_OPTIONS.map((option) => ({
                label: option.label,
                type: 'radio',
                checked: reading.contentWidth === option.value,
                click: () => handlers.setReading({ contentWidth: option.value })
              }))
            },
            { type: 'separator' },
            {
              label: '代码块行号',
              type: 'checkbox',
              checked: reading.codeLineNumbers,
              click: (item) => handlers.setReading({ codeLineNumbers: item.checked })
            }
          ]
        },
        {
          label: '主题',
          submenu: [
            {
              label: '风格',
              submenu: PRESET_OPTIONS.map((option) => ({
                label: option.label,
                type: 'radio',
                checked: preset === option.value,
                click: () => handlers.setPreset(option.value)
              }))
            },
            { type: 'separator' },
            {
              label: '深色',
              type: 'radio',
              checked: theme === 'dark',
              click: () => handlers.setTheme('dark')
            },
            {
              label: '浅色',
              type: 'radio',
              checked: theme === 'light',
              click: () => handlers.setTheme('light')
            },
            { type: 'separator' },
            {
              label: '自定义主题',
              submenu: [
                {
                  label: '不使用（只按内置配色）',
                  type: 'radio',
                  checked: customTheme === null,
                  click: () => handlers.setCustomTheme(null)
                },
                ...(customThemes.length > 0
                  ? ([
                      { type: 'separator' },
                      ...customThemes.map((name) => ({
                        label: name,
                        type: 'radio' as const,
                        checked: customTheme === name,
                        click: () => handlers.setCustomTheme(name)
                      }))
                    ] as Electron.MenuItemConstructorOptions[])
                  : ([
                      { type: 'separator' },
                      { label: '（themes 目录里还没有 css 文件）', enabled: false }
                    ] as Electron.MenuItemConstructorOptions[])),
                { type: 'separator' },
                { label: '打开主题文件夹…', click: handlers.openThemesFolder },
                { label: '重新扫描主题', click: handlers.reloadThemes }
              ]
            }
          ]
        },
        { type: 'separator' },
        { role: 'reload', label: '重新加载' },
        { role: 'forceReload', label: '强制重新加载' },
        ...(isDev
          ? ([{ role: 'toggleDevTools', label: '开发者工具' }, { type: 'separator' }] as Electron.MenuItemConstructorOptions[])
          : []),
        { role: 'resetZoom', label: '实际大小' },
        { role: 'zoomIn', label: '放大' },
        { role: 'zoomOut', label: '缩小' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: '全屏' }
      ]
    }
  ]

  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}
