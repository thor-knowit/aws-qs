import { create } from 'zustand'
import { buildAwsSwitchUrl, getTarget, searchCatalog } from '@/domain/catalog'
import { defaultAppState, parseAppState } from '@/domain/schema'
import {
  createFolder,
  createTarget,
  deleteFolder,
  deleteTarget,
  exportCatalogState,
  importCatalogState,
  moveNode,
  reorderSibling,
  selectTarget,
  setSearchQuery,
  toggleFavorite,
  toggleFolderExpanded,
  updateSwitchRolePreferences,
  updateFolder,
  updateTarget,
} from '@/domain/mutations'
import { discardBackup, loadAppState, saveAppState, type StorageBackup } from '@/storage/chromeStorage'
import { STORAGE_KEY } from '@/shared/constants'
import { createId } from '@/shared/utils'
import type {
  AppStorageState,
  FolderDraft,
  FolderId,
  MoveNodeDraft,
  NodeId,
  SearchResult,
  SwitchRolePreferencesDraft,
  TargetDraft,
  TargetId,
} from '@/shared/types'

interface ActivateTargetOptions {
  manual?: boolean
}

interface AppStore {
  hydrated: boolean
  state: AppStorageState
  backup: StorageBackup | null
  persistError: string | null
  initialize: () => Promise<void>
  discardBackup: () => Promise<void>
  dismissPersistError: () => void
  /** Resolves once the latest change is written; rejects if that write failed. */
  whenSaved: () => Promise<void>
  setSearchQuery: (query: string) => void
  toggleFolderExpanded: (folderId: FolderId) => void
  toggleFavorite: (targetId: TargetId) => void
  activateTarget: (targetId: TargetId, options?: ActivateTargetOptions) => Promise<void>
  updateSwitchRolePreferences: (draft: SwitchRolePreferencesDraft) => void
  createFolder: (draft: FolderDraft) => FolderId
  updateFolder: (folderId: FolderId, draft: FolderDraft) => void
  createTarget: (draft: TargetDraft) => TargetId
  updateTarget: (targetId: TargetId, draft: TargetDraft) => void
  deleteFolder: (folderId: FolderId) => void
  deleteTarget: (targetId: TargetId) => void
  moveNode: (draft: MoveNodeDraft) => void
  reorderSibling: (nodeId: NodeId, direction: 'up' | 'down') => void
  exportState: () => string
  importState: (raw: string) => Promise<void>
  getSearchResults: () => SearchResult[]
}

type SetStore = (partial: Partial<AppStore>) => void

// Writes are chained so they reach storage in commit order.
let writeQueue: Promise<void> = Promise.resolve()
let lastWrite: Promise<void> = Promise.resolve()
// Snapshots this context wrote, so their storage.onChanged echoes are not re-applied over newer local state.
const pendingEchoes: string[] = []
let subscribedToStorage = false

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function persist(set: SetStore, state: AppStorageState): Promise<void> {
  const serialized = JSON.stringify(state)
  pendingEchoes.push(serialized)
  if (pendingEchoes.length > 50) pendingEchoes.shift()

  const write = writeQueue.then(() => saveAppState(state))
  lastWrite = write
  writeQueue = write.then(
    () => set({ persistError: null }),
    (error: unknown) => {
      const index = pendingEchoes.indexOf(serialized)
      if (index !== -1) pendingEchoes.splice(index, 1)
      set({ persistError: `Could not save changes: ${errorMessage(error)}` })
    },
  )
  return write
}

function commit(set: SetStore, next: AppStorageState) {
  set({ state: next })
  persist(set, next).catch(() => {
    // Surfaced through persistError.
  })
}

