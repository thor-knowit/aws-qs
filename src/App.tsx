import { useEffect, useMemo, useRef, useState, type FocusEventHandler, type MouseEvent } from 'react'
import { getFolderPathLabel, getNodeChildren, isFolderId, searchCatalog } from '@/domain/catalog'
import { useAtomValue } from '@effect/atom-react'
import { appActions, appStateAtom, backupAtom, hydratedAtom, persistErrorAtom } from '@/popup/store'
import { AppRegistryProvider } from '@/popup/AppRegistryProvider'
import { FolderIcon, Icon } from '@/shared/components'
import { openEditorForNode, openOptionsPage } from '@/shared/navigation'
import type { AppStorageState, FolderId, NodeId, TargetNode } from '@/shared/types'
import { cn } from '@/shared/utils'

interface Row {
  id: NodeId
  depth?: number
}

function visibleTree(state: AppStorageState, parent: FolderId | null = null, depth = 0): Row[] {
  return getNodeChildren(state, parent).flatMap((id) => {
    const row = { id, depth }
    return isFolderId(state, id) && state.ui.expandedFolderIds.includes(id)
      ? [row, ...visibleTree(state, id, depth + 1)]
      : [row]
  })
}

function popupSections(state: AppStorageState, searchQuery: string) {
  if (searchQuery.trim()) {
    const results = searchCatalog(state, searchQuery)
    return [
      { title: 'Results', icon: 'search', rows: results.filter((item) => item.type === 'target') },
      { title: 'Folders', icon: 'folder', rows: results.filter((item) => item.type === 'folder') },
    ] as const
  }
  const { favoriteTargetIds, recentTargetIds } = state.usage
  const pinned = favoriteTargetIds.filter((id) => state.catalog.targetsById[id])
  const recent = recentTargetIds.filter((id) => state.catalog.targetsById[id] && !pinned.includes(id))
  return [
    { title: 'Pinned', icon: 'star', rows: pinned.map((id) => ({ id })) },
    { title: 'Recent', icon: 'clock', rows: recent.map((id) => ({ id })) },
    { title: 'Catalog', icon: 'catalog', rows: visibleTree(state) },
  ] as const
}

function EditButton({ id, name }: { id: NodeId; name: string }) {
  return (
    <button className="icon-button" aria-label={`Edit ${name}`} title="Edit in settings" onClick={() => void openEditorForNode(id)}>
      <Icon name="edit" size={14} />
    </button>
  )
}

function targetLabel(target: TargetNode, path: string) {
  return [target.displayName, target.roleName, target.accountAlias, target.accountId, path].filter(Boolean).join(', ')
}

/** Pinning moves a row between sections; if its button vanished, keep keyboard focus in the popup. */
function keepFocusAfter(event: MouseEvent<HTMLButtonElement>, action: () => void) {
  const button = event.currentTarget
  action()
  requestAnimationFrame(() => {
    if (!button.isConnected) document.querySelector<HTMLInputElement>('.search-box input')?.focus()
  })
}

function TargetRow({ target, inTree, onFocus, onBlur }: {
  target: TargetNode
  inTree: boolean
  onFocus: FocusEventHandler
  onBlur: FocusEventHandler
}) {
  const state = useAtomValue(appStateAtom)
  const { activateTarget, toggleFavorite } = appActions
  const pinned = state.usage.favoriteTargetIds.includes(target.id)
  const folder = target.parentId && state.catalog.foldersById[target.parentId]
  const path = getFolderPathLabel(state, target.parentId)
  const pin = pinned ? 'Unpin' : 'Pin'

  return (
    <>
      <button
        className="row-main"
        aria-label={`Switch to ${targetLabel(target, path)}`}
        onClick={(event) => void activateTarget(target.id, { manual: event.shiftKey })}
        onFocus={onFocus}
        onBlur={onBlur}
        title={`${path} / ${target.displayName} · ${target.roleName} · ${target.accountId}\nHold Shift to switch manually.`}
      >
        <span className="row-title">
          <strong>{target.displayName}</strong>
          <span className="role-name">{target.roleName}</span>
        </span>
        <span className="account">
          {target.accountAlias && <span>{target.accountAlias}</span>}
          <span className="account-id">{target.accountId}</span>
          {!inTree && (
            <span className="path">
              <FolderIcon color={folder ? folder.color : undefined} size={12} />
              <span>{path}</span>
            </span>
          )}
        </span>
      </button>
      <button className="icon-button" onClick={(event) => keepFocusAfter(event, () => toggleFavorite(target.id))}
        aria-label={`${pin} ${target.displayName}`} title={pin}>
        <Icon name="star" className={pinned ? 'starred' : ''} />
      </button>
      <EditButton id={target.id} name={target.displayName} />
    </>
  )
}

