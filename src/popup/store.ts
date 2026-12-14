import { scheduleTask } from '@effect/atom-react'
import { Effect, ManagedRuntime, Semaphore } from 'effect'
import { Atom, AtomRegistry } from 'effect/reactivity'
import { buildAwsSwitchUrl, getTarget } from '@/domain/catalog'
import { defaultAppState, parseAppState } from '@/domain/schema'
import * as mutations from '@/domain/mutations'
import { AppStateRepository, type StorageBackup } from '@/storage/chromeStorage'
import { STORAGE_KEY } from '@/shared/constants'
import { createId } from '@/shared/utils'
import type {
  AppStorageState,
  FolderDraft,
  FolderId,
  MoveNodeDraft,
  NodeId,
  SwitchRolePreferencesDraft,
  TargetDraft,
  TargetId,
} from '@/shared/types'

export const appStateAtom = Atom.make<AppStorageState>(defaultAppState).pipe(Atom.keepAlive)
export const hydratedAtom = Atom.make(false).pipe(Atom.keepAlive)
export const backupAtom = Atom.make<StorageBackup | null>(null).pipe(Atom.keepAlive)
export const persistErrorAtom = Atom.make<string | null>(null).pipe(Atom.keepAlive)

/** The one registry both pages render from (see AppRegistryProvider) and actions write to. */
export const appRegistry = AtomRegistry.make({ scheduleTask })

const runtime = ManagedRuntime.make(AppStateRepository.live)

/**
 * One page lifetime of the store. Its lock lets one save run at a time, in commit order (waiters are
 * served first come, first served), and a save with nothing ahead of it starts at once, so a popup
 * that closes right after an action still saves. resetAppStore aborts it, cancelling saves still
 * running or waiting, and starts a new one.
 */
interface Session {
  readonly lock: Semaphore.Semaphore
  readonly abort: AbortController
}
const newSession = (): Session => ({ lock: Semaphore.makeUnsafe(1), abort: new AbortController() })
let session = newSession()

let lastWrite: Promise<void> = Promise.resolve()
// Snapshots this context wrote, so their storage.onChanged echoes are not re-applied over newer local state.
const pendingEchoes: string[] = []
let storageSubscription: (() => void) | null = null

const get = <A>(atom: Atom.Atom<A>) => appRegistry.get(atom)
const set = <A>(atom: Atom.Writable<A>, value: A) => appRegistry.set(atom, value)

function persist(state: AppStorageState): Promise<void> {
  const serialized = JSON.stringify(state)
  pendingEchoes.push(serialized)
  if (pendingEchoes.length > 50) pendingEchoes.shift()

  const current = session
  const write = runtime.runPromise(
    Effect.flatMap(AppStateRepository, (repo) => current.lock.withPermits(1)(repo.save(state))),
    { signal: current.abort.signal },
  )
  lastWrite = write
  write.then(
    () => { if (current === session) set(persistErrorAtom, null) },
    (error: unknown) => {
      if (current !== session) return
      const index = pendingEchoes.indexOf(serialized)
      if (index !== -1) pendingEchoes.splice(index, 1)
      set(persistErrorAtom, `Could not save changes: ${error instanceof Error ? error.message : String(error)}`)
    },
  )
  return write
}

function commit(next: AppStorageState) {
  set(appStateAtom, next)
  persist(next).catch(() => {
    // Surfaced through persistErrorAtom.
  })
}

/** Apply a pure state mutation and persist the result. */
const apply = <Args extends unknown[]>(mutate: (state: AppStorageState, ...args: Args) => AppStorageState) =>
  (...args: Args) => commit(mutate(get(appStateAtom), ...args))

function subscribeToStorageChanges() {
  const onChanged = globalThis.chrome?.storage?.onChanged
  if (storageSubscription || !onChanged) return

  const listener = (changes: Record<string, chrome.storage.StorageChange>, areaName: string) => {
    if (areaName !== 'local' || !(STORAGE_KEY in changes)) return
    const value = changes[STORAGE_KEY].newValue
    if (value === undefined) return

    const echoIndex = pendingEchoes.indexOf(JSON.stringify(value))
    if (echoIndex !== -1) {
      pendingEchoes.splice(echoIndex, 1)
      return
    }

    try {
      set(appStateAtom, parseAppState(value))
    } catch (error) {
      console.error('AWS Quick Switch: ignoring invalid state written by another page', error)
    }
  }
  onChanged.addListener(listener)
  storageSubscription = () => onChanged.removeListener(listener)
}

