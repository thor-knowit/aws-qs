import { useEffect, useRef, useState } from 'react'
import { APP_NAME } from '@/shared/constants'
import { useAtomValue } from '@effect/atom-react'
import { appActions, appStateAtom, backupAtom, hydratedAtom, persistErrorAtom } from '@/popup/store'
import { AppRegistryProvider } from '@/popup/AppRegistryProvider'
import { ActionButton, Icon } from '@/shared/components'
import type { NodeId } from '@/shared/types'
import Sidebar from './Sidebar'
import { FolderEditor, TargetEditor, type StatusLine } from './CatalogEditor'

function ImportExportPanel({ initialBuffer = '' }: { initialBuffer?: string }) {
  const { exportState, importState } = appActions
  const [buffer, setBuffer] = useState(initialBuffer)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')

  return (
    <section className="panel">
      <header className="panel-heading">
        <div>
          <h2 tabIndex={-1} data-focus-heading>Import / Export</h2>
          <p>Export a JSON backup or paste one below. Importing replaces your current catalog.</p>
        </div>
      </header>
      <div className="panel-body">
        <textarea
          aria-label="Import export payload"
          value={buffer}
          aria-invalid={!!error}
          onChange={(e) => { setBuffer(e.target.value); setError(''); setStatus('') }}
          className="field"
          spellCheck={false}
          placeholder="Paste exported JSON here or click Export JSON"
        />
        {error && <p className="error mt-2" role="alert">{error}</p>}
      </div>
      <footer className="panel-actions">
        <span className="saved mr-auto" role="status">{status}</span>
        <ActionButton onClick={() => { setBuffer(exportState()); setStatus('Exported current catalog.'); setError('') }}>
          Export JSON
        </ActionButton>
        <ActionButton className="primary" disabled={!buffer.trim()} onClick={async () => {
          try {
            await importState(buffer)
            setStatus('Imported successfully.')
            setError('')
          } catch (e) {
            setError(e instanceof Error ? e.message : 'Import failed.')
            setStatus('')
          }
        }}>Import JSON</ActionButton>
      </footer>
    </section>
  )
}

function SwitchRolePreferencesPanel({ status }: { status: StatusLine }) {
  const state = useAtomValue(appStateAtom)
  const { updateSwitchRolePreferences } = appActions
  const [autoSubmit, setAutoSubmit] = useState(state.preferences.switchRole.autoSubmit)
  return (
    <section className="panel">
      <header className="panel-heading"><h2 tabIndex={-1} data-focus-heading>Switch defaults</h2></header>
      <div className="panel-body">
        <label className="flex items-center gap-2 font-semibold">
          <input type="checkbox" className="size-4" checked={autoSubmit}
            onChange={(event) => { setAutoSubmit(event.target.checked); status.clear() }} />
          Auto-submit Switch Role
        </label>
        <p className="muted mt-2 ml-6">Submit the AWS form automatically. Hold Shift when selecting a target to review it manually. Set the source session on each target.</p>
      </div>
      <footer className="panel-actions">
        <ActionButton className="primary ml-auto" onClick={() => {
          updateSwitchRolePreferences({ autoSubmit })
          status.confirmAfterSave('Saved switch-role defaults.')
        }}>
          Save switch behavior
        </ActionButton>
      </footer>
    </section>
  )
}

function StorageAlerts({ onRecover }: { onRecover: (raw: string) => void }) {
  const backup = useAtomValue(backupAtom)
  const persistError = useAtomValue(persistErrorAtom)
  const { discardBackup, dismissPersistError } = appActions
  return (
    <>
      {backup && (
        <div className="notice mb-4 rounded-lg" role="alert">
          <p>Saved data could not be read, so the catalog was reset. The unreadable data was kept as a backup.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <ActionButton onClick={() => onRecover(backup.raw)}>Open backup in Import</ActionButton>
            <ActionButton onClick={() => void discardBackup()}>Discard backup</ActionButton>
          </div>
        </div>
      )}
      {persistError && (
        <div className="alert-error" role="alert">
          <p>{persistError}</p>
          <button onClick={dismissPersistError} className="icon-button" aria-label="Dismiss"><Icon name="close" /></button>
        </div>
      )}
    </>
  )
}

type View =
  | { kind: 'edit'; id: NodeId | null }
  | { kind: 'new-folder' | 'new-target' | 'defaults' }
  | { kind: 'transfer'; buffer?: string }