function FolderRow({ id, searching }: { id: FolderId; searching: boolean }) {
  const state = useAtomValue(appStateAtom)
  const { toggleFolderExpanded } = appActions
  const folder = state.catalog.foldersById[id]
  const count = getNodeChildren(state, id).length
  const expanded = count > 0 && state.ui.expandedFolderIds.includes(id)

  const content = (
    <>
      {!searching && <Icon name="right" className={cn(expanded && 'rotate-90', count === 0 && 'invisible')} size={14} />}
      <FolderIcon color={folder.color} />
      <span className="min-w-0 truncate">{searching ? `Edit ${getFolderPathLabel(state, id)}` : folder.name}</span>
      <span className="ml-auto muted text-xs">{count}<span className="sr-only"> items</span></span>
    </>
  )

  return (
    <>
      {!searching && count === 0 ? (
        // Nothing to expand: a plain label, so it neither takes focus nor writes a no-op toggle.
        <span className="row-main flex items-center gap-1.5">{content}</span>
      ) : (
        <button
          className="row-main flex items-center gap-1.5"
          onClick={() => searching ? void openEditorForNode(id) : toggleFolderExpanded(id)}
          aria-expanded={searching ? undefined : expanded}
        >
          {content}
        </button>
      )}
      {!searching && <EditButton id={id} name={folder.name} />}
    </>
  )
}

