import { describe, expect, it } from 'vitest'
import { decodeFolderDraft, decodeTargetDraft, defaultAppState, folderDraftSchema, parseAppState, targetDraftSchema } from '@/domain/schema'
import { STORAGE_VERSION } from '@/shared/constants'
import { validateDraft } from '@/shared/validation'

const target = { displayName: 'Billing', parentId: null, accountId: '111122223333', roleName: 'BillingRead' }

describe('app state schema', () => {
  it('fills defaults for state saved before preferences and versioning existed', () => {
    const legacy: Partial<typeof defaultAppState> = { ...defaultAppState }
    delete legacy.schemaVersion
    delete legacy.preferences
    const parsed = parseAppState(legacy)

    expect(parsed.schemaVersion).toBe(STORAGE_VERSION)
    expect(parsed.preferences).toEqual({ switchRole: { autoSubmit: true } })
    expect(parseAppState({ ...legacy, preferences: { switchRole: {} } }).preferences.switchRole.autoSubmit).toBe(true)
  })

  it('drops unknown keys', () => {
    const parsed = parseAppState({ ...defaultAppState, extra: 1, ui: { ...defaultAppState.ui, stale: true } })
    expect(parsed).not.toHaveProperty('extra')
    expect(parsed.ui).not.toHaveProperty('stale')
  })

  it('rejects malformed state', () => {
    expect(() => parseAppState({ ...defaultAppState, usage: { ...defaultAppState.usage, launchCountByTargetId: { x: -1 } } })).toThrow()
    expect(() => parseAppState(null)).toThrow()
  })
})

describe('draft schemas', () => {
  it('trims drafts before checking and returning them', () => {
    expect(decodeFolderDraft({ name: '  Ops  ', parentId: null }).name).toBe('Ops')
    expect(() => decodeFolderDraft({ name: '   ', parentId: null })).toThrow()
    expect(decodeTargetDraft({ ...target, destinationPath: ' /s3/home ' }).destinationPath).toBe('/s3/home')
  })

  it('reports every invalid field with a readable message', () => {
    expect(validateDraft(folderDraftSchema, { name: ' ', parentId: null })).toEqual({ name: 'Required' })
    expect(validateDraft(targetDraftSchema, {
      ...target,
      displayName: '',
      accountId: 'x',
      roleName: ' ',
      destinationPath: 'evil.example',
    })).toEqual({
      displayName: 'Required',
      accountId: '12-digit ID or account alias',
      roleName: 'Required',
      destinationPath: 'Must be a console path starting with /',
    })
    expect(validateDraft(targetDraftSchema, target)).toEqual({})
  })
})