function hashId() {
  return globalThis.location.hash.match(/^#edit=(.+)$/)?.[1]
}

function Workspace() {
  const { catalog, ui } = useAtomValue(appStateAtom)
  const [view, setView] = useState<View>(() => ({ kind: 'edit', id: hashId() ?? ui.selectedTargetId }))
  const id = view.kind === 'edit' ? view.id : null
  const folder = id ? catalog.foldersById[id] : undefined
  const target = id ? catalog.targetsById[id] : undefined
  const persistError = useAtomValue(persistErrorAtom)
  const { whenSaved } = appActions
  const [message, setMessage] = useState<string | null>(null)
  const [focusRequest, setFocusRequest] = useState(0)
  const main = useRef<HTMLElement>(null)
  // Bumped by every edit, navigation and new confirmation, so a write that lands late cannot
  // confirm a draft or view the user has already moved on from.
  const generation = useRef(0)
  const status: StatusLine = {
    clear() {
      generation.current += 1
      setMessage(null)
    },
    confirmAfterSave(next) {
      const request = (generation.current += 1)
      setMessage(null)
      whenSaved().then(
        () => { if (request === generation.current) setMessage(next) },
        () => { if (request === generation.current) setMessage(null) },
      )
    },
  }

  // A failed write retracts any success message, so dismissing the error cannot bring it back.
  const [seenError, setSeenError] = useState(persistError)
  if (persistError !== seenError) {
    setSeenError(persistError)
    if (persistError) setMessage(null)
  }

  // After explicit navigation, move focus to the new panel so keyboard users land on what they opened.
  useEffect(() => {
    if (focusRequest) main.current?.querySelector<HTMLElement>('[data-focus-heading]')?.focus()
  }, [focusRequest])

  useEffect(() => {
    function onHashChange() {
      generation.current += 1
      setMessage(null)
      setView({ kind: 'edit', id: hashId() ?? null })
    }
    globalThis.addEventListener('hashchange', onHashChange)
    return () => globalThis.removeEventListener('hashchange', onHashChange)
  }, [])

  function navigate(next: View, keepStatus = false) {
    setView(next)
    setFocusRequest((n) => n + 1)
    if (!keepStatus) status.clear()
    const hash = next.kind === 'edit' && next.id ? `#edit=${next.id}` : ''
    globalThis.history.replaceState(null, '', globalThis.location.pathname + globalThis.location.search + hash)
  }

  function select(id: NodeId | null) {
    navigate({ kind: 'edit', id })
  }

  /** Create and delete navigate as a side effect; keep their confirmation visible. */
  function selectAfterChange(id: NodeId | null) {
    navigate({ kind: 'edit', id }, true)
  }

  return (
    <>
      <header className="masthead">
        <div className="container-width">
          <h1><img src="/extension-icon.svg" alt="" width="38" height="38" />{APP_NAME}<span>Settings</span></h1>
          <nav className="flex flex-wrap gap-2" aria-label="Settings">
            <ActionButton aria-current={view.kind === 'defaults'} onClick={() => navigate({ kind: 'defaults' })}>
              <Icon name="sliders" />Switch defaults
            </ActionButton>
            <ActionButton aria-current={view.kind === 'transfer'} onClick={() => navigate({ kind: 'transfer' })}>
              <Icon name="transfer" />Import / Export
            </ActionButton>
          </nav>
        </div>
      </header>
      <div className="workspace container-width">
        <Sidebar selectedId={id} onSelect={select} onNew={(kind) => navigate({ kind: kind === 'folder' ? 'new-folder' : 'new-target' })} />
        <main ref={main}>
          <p role="status" className={message ? 'status-line' : 'sr-only'}>{message}</p>
          <StorageAlerts onRecover={(buffer) => navigate({ kind: 'transfer', buffer })} />
          {(folder || view.kind === 'new-folder') && <FolderEditor key={id} folder={folder} onSelect={selectAfterChange} status={status} />}
          {(target || view.kind === 'new-target') && <TargetEditor key={id} target={target} onSelect={selectAfterChange} status={status} />}
          {view.kind === 'transfer' && <ImportExportPanel key={view.buffer} initialBuffer={view.buffer} />}
          {view.kind === 'defaults' && <SwitchRolePreferencesPanel status={status} />}
          {view.kind === 'edit' && !folder && !target && (
            <section className="panel grid justify-items-center text-center gap-3 px-5 py-16">
              <Icon name="catalog" size={32} className="muted" />
              <h2 tabIndex={-1} data-focus-heading>Manage your catalog</h2>
              <p className="muted">Select a folder or target to edit it, or add a new switch role.</p>
              <ActionButton className="primary" onClick={() => navigate({ kind: 'new-target' })}>
                <Icon name="plus" />New target
              </ActionButton>
            </section>
          )}
        </main>
      </div>
    </>
  )
}

function SettingsPage() {
  const hydrated = useAtomValue(hydratedAtom)
  useEffect(() => { void appActions.initialize() }, [])
  return hydrated ? <Workspace /> : <p className="muted p-6">Loading…</p>
}

export default function Options() {
  return <AppRegistryProvider><SettingsPage /></AppRegistryProvider>
}