interface LaunchAutomation {
  sourceAccount?: string
  sourceRoleName?: string
  /** Shown on the AWS page while the switch runs. */
  target: { name: string; roleName: string; account: string }
}

async function launch(url: string, automation: LaunchAutomation | undefined) {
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
}

export const appActions = {
  async initialize() {
    subscribeToStorageChanges()
    const current = session
    const { state, backup } = await runtime.runPromise(Effect.flatMap(AppStateRepository, (repo) => repo.load))
    // A load that outlived a reset belongs to the old page.
    if (current !== session) return
    set(appStateAtom, state)
    set(backupAtom, backup)
    set(hydratedAtom, true)
  },
  async discardBackup() {
    const backup = get(backupAtom)
    if (!backup) return
    await runtime.runPromise(Effect.flatMap(AppStateRepository, (repo) => repo.discardBackup(backup.key)))
    set(backupAtom, null)
  },
  dismissPersistError() {
    set(persistErrorAtom, null)
  },
  /** Resolves once the latest change is written; rejects if that write failed. */
  whenSaved(): Promise<void> {
    return lastWrite
  },
  setSearchQuery: apply(mutations.setSearchQuery),
  toggleFolderExpanded: apply(mutations.toggleFolderExpanded),
  toggleFavorite: apply(mutations.toggleFavorite),
  updateSwitchRolePreferences: apply((state, draft: SwitchRolePreferencesDraft) => mutations.updateSwitchRolePreferences(state, draft)),
  createFolder(draft: FolderDraft): FolderId {
    const folderId = createId('folder')
    commit(mutations.createFolder(get(appStateAtom), draft, folderId))
    return folderId
  },
  updateFolder: apply((state, folderId: FolderId, draft: FolderDraft) => mutations.updateFolder(state, folderId, draft)),
  createTarget(draft: TargetDraft): TargetId {
    const targetId = createId('target')
    commit(mutations.createTarget(get(appStateAtom), draft, targetId))
    return targetId
  },
  updateTarget: apply((state, targetId: TargetId, draft: TargetDraft) => mutations.updateTarget(state, targetId, draft)),
  deleteFolder: apply(mutations.deleteFolder),
  deleteTarget: apply(mutations.deleteTarget),
  moveNode: apply((state, draft: MoveNodeDraft) => mutations.moveNode(state, draft)),
  reorderSibling: apply((state, nodeId: NodeId, direction: 'up' | 'down') => mutations.reorderSibling(state, nodeId, direction)),
  exportState(): string {
    return mutations.exportCatalogState(get(appStateAtom))
  },
  async importState(raw: string) {
    const next = mutations.importCatalogState(get(appStateAtom), raw)
    set(appStateAtom, next)
    await persist(next)
  },
  async activateTarget(targetId: TargetId, options?: { manual?: boolean }) {
    const next = mutations.selectTarget(get(appStateAtom), targetId)
    commit(next)

    const target = getTarget(next, targetId)
    if (!target) return

    const automation = next.preferences.switchRole.autoSubmit && !options?.manual
      ? {
          sourceAccount: target.sourceAccount,
          sourceRoleName: target.sourceIdentity,
          target: {
            name: target.displayName,
            roleName: target.roleName,
            account: [target.accountAlias, target.accountId].filter(Boolean).join(' · '),
          },
        }
      : undefined
    await launch(buildAwsSwitchUrl(target), automation)
  },
}

/** Back to a freshly loaded page: default state, no pending writes, echoes or storage listener. For tests. */
export function resetAppStore() {
  session.abort.abort()
  session = newSession()
  lastWrite = Promise.resolve()
  pendingEchoes.length = 0
  storageSubscription?.()
  storageSubscription = null
  set(appStateAtom, defaultAppState)
  set(hydratedAtom, false)
  set(backupAtom, null)
  set(persistErrorAtom, null)
}
