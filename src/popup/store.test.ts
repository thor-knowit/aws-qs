import { afterEach, describe, expect, it, vi } from 'vitest'
import { isLaunchMessage } from '@/background/launch'
import { appActions, appRegistry, appStateAtom, persistErrorAtom, resetAppStore } from '@/popup/store'
import { defaultAppState } from '@/domain/schema'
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

  it('reset cancels saves still waiting behind a held one, so they never reach fresh storage', async () => {
    let release: (() => void) | undefined
    const oldWrites: string[] = []
    vi.stubGlobal('chrome', {
      storage: {
        local: {
          get: async () => ({}),
          set: (items: Record<string, AppStorageState>) => {
            oldWrites.push(items[STORAGE_KEY].ui.searchQuery)
            return oldWrites.length === 2 ? new Promise<void>((resolve) => { release = resolve }) : Promise.resolve()
          },
        },
        onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
      },
    })
    await appActions.initialize()
    appActions.setSearchQuery('A')
    appActions.setSearchQuery('B')
    await vi.waitFor(() => expect(release).toBeDefined())

    resetAppStore()
    const freshWrites: string[] = []
    vi.stubGlobal('chrome', {
      storage: {
        local: {
          get: async () => ({}),
          set: async (items: Record<string, AppStorageState>) => { freshWrites.push(items[STORAGE_KEY].ui.searchQuery) },
        },
        onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
      },
    })
    appActions.setSearchQuery('C')
    await appActions.whenSaved()
    release!()
    await new Promise((resolve) => setTimeout(resolve, 10))

    expect(freshWrites).toEqual(['C'])
    expect(oldWrites).toEqual(['', 'A'])
  })

  it('ignores a load that started before a reset', async () => {
    let finishOldLoad: ((items: Record<string, unknown>) => void) | undefined
    const stale = { ...defaultAppState, ui: { ...defaultAppState.ui, searchQuery: 'stale' } }
    vi.stubGlobal('chrome', {
      storage: {
        local: { get: () => new Promise((resolve) => { finishOldLoad = resolve }), set: async () => {} },
        onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
      },
    })
    const oldLoad = appActions.initialize()
    await vi.waitFor(() => expect(finishOldLoad).toBeDefined())

    resetAppStore()
    const fresh = { ...defaultAppState, ui: { ...defaultAppState.ui, searchQuery: 'fresh' } }
    vi.stubGlobal('chrome', {
      storage: {
        local: { get: async (key: string | null) => key === null ? {} : { [STORAGE_KEY]: fresh }, set: async () => {} },
        onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
      },
    })
    await appActions.initialize()
    finishOldLoad!({ [STORAGE_KEY]: stale })
    await oldLoad

    expect(appRegistry.get(appStateAtom).ui.searchQuery).toBe('fresh')
  })

  it('sends the background worker a launch message it accepts, naming the target for the overlay', async () => {
    const sendMessage = vi.fn().mockResolvedValue({ ok: true })
    vi.stubGlobal('chrome', { runtime: { sendMessage }, storage: { local: { set: async () => {} } } })

    await appActions.activateTarget('target-acme-admin')

    const [message] = sendMessage.mock.calls[0]
    expect(isLaunchMessage(message)).toBe(true)
    expect(message.automation.target).toEqual({ name: 'Admin', roleName: 'AdministratorAccess', account: 'acme-prod · 123456789012' })
  })
})