function subscribeToStorageChanges(set: SetStore) {
  const onChanged = globalThis.chrome?.storage?.onChanged
  if (subscribedToStorage || !onChanged) return
  subscribedToStorage = true

  onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local' || !(STORAGE_KEY in changes)) return
    const value = changes[STORAGE_KEY].newValue
    if (value === undefined) return

    const echoIndex = pendingEchoes.indexOf(JSON.stringify(value))
    if (echoIndex !== -1) {
      pendingEchoes.splice(echoIndex, 1)
      return
    }

    try {
      set({ state: parseAppState(value) })
    } catch (error) {
      console.error('AWS Quick Switch: ignoring invalid state written by another page', error)
    }
  })
}

export const useAppStore = create<AppStore>((set, get) => ({
  hydrated: false,
  state: defaultAppState,
  backup: null,
  persistError: null,
  async initialize() {
    subscribeToStorageChanges(set)
    const { state, backup } = await loadAppState()
    set({ hydrated: true, state, backup })
  },
  async discardBackup() {
    const backup = get().backup
    if (!backup) return
    await discardBackup(backup.key)
    set({ backup: null })
  },
  dismissPersistError() {
    set({ persistError: null })
  },
  whenSaved() {
    return lastWrite
  },
  setSearchQuery(query) {
    const next = setSearchQuery(get().state, query)
    commit(set, next)
  },
  toggleFolderExpanded(folderId) {
    const next = toggleFolderExpanded(get().state, folderId)
    commit(set, next)
  },
  toggleFavorite(targetId) {
    const next = toggleFavorite(get().state, targetId)
    commit(set, next)
  },
  updateSwitchRolePreferences(draft) {
    const next = updateSwitchRolePreferences(get().state, draft)
    commit(set, next)
  },
  createFolder(draft) {
    const folderId = createId('folder')
    commit(set, createFolder(get().state, draft, folderId))
    return folderId
  },
  updateFolder(folderId, draft) {
    const next = updateFolder(get().state, folderId, draft)
    commit(set, next)
  },
  createTarget(draft) {
    const targetId = createId('target')
    commit(set, createTarget(get().state, draft, targetId))
    return targetId
  },
  updateTarget(targetId, draft) {
    const next = updateTarget(get().state, targetId, draft)
    commit(set, next)
  },
  deleteFolder(folderId) {
    const next = deleteFolder(get().state, folderId)
    commit(set, next)
  },
  deleteTarget(targetId) {
    const next = deleteTarget(get().state, targetId)
    commit(set, next)
  },
  moveNode(draft) {
    const next = moveNode(get().state, draft)
    commit(set, next)
  },
  reorderSibling(nodeId, direction) {
    const next = reorderSibling(get().state, nodeId, direction)
    commit(set, next)
  },
  exportState() {
    return exportCatalogState(get().state)
  },
  async importState(raw) {
    const next = importCatalogState(get().state, raw)
    set({ state: next })
    await persist(set, next)
  },
  async activateTarget(targetId, options) {
    const next = selectTarget(get().state, targetId)
    commit(set, next)

    const target = getTarget(next, targetId)
    if (!target) return

    const url = buildAwsSwitchUrl(target)
    const switchRolePreferences = next.preferences.switchRole
    const automation =
      switchRolePreferences.autoSubmit && !options?.manual
        ? {
            sourceAccount: target.sourceAccount,
            sourceRoleName: target.sourceIdentity,
          }
        : undefined

    if (globalThis.chrome?.runtime?.sendMessage) {
      try {
        const response: { ok?: boolean } | undefined = await globalThis.chrome.runtime.sendMessage({
          type: 'aws-quick-switch/launch-target',
          url,
          automation,
        })
        if (response?.ok) return
      } catch {
        // Fall through to direct tab/window launch for local preview or stale workers.
      }
    }

    if (globalThis.chrome?.tabs?.create) {
      const [activeTab] = await globalThis.chrome.tabs.query({ active: true, currentWindow: true })
      const index = activeTab?.index != null ? activeTab.index + 1 : undefined
      await globalThis.chrome.tabs.create({ url, index })
      return
    }

    globalThis.open(url, '_blank', 'noopener,noreferrer')
  },
  getSearchResults() {
    return searchCatalog(get().state, get().state.ui.searchQuery)
  },
}))
