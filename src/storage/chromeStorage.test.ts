import { Effect } from 'effect'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defaultAppState } from '@/domain/schema'
import { STORAGE_KEY } from '@/shared/constants'
import type { AppStorageState } from '@/shared/types'
import { AppStateRepository, StorageError } from '@/storage/chromeStorage'

const run = <A, E>(use: (repo: AppStateRepository['Service']) => Effect.Effect<A, E>) =>
  Effect.runPromise(Effect.flatMap(AppStateRepository, use).pipe(Effect.provide(AppStateRepository.live)))
const loadAppState = () => run((repo) => repo.load)
const saveAppState = (state: AppStorageState) => run((repo) => repo.save(state))
const discardBackup = (key: string) => run((repo) => repo.discardBackup(key))

function fakeStorageArea(initial: Record<string, unknown>) {
  const data: Record<string, unknown> = { ...initial }
  return {
    data,
    async get(key: string | null) {
      return key === null ? { ...data } : key in data ? { [key]: data[key] } : {}
    },
    async set(items: Record<string, unknown>) {
      Object.assign(data, structuredClone(items))
    },
    async remove(key: string) {
      delete data[key]
    },
  }
}

describe('AppStateRepository', () => {
  let area: ReturnType<typeof fakeStorageArea>

  function install(initial: Record<string, unknown>) {
    area = fakeStorageArea(initial)
    vi.stubGlobal('chrome', { storage: { local: area } })
  }

  let log: ReturnType<typeof vi.spyOn>
  // Effect's default logger writes every level through console.log.
  beforeEach(() => { log = vi.spyOn(console, 'log').mockImplementation(() => {}) })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('backs up unreadable state instead of discarding it', async () => {
    const broken = { ...defaultAppState, ui: { ...defaultAppState.ui, searchQuery: null } }
    install({ [STORAGE_KEY]: broken })

    const { state, backup } = await loadAppState()

    expect(state).toEqual(defaultAppState)
    expect(backup).not.toBeNull()
    expect(backup!.key).toMatch(new RegExp(`^${STORAGE_KEY}\\.backup-\\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\d:\\d\\d\\.\\d{3}Z$`))
    expect(area.data[backup!.key]).toEqual(broken)
    expect(JSON.parse(backup!.raw)).toEqual(broken)
    expect(log).toHaveBeenCalledWith(expect.anything(), expect.stringContaining('stored state is invalid'), expect.anything())
  })

  it('leaves unreadable state in place when its backup cannot be written', async () => {
    const broken = { nonsense: true }
    install({ [STORAGE_KEY]: broken })
    const set = area.set
    area.set = (items) => Object.keys(items).some((key) => key.includes('.backup-'))
      ? Promise.reject(new Error('QUOTA_BYTES quota exceeded'))
      : set(items)

    await expect(loadAppState()).rejects.toBeInstanceOf(StorageError)
    expect(area.data[STORAGE_KEY]).toEqual(broken)
  })

  it('keeps reporting the backup on later loads until it is discarded', async () => {
    install({ [STORAGE_KEY]: { nonsense: true } })
    const { backup } = await loadAppState()

    expect((await loadAppState()).backup?.key).toBe(backup!.key)

    await discardBackup(backup!.key)
    expect((await loadAppState()).backup).toBeNull()
  })

  it('loads valid state without a backup', async () => {
    install({ [STORAGE_KEY]: defaultAppState })
    expect(await loadAppState()).toEqual({ state: defaultAppState, backup: null })
  })

  it('rejects a failed write with a StorageError carrying chrome\'s message', async () => {
    install({})
    area.set = () => Promise.reject(new Error('QUOTA_BYTES quota exceeded'))

    const failure = await saveAppState(defaultAppState).catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(StorageError)
    expect(failure).toMatchObject({ operation: 'set', message: 'QUOTA_BYTES quota exceeded' })
  })
})
