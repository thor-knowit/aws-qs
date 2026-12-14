import { afterEach, describe, expect, it, vi } from 'vitest'
import { appActions, appRegistry, appStateAtom, persistErrorAtom, resetAppStore } from '@/popup/store'
import { STORAGE_KEY } from '@/shared/constants'
import type { AppStorageState } from '@/shared/types'

describe('app store persistence', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    resetAppStore()
  })

  // First in the file: the runtime must be cold, as it is in a freshly opened popup.
  it('starts writing before the current task ends, so a closing popup still saves', async () => {
    const set = vi.fn(async () => {})
    vi.stubGlobal('chrome', { storage: { local: { set, get: async () => ({}) }, onChanged: { addListener: vi.fn(), removeListener: vi.fn() } } })
    await appActions.initialize()
    set.mockClear()

    appActions.toggleFavorite('target-acme-readonly')
    for (let i = 0; i < 20; i++) await Promise.resolve()
    expect(set).toHaveBeenCalledOnce()
  })

  it('writes snapshots one at a time, in commit order', async () => {
    const written: AppStorageState[] = []
    const pending: Array<() => void> = []
    vi.stubGlobal('chrome', {
      storage: {
        local: {
          set: (items: Record<string, AppStorageState>) => new Promise<void>((resolve) => {
            written.push(items[STORAGE_KEY])
            pending.push(resolve)
          }),
        },
      },
    })

    appActions.setSearchQuery('a')
    appActions.setSearchQuery('ab')
    const saved = appActions.whenSaved()

    await vi.waitFor(() => expect(written).toHaveLength(1))
    expect(written[0].ui.searchQuery).toBe('a')
    pending.shift()!()

    await vi.waitFor(() => expect(written).toHaveLength(2))
    expect(written[1].ui.searchQuery).toBe('ab')
    pending.shift()!()
    await expect(saved).resolves.toBeUndefined()
    expect(appRegistry.get(appStateAtom).ui.searchQuery).toBe('ab')
  })

  it('reports a failed write and clears the report after the next successful one', async () => {
    const set = vi.fn().mockRejectedValueOnce(new Error('QUOTA_BYTES quota exceeded')).mockResolvedValue(undefined)
    vi.stubGlobal('chrome', { storage: { local: { set } } })

    appActions.setSearchQuery('x')
    await expect(appActions.whenSaved()).rejects.toThrow('QUOTA_BYTES quota exceeded')
    expect(appRegistry.get(persistErrorAtom)).toBe('Could not save changes: QUOTA_BYTES quota exceeded')

    appActions.setSearchQuery('y')
    await appActions.whenSaved()
    await vi.waitFor(() => expect(appRegistry.get(persistErrorAtom)).toBeNull())
  })

  it('reset forgets pending writes, old errors and the storage listener', async () => {
    let hold = false
    let fail: ((error: Error) => void) | undefined
    vi.stubGlobal('chrome', {
      storage: {
        local: { set: () => hold ? new Promise<void>((_, reject) => { fail = reject }) : Promise.resolve(), get: async () => ({}) },
        onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
      },
    })
    await appActions.initialize()
    hold = true
    appActions.setSearchQuery('doomed')
    const doomed = appActions.whenSaved()
    await vi.waitFor(() => expect(fail).toBeDefined())

    resetAppStore()
    await expect(appActions.whenSaved()).resolves.toBeUndefined()
    fail!(new Error('QUOTA_BYTES quota exceeded'))
    await expect(doomed).rejects.toThrow()
    expect(appRegistry.get(persistErrorAtom)).toBeNull()

    const onChanged = { addListener: vi.fn(), removeListener: vi.fn() }
    vi.stubGlobal('chrome', { storage: { local: { set: async () => {}, get: async () => ({}) }, onChanged } })
    await appActions.initialize()
    expect(onChanged.addListener).toHaveBeenCalledOnce()
  })
})
