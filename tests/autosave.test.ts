import { describe, expect, it } from 'vitest'
import { normalizeAutoSaveMinutes, shouldAutoSave } from '@renderer/editor/autosave'

describe('shouldAutoSave', () => {
  const base = { dirty: true, saving: false, hasFile: true, externalChanged: false }

  it('干净、受控的脏文档才保存', () => {
    expect(shouldAutoSave(base)).toBe(true)
  })

  it('没有文档 / 没有改动时不保存', () => {
    expect(shouldAutoSave({ ...base, hasFile: false })).toBe(false)
    expect(shouldAutoSave({ ...base, dirty: false })).toBe(false)
  })

  it('保存中不重复触发', () => {
    expect(shouldAutoSave({ ...base, saving: true })).toBe(false)
  })

  it('外部已改动时不静默覆盖', () => {
    expect(shouldAutoSave({ ...base, externalChanged: true })).toBe(false)
  })
})

describe('normalizeAutoSaveMinutes', () => {
  it('只接受预设档位', () => {
    for (const value of [0, 1, 5, 10]) expect(normalizeAutoSaveMinutes(value)).toBe(value)
    expect(normalizeAutoSaveMinutes(3)).toBe(5)
    expect(normalizeAutoSaveMinutes('abc')).toBe(5)
    expect(normalizeAutoSaveMinutes(null)).toBe(5)
  })
})
