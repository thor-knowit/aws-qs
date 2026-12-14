import { useEffect, useMemo, useState } from 'react'
import type { FolderId, NodeId, TargetId } from '@/shared/types'
import { getFolder, getNodeChildren, getTarget, isFolderId, isTargetId, searchCatalog } from '@/domain/catalog'
import { useAppStore } from '@/popup/store'
import { cn } from '@/shared/utils'
import { openEditorForNode, openOptionsPage } from '@/shared/navigation'
import './index.css'

/* ── Search ── */

function SearchPanel() {
  const state = useAppStore((store) => store.state)
  const query = state.ui.searchQuery
  const setQuery = useAppStore((store) => store.setSearchQuery)
  const results = useMemo(() => searchCatalog(state, query), [state, query])
  const activateTarget = useAppStore((store) => store.activateTarget)
  const toggleFavorite = useAppStore((store) => store.toggleFavorite)
  const [activeIndex, setActiveIndex] = useState(0)

  // Reset the highlighted row whenever the query changes (adjust state during
  // render instead of in an effect to avoid a cascading re-render).
  const [prevQuery, setPrevQuery] = useState(query)
  if (query !== prevQuery) {
    setPrevQuery(query)
    setActiveIndex(0)
  }

  const targetResults = useMemo(() => results.filter((r) => r.type === 'target'), [results])

  return (
    <div className="px-3 pt-3 pb-1.5">
      <div className="flex items-center gap-2">
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') {
              event.preventDefault()
              setActiveIndex((current) => Math.min(current + 1, Math.max(targetResults.length - 1, 0)))
            } else if (event.key === 'ArrowUp') {
              event.preventDefault()
              setActiveIndex((current) => Math.max(current - 1, 0))
            } else if (event.key === 'Enter') {
              const hit = targetResults[activeIndex]
              if (hit) {
                event.preventDefault()
                void activateTarget(hit.id as TargetId, { manual: event.shiftKey })
              }
            } else if (event.key === 'Escape') {
              setQuery('')
            }
          }}
          placeholder="Search roles..."
          className="flex-1 border-b border-zinc-800 bg-transparent px-1 pb-2 text-[13px] text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-zinc-600"
          aria-label="Search catalog"
          autoFocus
        />
        <button
          onClick={openOptionsPage}
          className="mb-1 rounded p-1 text-zinc-600 transition hover:bg-zinc-800 hover:text-zinc-400"
          title="Settings"
        >
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
            <circle cx="8" cy="8" r="2.5" />
            <path d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.17 3.17l1.41 1.41M11.42 11.42l1.41 1.41M3.17 12.83l1.41-1.41M11.42 4.58l1.41-1.41" />
          </svg>
        </button>
      </div>

      {query ? (
        <div className="mt-1 max-h-52 overflow-auto">
          {results.map((result) => {
            const targetIndex = result.type === 'target' ? targetResults.findIndex((r) => r.id === result.id) : -1
            const isActive = targetIndex !== -1 && targetIndex === activeIndex
            const isFav = result.type === 'target' && state.usage.favoriteTargetIds.includes(result.id as TargetId)
            return (
              <div
                key={result.id}
                onMouseEnter={() => targetIndex !== -1 && setActiveIndex(targetIndex)}
                className={cn(
                  'group flex w-full items-center gap-2 rounded pr-2 transition-colors',
                  result.type === 'target' ? 'hover:bg-zinc-800/80' : 'opacity-50',
                  isActive && 'bg-zinc-800',
                )}
              >
                <button
                  onClick={(event) => {
                    if (result.type === 'target') {
                      void activateTarget(result.id as TargetId, { manual: event.shiftKey })
                    }
                  }}
                  aria-selected={isActive}
                  className="min-w-0 flex-1 px-2 py-1.5 text-left"
                >
                  <div className="flex items-center gap-2">
                    <span className="truncate text-[13px] text-zinc-100">{result.label}</span>
                    <span className="shrink-0 text-[10px] text-zinc-400">{result.type === 'target' ? result.roleName : 'folder'}</span>
                  </div>
                  <p className="truncate text-[11px] text-zinc-500">{result.path}</p>
                </button>
                {result.type === 'target' && (
                  <button
                    onClick={() => toggleFavorite(result.id as TargetId)}
                    aria-label={isFav ? 'Unpin' : 'Pin'}
                    className={cn(
                      'shrink-0 text-[11px] opacity-0 transition group-hover:opacity-100',
                      isFav ? 'text-amber-400 opacity-100' : 'text-zinc-600 hover:text-zinc-400',
                    )}
                  >
                    {isFav ? '★' : '☆'}
                  </button>
                )}
              </div>
            )
          })}
          {results.length === 0 ? (
            <p className="px-2 py-3 text-[11px] text-zinc-600">No matches</p>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

/* ── Compact target row ── */

function TargetRow({ targetId, showFolderColor }: { targetId: TargetId; showFolderColor?: boolean }) {
  const state = useAppStore((store) => store.state)
  const activateTarget = useAppStore((store) => store.activateTarget)
  const toggleFavorite = useAppStore((store) => store.toggleFavorite)
  const target = getTarget(state, targetId)

  if (!target) return null

  const isFavorite = state.usage.favoriteTargetIds.includes(targetId)
  const folderColor = showFolderColor && target.parentId ? getFolder(state, target.parentId)?.color : undefined

  return (
    <button
      onClick={(event) => { void activateTarget(targetId, { manual: event.shiftKey }) }}
      className="group flex w-full items-center gap-2 rounded px-2 py-1.5 text-left transition-colors hover:bg-zinc-800/80"
      title="Open target. Hold Shift to use the manual AWS switch-role page."
    >
      {folderColor ? (
        <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: folderColor }} />
      ) : null}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate text-[13px] text-zinc-100">{target.displayName}</span>
          <span className="text-[10px] text-zinc-400">{target.roleName}</span>
        </div>
        <p className="truncate text-[11px] text-zinc-500">{target.accountAlias ?? target.accountId}</p>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <span
          onClick={(e) => { e.stopPropagation(); toggleFavorite(targetId) }}
          className={cn(
            'rounded p-0.5 text-[11px] transition',
            isFavorite ? 'text-amber-400' : 'text-zinc-700 opacity-0 group-hover:opacity-100 hover:text-zinc-400',
          )}
        >
          {isFavorite ? '★' : '☆'}
        </span>
        <span
          onClick={(e) => { e.stopPropagation(); void openEditorForNode(targetId) }}
          className="rounded p-0.5 text-[11px] text-zinc-700 opacity-0 transition group-hover:opacity-100 hover:text-zinc-400"
        >
          ✎
        </span>
      </div>
    </button>
  )
}

/* ── Folder tree ── */

function FolderTree({ folderId }: { folderId: FolderId }) {
  const state = useAppStore((store) => store.state)
  const toggleExpanded = useAppStore((store) => store.toggleFolderExpanded)
  const folder = state.catalog.foldersById[folderId]

  if (!folder) return null

  const children = getNodeChildren(state, folder.id)
  const expanded = state.ui.expandedFolderIds.includes(folder.id)

  return (
    <div>
      <div className="group flex items-center">
        <button
          onClick={() => toggleExpanded(folder.id)}
          className="flex flex-1 items-center gap-1.5 rounded px-2 py-1 text-left transition-colors hover:bg-zinc-800/60"
        >
          <span className="w-3 text-center text-[10px] text-zinc-500">{expanded ? '▾' : '▸'}</span>
          <span className="h-2 w-2 rounded-full" style={{ backgroundColor: folder.color ?? '#f59e0b' }} />
          <span className="text-[13px] text-zinc-200">{folder.name}</span>
          <span className="text-[10px] text-zinc-500">{children.length}</span>
        </button>
        <span
          onClick={() => { void openEditorForNode(folder.id) }}
          className="mr-1 cursor-pointer rounded p-0.5 text-[10px] text-zinc-600 opacity-0 transition group-hover:opacity-100 hover:text-zinc-400"
        >
          ✎
        </span>
      </div>
      {expanded && children.length > 0 ? (
        <div className="ml-3 border-l border-zinc-800 pl-1">
          {children.map((childId) =>
            isFolderId(state, childId) ? (
              <FolderTree key={childId} folderId={childId} />
            ) : isTargetId(state, childId) ? (
              <TargetRow key={childId} targetId={childId} />
            ) : null,
          )}
        </div>
      ) : null}
    </div>
  )
}

/* ── Panels ── */

function FavoritesPanel() {
  const favorites = useAppStore((store) => store.state.usage.favoriteTargetIds)
  if (favorites.length === 0) return null

  return (
    <section className="px-1">
      <div className="flex items-center gap-2 px-2 pb-1 pt-2">
        <h2 className="text-[10px] font-medium uppercase tracking-widest text-zinc-500">Pinned</h2>
        <span className="text-[10px] text-zinc-700">{favorites.length}</span>
      </div>
      {favorites.map((targetId) => (
        <TargetRow key={targetId} targetId={targetId} showFolderColor />
      ))}
    </section>
  )
}

function RecentsPanel() {
  const recents = useAppStore((store) => store.state.usage.recentTargetIds)
  if (recents.length === 0) return null

  return (
    <section className="px-1">
      <div className="flex items-center gap-2 px-2 pb-1 pt-2">
        <h2 className="text-[10px] font-medium uppercase tracking-widest text-zinc-500">Recent</h2>
        <span className="text-[10px] text-zinc-700">{recents.length}</span>
      </div>
      {recents.map((targetId) => (
        <TargetRow key={targetId} targetId={targetId} showFolderColor />
      ))}
    </section>
  )
}

function BrowsePanel() {
  const state = useAppStore((store) => store.state)
  const rootChildren = state.catalog.rootChildIds

  if (rootChildren.length === 0) return null

  return (
    <section className="px-1">
      <div className="flex items-center gap-2 px-2 pb-1 pt-2">
        <h2 className="text-[10px] font-medium uppercase tracking-widest text-zinc-500">Catalog</h2>
      </div>
      {rootChildren.map((id: NodeId) =>
        isFolderId(state, id) ? <FolderTree key={id} folderId={id} /> : isTargetId(state, id) ? <TargetRow key={id} targetId={id} /> : null,
      )}
    </section>
  )
}

/* ── Shell ── */

function StorageNotice() {
  const backup = useAppStore((store) => store.backup)
  const persistError = useAppStore((store) => store.persistError)
  if (!backup && !persistError) return null

  return (
    <button
      onClick={openOptionsPage}
      className="block w-full border-b border-amber-900/50 bg-amber-950/30 px-3 py-1.5 text-left text-[11px] text-amber-200"
    >
      {persistError ?? 'Saved data could not be read and was backed up.'} Open Settings to review.
    </button>
  )
}

function Shell() {
  const initialize = useAppStore((store) => store.initialize)
  const hydrated = useAppStore((store) => store.hydrated)

  useEffect(() => {
    void initialize()
  }, [initialize])

  if (!hydrated) {
    return (
      <div className="flex min-h-[480px] items-center justify-center text-[11px] uppercase tracking-widest text-zinc-600">
        Loading…
      </div>
    )
  }

  return (
    <div className="min-h-[480px] bg-[#0c0c0e] pb-3">
      <StorageNotice />
      <SearchPanel />
      <div className="divide-y divide-zinc-800/60">
        <FavoritesPanel />
        <RecentsPanel />
        <BrowsePanel />
      </div>
    </div>
  )
}

export default Shell
