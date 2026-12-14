import { defaultAppState, parseAppState } from '@/domain/schema'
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

function getChromeStorageArea() {
  return globalThis.chrome?.storage?.local
}

async function findLatestBackup(area: chrome.storage.StorageArea): Promise<StorageBackup | null> {
  const everything: Record<string, unknown> = await area.get(null)
  const key = Object.keys(everything)
    .filter((candidate) => candidate.startsWith(BACKUP_KEY_PREFIX))
    .sort()
    .at(-1)

  return key ? { key, raw: JSON.stringify(everything[key], null, 2) } : null
}

export async function loadAppState(): Promise<LoadedAppState> {
  const area = getChromeStorageArea()

  if (!area) {
    return { state: defaultAppState, backup: null }
  }

  const stored = await area.get(STORAGE_KEY)
  const candidate = stored[STORAGE_KEY]

  if (!candidate) {
    await saveAppState(defaultAppState)
    return { state: defaultAppState, backup: await findLatestBackup(area) }
  }

  try {
    return { state: parseAppState(candidate), backup: await findLatestBackup(area) }
  } catch (error) {
    // Never discard data we cannot read: keep it under its own key so the user can recover it.
    console.error('AWS Quick Switch: stored state is invalid, keeping a backup', error)
    await area.set({ [`${BACKUP_KEY_PREFIX}${new Date().toISOString()}`]: candidate })
    await saveAppState(defaultAppState)
    return { state: defaultAppState, backup: await findLatestBackup(area) }
  }
}

export async function discardBackup(key: string): Promise<void> {
  await getChromeStorageArea()?.remove(key)
}

export async function saveAppState(state: AppStorageState): Promise<void> {
  const area = getChromeStorageArea()
  if (!area) return

  await area.set({
    [STORAGE_KEY]: state,
  })
}
