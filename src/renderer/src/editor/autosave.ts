export interface AutoSaveState {
  /** 有未保存改动 */
  dirty: boolean
  /** 正在保存中 */
  saving: boolean
  /** 已打开文档 */
  hasFile: boolean
  /** 文件已被外部修改/删除（此时不能静默覆盖，交给用户处理冲突） */
  externalChanged: boolean
}

/** 是否应该执行一次定时自动保存：只保存干净可控的脏文档 */
export function shouldAutoSave(state: AutoSaveState): boolean {
  if (!state.hasFile) return false
  if (!state.dirty) return false
  if (state.saving) return false
  if (state.externalChanged) return false
  return true
}

/** 自动保存间隔校验：只允许预设档位，非法值回落到 5 分钟 */
export const AUTO_SAVE_VALUES = [0, 1, 5, 10] as const
export const DEFAULT_AUTO_SAVE_MINUTES = 5

export function normalizeAutoSaveMinutes(value: unknown): number {
  // Number(null) === 0 会被误判成「关闭」，这里显式排除空值
  if (value === null || value === undefined || value === '') return DEFAULT_AUTO_SAVE_MINUTES
  const minutes = Number(value)
  return (AUTO_SAVE_VALUES as readonly number[]).includes(minutes)
    ? minutes
    : DEFAULT_AUTO_SAVE_MINUTES
}
