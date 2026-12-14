import { Context, Data, DateTime, Effect, Layer, ManagedRuntime, Schema } from 'effect'
import { appStorageSchema, defaultAppState } from '@/domain/schema'
import { STORAGE_KEY } from '@/shared/constants'
import type { AppStorageState } from '@/shared/types'

const BACKUP_KEY_PREFIX = `${STORAGE_KEY}.backup-`

export interface StorageBackup {
  key: string
  raw: string
}

export interface LoadedAppState {
  state: AppStorageState
  backup: StorageBackup | null
}

/** A chrome.storage call failed (quota, a closed extension context, ...). */
export class StorageError extends Data.TaggedError('StorageError')<{
  readonly operation: 'get' | 'set' | 'remove'
  readonly message: string
  readonly cause: unknown
}> {}

/** The slice of chrome.storage.StorageArea the app uses. */
export class StorageArea extends Context.Service<StorageArea, {
  readonly get: (keys: string | null) => Effect.Effect<Record<string, unknown>, StorageError>
  readonly set: (items: Record<string, unknown>) => Effect.Effect<void, StorageError>
  readonly remove: (key: string) => Effect.Effect<void, StorageError>
}>()('aws-qs/StorageArea') {
  /**
   * chrome.storage.local, looked up on every call. Outside the extension (a plain page preview)
   * there is no storage: reads come back empty and writes are dropped.
   */
  static readonly chromeLocal = Layer.sync(StorageArea, () => {
    const call = <A>(operation: StorageError['operation'], run: (area: chrome.storage.StorageArea) => Promise<A>, fallback: A) =>
      Effect.suspend(() => {
        const area = globalThis.chrome?.storage?.local
        if (!area) return Effect.succeed(fallback)
        return Effect.tryPromise({
          try: () => run(area),
          catch: (cause) => new StorageError({ operation, cause, message: cause instanceof Error ? cause.message : String(cause) }),
        })
      })
    return StorageArea.of({
      get: (keys) => call('get', (area) => area.get(keys) as Promise<Record<string, unknown>>, {}),
      set: (items) => call('set', (area) => area.set(items), undefined),
      remove: (key) => call('remove', (area) => area.remove(key), undefined),
    })
  })
}

/** Loads, saves and recovers the app state kept under STORAGE_KEY. */
export class AppStateRepository extends Context.Service<AppStateRepository, {
  readonly load: Effect.Effect<LoadedAppState, StorageError>
  readonly save: (state: AppStorageState) => Effect.Effect<void, StorageError>
  readonly discardBackup: (key: string) => Effect.Effect<void, StorageError>
}>()('aws-qs/AppStateRepository') {
  static readonly layer = Layer.effect(AppStateRepository, Effect.gen(function* () {
    const area = yield* StorageArea
    const decode = Schema.decodeUnknownEffect(appStorageSchema)

    const save = (state: AppStorageState) => area.set({ [STORAGE_KEY]: state })

    const latestBackup = Effect.map(area.get(null), (everything): StorageBackup | null => {
      const key = Object.keys(everything)
        .filter((candidate) => candidate.startsWith(BACKUP_KEY_PREFIX))
        .sort()
        .at(-1)
      return key ? { key, raw: JSON.stringify(everything[key], null, 2) } : null
    })

    const withBackup = (state: AppStorageState) => Effect.map(latestBackup, (backup): LoadedAppState => ({ state, backup }))
    const resetToDefault = Effect.andThen(save(defaultAppState), withBackup(defaultAppState))

    const load = Effect.gen(function* () {
      const candidate = (yield* area.get(STORAGE_KEY))[STORAGE_KEY]
      if (!candidate) return yield* resetToDefault

      return yield* decode(candidate).pipe(
        Effect.flatMap(withBackup),
        // Never discard data we cannot read: keep it under its own key so the user can recover it.
        Effect.catchTag('SchemaError', (error) => Effect.gen(function* () {
          yield* Effect.logError('AWS Quick Switch: stored state is invalid, keeping a backup', error)
          const now = yield* DateTime.now
          yield* area.set({ [`${BACKUP_KEY_PREFIX}${DateTime.formatIso(now)}`]: candidate })
          return yield* resetToDefault
        })),
      )
    })

    return AppStateRepository.of({ load, save, discardBackup: area.remove })
  }))

  static readonly live = AppStateRepository.layer.pipe(Layer.provide(StorageArea.chromeLocal))
}

// Promise entry points for the zustand store, until app state itself moves onto Effect.
const runtime = ManagedRuntime.make(AppStateRepository.live)

export const loadAppState = (): Promise<LoadedAppState> => runtime.runPromise(Effect.flatMap(AppStateRepository, (repo) => repo.load))
export const saveAppState = (state: AppStorageState): Promise<void> =>
  runtime.runPromise(Effect.flatMap(AppStateRepository, (repo) => repo.save(state)))
export const discardBackup = (key: string): Promise<void> =>
  runtime.runPromise(Effect.flatMap(AppStateRepository, (repo) => repo.discardBackup(key)))
