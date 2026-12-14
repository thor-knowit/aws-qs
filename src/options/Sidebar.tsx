import { useEffect, useRef, useState } from 'react'
import { getFolderPathLabel, getNodeChildren, searchCatalog } from '@/domain/catalog'
import { useAtomValue } from '@effect/atom-react'
import { appStateAtom } from '@/popup/store'
import { ActionButton, FolderIcon, Icon } from '@/shared/components'
import type { NodeId, NodeType } from '@/shared/types'
import { cn } from '@/shared/utils'

interface Selection {
  selectedId: NodeId | null
  onSelect: (id: NodeId) => void
}

/** In filtered results, `path` is the parent folder path (the item's own name is shown above it). */
function TreeItem({ id, selectedId, onSelect, path }: Selection & { id: NodeId; path?: string }) {
  const { catalog } = useAtomValue(appStateAtom)
  const [expanded, setExpanded] = useState(true)
  const folder = catalog.foldersById[id]
  const target = catalog.targetsById[id]
  if (!folder && !target) return null
  const selected = id === selectedId
  const children = catalog.childrenByFolderId[id] ?? []
  const open = expanded && children.length > 0

  return (
    <li>
      <div className={cn('tree-row', selected && 'selected')}>
        {folder && !path && (
          <button className="icon-button" aria-expanded={children.length ? open : undefined}
            aria-label={children.length ? `${open ? 'Collapse' : 'Expand'} ${folder.name}` : `${folder.name} is empty`}
            disabled={!children.length} onClick={() => setExpanded(!expanded)}>
            <Icon name="right" className={open ? 'rotate-90' : ''} />
          </button>
        )}
        <button className="tree-label" onClick={() => onSelect(id)} aria-current={selected || undefined}>
          {folder ? <FolderIcon color={folder.color} size={18} /> : <Icon name="key" className="muted" />}
          <span className="min-w-0">
            <span className="block font-semibold">{folder?.name ?? target.displayName}</span>
            {target && <span className="tree-role">{target.roleName}</span>}
            {path && (
              <span className="block muted text-xs">
                {target ? `${target.accountAlias || target.accountId} · ${path}` : path}
              </span>
            )}
          </span>
          {folder && !path && <span className="ml-auto muted text-xs">{children.length}<span className="sr-only"> items</span></span>}
        </button>
      </div>
      {folder && !path && open && (
        <ul>
          {children.map((child) => <TreeItem key={child} id={child} selectedId={selectedId} onSelect={onSelect} />)}
        </ul>
      )}
    </li>
  )
}

export default function Sidebar({ onNew, ...selection }: Selection & { onNew: (kind: NodeType) => void }) {
  const state = useAtomValue(appStateAtom)
  const [query, setQuery] = useState('')
  const root = getNodeChildren(state, null)
  const count = Object.keys(state.catalog.targetsById).length
  const results = query.trim() ? searchCatalog(state, query) : null
  const tree = useRef<HTMLUListElement>(null)

  // Keep the selected item in view, e.g. when it was opened from the popup's edit button.
  useEffect(() => {
    tree.current?.querySelector('[aria-current]')?.scrollIntoView?.({ block: 'nearest' })
  }, [selection.selectedId])

  return (
    <aside className="sidebar panel">
      <div className="sidebar-heading">
        <div className="flex items-center justify-between">
          <h2>Catalog</h2>
          <span className="muted text-xs">{count} {count === 1 ? 'target' : 'targets'}</span>
        </div>
        <div className="relative my-3">
          <Icon name="search" className="absolute top-2.5 left-2.5 muted" />
          <input className="field" type="search" aria-label="Filter catalog" placeholder="Filter catalog"
            value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <div className="flex gap-2">
          <ActionButton className="flex-1" onClick={() => onNew('folder')}><Icon name="plus" />Folder</ActionButton>
          <ActionButton className="flex-1" onClick={() => onNew('target')}><Icon name="plus" />Target</ActionButton>
        </div>
      </div>
      <ul className="tree" ref={tree}>
        {results ? results.map(({ id }) => {
          const node = state.catalog.foldersById[id] ?? state.catalog.targetsById[id]
          return <TreeItem key={id} id={id} path={getFolderPathLabel(state, node.parentId)} {...selection} />
        })
          : root.map((id) => <TreeItem key={id} id={id} {...selection} />)}
        {!root.length || results?.length === 0 ? <li className="muted p-2">{results ? 'No matches' : 'No items yet.'}</li> : null}
      </ul>
    </aside>
  )
}
