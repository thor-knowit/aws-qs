import { useState } from 'react'
import { getNodeChildren, searchCatalog } from '@/domain/catalog'
import { useAppStore } from '@/popup/store'
import { ActionButton, FolderIcon, Icon } from '@/shared/components'
import type { NodeId, NodeType } from '@/shared/types'
import { cn } from '@/shared/utils'

interface Selection {
  selectedId: NodeId | null
  onSelect: (id: NodeId) => void
}

function TreeItem({ id, selectedId, onSelect, path }: Selection & { id: NodeId; path?: string }) {
  const { catalog } = useAppStore((s) => s.state)
  const [expanded, setExpanded] = useState(true)
  const folder = catalog.foldersById[id]
  const target = catalog.targetsById[id]
  if (!folder && !target) return null
  const selected = id === selectedId
  const children = catalog.childrenByFolderId[id] ?? []

  return (
    <li>
      <div className={cn('tree-row', selected && 'selected')}>
        {folder && !path && (
          <button className="icon-button" aria-expanded={expanded}
            aria-label={`${expanded ? 'Collapse' : 'Expand'} ${folder.name}`}
            disabled={!children.length} onClick={() => setExpanded(!expanded)}>
            <Icon name="right" className={expanded ? 'rotate-90' : ''} />
          </button>
        )}
        <button className="tree-label" onClick={() => onSelect(id)} aria-current={selected || undefined}>
          {folder ? <FolderIcon color={folder.color} size={18} /> : <Icon name="key" className="muted" />}
          <span className="min-w-0">
            <span className="block font-semibold">{folder?.name ?? target.displayName}</span>
            {target && <span className="tree-role">{target.roleName}</span>}
            {path && <span className="block muted text-xs">{path}</span>}
          </span>
          {folder && !path && <span className="ml-auto muted text-xs">{children.length}</span>}
        </button>
      </div>
      {folder && !path && expanded && children.length > 0 && (
        <ul>
          {children.map((child) => <TreeItem key={child} id={child} selectedId={selectedId} onSelect={onSelect} />)}
        </ul>
      )}
    </li>
  )
}

export default function Sidebar({ onNew, ...selection }: Selection & { onNew: (kind: NodeType) => void }) {
  const state = useAppStore((s) => s.state)
  const [query, setQuery] = useState('')
  const root = getNodeChildren(state, null)
  const count = Object.keys(state.catalog.targetsById).length
  const results = query.trim() ? searchCatalog(state, query) : null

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
      <ul className="tree">
        {results ? results.map(({ id, path }) => <TreeItem key={id} id={id} path={path} {...selection} />)
          : root.map((id) => <TreeItem key={id} id={id} {...selection} />)}
        {!root.length || results?.length === 0 ? <li className="muted p-2">{results ? 'No matches' : 'No items yet.'}</li> : null}
      </ul>
    </aside>
  )
}
