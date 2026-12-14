import { afterEach, describe, expect, it, vi } from 'vitest'
import { appActions, appRegistry, appStateAtom, persistErrorAtom, resetAppStore } from '@/popup/store'
import { STORAGE_KEY } from '@/shared/constants'
import type { AppStorageState } from '@/shared/types'

describe('app store persistence', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    resetAppStore()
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
})