function Launcher() {
  const state = useAtomValue(appStateAtom)
  const { setSearchQuery, activateTarget } = appActions
  const backup = useAtomValue(backupAtom)
  const persistError = useAtomValue(persistErrorAtom)
  // A delayed storage echo must not replace a newer keystroke in the open popup.
  const [query, setQuery] = useState(state.ui.searchQuery)
  const searching = !!query.trim()
  const sections = useMemo(() => popupSections(state, query), [state, query])
  const targets = useMemo(() => sections.flatMap(({ title, rows }) =>
    rows.filter(({ id }) => state.catalog.targetsById[id]).map(({ id }) => ({ id, key: title + id })),
  ), [sections, state.catalog.targetsById])
  // The selection only follows the keyboard (arrows in search, or focusing a row); hover is purely visual,
  // so the highlighted row is always the one Enter launches.
  const [selection, setSelection] = useState<{ key: string; via: 'keyboard' | 'focus' } | null>(null)
  const [searchFocused, setSearchFocused] = useState(true)
  const [focusedKey, setFocusedKey] = useState<string | null>(null)
  const activeIndex = Math.max(0, targets.findIndex(({ key }) => key === selection?.key))
  const active = targets[activeIndex]
  const highlightedKey = searchFocused ? active?.key : focusedKey
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!selection) list.current?.scrollTo?.(0, 0)
    else if (selection.via === 'keyboard') list.current?.querySelector('[data-active]')?.scrollIntoView?.({ block: 'nearest' })
  }, [selection, query])

  function changeQuery(value: string) {
    setSelection(null)
    setQuery(value)
    setSearchQuery(value)
    input.current?.focus()
  }

  return (
    <main className="launcher">
      {(backup || persistError) && (
        <button className="notice text-left" onClick={openOptionsPage}>
          {persistError ?? 'Saved data could not be read and was backed up.'} Open Settings to review.
        </button>
      )}
      <header className="search-bar">
        <div className="search-box">
          <Icon name="search" size={19} />
          <input
            ref={input}
            aria-label="Search catalog"
            aria-describedby="shortcuts"
            placeholder="Search roles, accounts or folders"
            value={query}
            autoFocus
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => changeQuery(event.target.value)}
            onFocus={() => setSearchFocused(true)}
            onBlur={() => setSearchFocused(false)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return
              if (event.key === 'Escape' && query) {
                event.preventDefault()
                changeQuery('')
              } else if (active && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
                event.preventDefault()
                const step = event.key === 'ArrowDown' ? 1 : -1
                setSelection({ key: targets[activeIndex + step]?.key ?? active.key, via: 'keyboard' })
              } else if (event.key === 'Enter' && active) {
                event.preventDefault()
                void activateTarget(active.id, { manual: event.shiftKey })
              }
            }}
          />
          {query && <button className="icon-button" aria-label="Clear search" onClick={() => changeQuery('')}><Icon name="close" /></button>}
        </div>
        <button className="icon-button" title="Settings" aria-label="Settings" onClick={openOptionsPage}>
          <Icon name="settings" size={21} />
        </button>
      </header>
      <div className="results" ref={list} onKeyDown={(event) => {
        // Arrow keys move between rows when focus is on a row rather than in the search field.
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
        const rows = Array.from(list.current?.querySelectorAll<HTMLElement>('button.row-main') ?? [])
        const index = rows.indexOf(document.activeElement as HTMLElement)
        if (index === -1) return
        event.preventDefault()
        if (event.key === 'ArrowUp' && index === 0) input.current?.focus()
        else rows[index + (event.key === 'ArrowDown' ? 1 : -1)]?.focus()
      }}>
        {sections.map(({ title, icon, rows }) => rows.length > 0 && (
          <section key={title}>
            <h2 className="eyebrow"><Icon name={icon} size={14} />{title} {title !== 'Catalog' && <span>{rows.length}</span>}</h2>
            {rows.map(({ id, depth }: Row) => {
              const target = state.catalog.targetsById[id]
              if (!target && !isFolderId(state, id)) return null
              const key = title + id
              return (
                <div key={id} className={cn('result', highlightedKey === key && 'selected')}
                  data-active={active?.key === key || undefined}
                  style={{ marginLeft: Math.min(depth ?? 0, 6) * 13 }}>
                  {target
                    ? (
                      <TargetRow
                        target={target}
                        inTree={depth !== undefined}
                        onFocus={() => { setFocusedKey(key); setSelection({ key, via: 'focus' }) }}
                        onBlur={() => setFocusedKey((current) => (current === key ? null : current))}
                      />
                    )
                    : <FolderRow id={id} searching={searching} />}
                </div>
              )
            })}
          </section>
        ))}
        {sections.every(({ rows }) => !rows.length) && (
          <div className="empty-results">
            <Icon name={searching ? 'search' : 'catalog'} size={28} />
            <strong>{searching ? 'No matches' : 'Your catalog is empty'}</strong>
            <button onClick={searching ? () => changeQuery('') : openOptionsPage}>
              {searching ? 'Clear search' : 'Add targets in Settings'}
            </button>
          </div>
        )}
      </div>
      <div role="status" className="sr-only">
        {selection?.via === 'focus' ? null : active ? (
          <ActiveDescription target={state.catalog.targetsById[active.id]} position={activeIndex + 1} count={targets.length} />
        ) : 'No visible targets'}
      </div>
      <footer id="shortcuts">
        <span><kbd>↑</kbd><kbd>↓</kbd> Select</span>
        {state.preferences.switchRole.autoSubmit ? (
          <>
            <span><kbd>Enter</kbd> Switch</span>
            <span><kbd>Shift</kbd>+<kbd>Enter</kbd> Manual</span>
          </>
        ) : (
          <span><kbd>Enter</kbd> or <kbd>Shift</kbd>+<kbd>Enter</kbd> Switch manually</span>
        )}
      </footer>
    </main>
  )
}

function ActiveDescription({ target, position, count }: { target: TargetNode; position: number; count: number }) {
  const state = useAtomValue(appStateAtom)
  return `${position} of ${count}. ${targetLabel(target, getFolderPathLabel(state, target.parentId))}`
}

function Popup() {
  const hydrated = useAtomValue(hydratedAtom)
  useEffect(() => { void appActions.initialize() }, [])
  return hydrated ? <Launcher /> : <div className="launcher items-center justify-center">Loading…</div>
}

export default function App() {
  return <AppRegistryProvider><Popup /></AppRegistryProvider>
}
