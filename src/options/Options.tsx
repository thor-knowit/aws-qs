import { useEffect, useState } from 'react'
import { APP_NAME, EMPTY_FOLDER_DRAFT, EMPTY_TARGET_DRAFT } from '@/shared/constants'
import type { FolderDraft, FolderId, NodeId, SwitchRolePreferencesDraft, TargetDraft, TargetId } from '@/shared/types'
import { getNodeChildren, getTarget, getTargetPathLabel, isFolderId, isTargetId } from '@/domain/catalog'
import { useAppStore } from '@/popup/store'
import { cn } from '@/shared/utils'
import { ActionButton, TextField } from '@/shared/components'
import { ColorField } from '@/shared/ColorField'
import { folderDraftSchema, switchRolePreferencesDraftSchema, targetDraftSchema } from '@/domain/schema'
import { validateDraft } from '@/shared/validation'

function useHashEditId(): string | null {
  const [editId, setEditId] = useState<string | null>(() => {
    const hash = globalThis.location?.hash ?? ''
    const match = hash.match(/^#edit=(.+)$/)
    return match?.[1] ?? null
  })

  useEffect(() => {
    function onHashChange() {
      const hash = globalThis.location.hash
      const match = hash.match(/^#edit=(.+)$/)
      setEditId(match?.[1] ?? null)
    }

    globalThis.addEventListener('hashchange', onHashChange)
    return () => globalThis.removeEventListener('hashchange', onHashChange)
  }, [])

  return editId
}

/* ── Sidebar tree ── */

function SidebarFolder({ folderId, selectedId, onSelect }: {
  folderId: FolderId
  selectedId: string | null
  onSelect: (id: NodeId) => void
}) {
  const state = useAppStore((s) => s.state)
  const folder = state.catalog.foldersById[folderId]
  const [expanded, setExpanded] = useState(true)
  if (!folder) return null

  const children = getNodeChildren(state, folder.id)
  const isSelected = selectedId === folderId

  return (
    <div>
      <button
        onClick={() => onSelect(folderId)}
        onDoubleClick={() => setExpanded((e) => !e)}
        className={cn(
          'flex w-full items-center gap-1.5 rounded px-2 py-1 text-left text-[13px] transition-colors',
          isSelected
            ? 'bg-zinc-800 text-zinc-100'
            : 'text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-200',
        )}
      >
        <span className="w-3 text-center text-[10px] text-zinc-600">{expanded ? '▾' : '▸'}</span>
        <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: folder.color ?? '#f59e0b' }} />
        <span className="truncate">{folder.name}</span>
      </button>
      {expanded && children.length > 0 ? (
        <div className="ml-3 border-l border-zinc-800 pl-2">
          {children.map((childId) =>
            isFolderId(state, childId) ? (
              <SidebarFolder key={childId} folderId={childId} selectedId={selectedId} onSelect={onSelect} />
            ) : isTargetId(state, childId) ? (
              <SidebarTarget key={childId} targetId={childId} selectedId={selectedId} onSelect={onSelect} />
            ) : null,
          )}
        </div>
      ) : null}
    </div>
  )
}

function SidebarTarget({ targetId, selectedId, onSelect }: {
  targetId: TargetId
  selectedId: string | null
  onSelect: (id: NodeId) => void
}) {
  const state = useAppStore((s) => s.state)
  const target = getTarget(state, targetId)
  if (!target) return null

  const isSelected = selectedId === targetId

  return (
    <button
      onClick={() => onSelect(targetId)}
      className={cn(
        'flex w-full items-center gap-1.5 rounded px-2 py-1 text-left text-[13px] transition-colors',
        isSelected
          ? 'bg-zinc-800 text-zinc-100'
          : 'text-zinc-500 hover:bg-zinc-800/50 hover:text-zinc-300',
      )}
    >
      <span className="w-3 text-center text-[9px] text-zinc-600">◆</span>
      <span className="truncate">{target.displayName}</span>
    </button>
  )
}

function Sidebar({ selectedId, onSelect, onNew }: {
  selectedId: string | null
  onSelect: (id: NodeId) => void
  onNew: (kind: 'folder' | 'target') => void
}) {
  const state = useAppStore((s) => s.state)

  return (
    <aside className="flex w-60 shrink-0 flex-col border-r border-zinc-800 bg-[#0a0a0c]">
      <div className="border-b border-zinc-800 px-3 py-2.5">
        <p className="text-[10px] uppercase tracking-widest text-zinc-500">Catalog</p>
      </div>

      <div className="flex-1 overflow-auto p-2">
        <div className="space-y-px">
          {state.catalog.rootChildIds.map((id: NodeId) =>
            isFolderId(state, id) ? (
              <SidebarFolder key={id} folderId={id} selectedId={selectedId} onSelect={onSelect} />
            ) : isTargetId(state, id) ? (
              <SidebarTarget key={id} targetId={id} selectedId={selectedId} onSelect={onSelect} />
            ) : null,
          )}
          {state.catalog.rootChildIds.length === 0 ? (
            <p className="px-2 py-3 text-[11px] text-zinc-600">No items yet.</p>
          ) : null}
        </div>
      </div>

      <div className="flex gap-1.5 border-t border-zinc-800 p-2">
        <ActionButton className="flex-1 text-[10px]" onClick={() => onNew('folder')}>+ Folder</ActionButton>
        <ActionButton className="flex-1 text-[10px]" onClick={() => onNew('target')}>+ Target</ActionButton>
      </div>
    </aside>
  )
}

/* ── Editor panels ── */

function FieldLabel({ children }: { children: string }) {
  return <span className="text-[10px] font-medium uppercase tracking-widest text-zinc-500">{children}</span>
}

function withoutFieldError(errors: Record<string, string>, field: string): Record<string, string> {
  const next = { ...errors }
  delete next[field]
  return next
}

/* ── Folder tree picker (replaces flat <select>) ── */

function FolderPickerNode({ folderId, selectedId, excludeId, onSelect }: {
  folderId: FolderId
  selectedId: FolderId | null
  excludeId?: FolderId
  onSelect: (id: FolderId | null) => void
}) {
  const state = useAppStore((s) => s.state)
  const folder = state.catalog.foldersById[folderId]
  if (!folder || folder.id === excludeId) return null

  const children = getNodeChildren(state, folder.id).filter((id) => isFolderId(state, id) && id !== excludeId)
  const isSelected = selectedId === folderId

  return (
    <div>
      <button
        type="button"
        onClick={() => onSelect(folderId)}
        className={cn(
          'flex w-full items-center gap-1.5 rounded px-2 py-1 text-left text-[13px] transition-colors',
          isSelected
            ? 'bg-zinc-700 text-zinc-100'
            : 'text-zinc-400 hover:bg-zinc-800/80 hover:text-zinc-200',
        )}
      >
        <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: folder.color ?? '#f59e0b' }} />
        <span className="truncate">{folder.name}</span>
      </button>
      {children.length > 0 ? (
        <div className="ml-3 border-l border-zinc-800 pl-2">
          {children.map((childId) => (
            <FolderPickerNode key={childId} folderId={childId} selectedId={selectedId} excludeId={excludeId} onSelect={onSelect} />
          ))}
        </div>
      ) : null}
    </div>
  )
}

function FolderTreePicker({ value, onChange, excludeId }: {
  value: FolderId | null
  onChange: (parentId: FolderId | null) => void
  excludeId?: FolderId
}) {
  const state = useAppStore((s) => s.state)
  const rootFolderIds = state.catalog.rootChildIds.filter((id) => isFolderId(state, id) && id !== excludeId)

  return (
    <div className="space-y-1">
      <FieldLabel>Parent Folder</FieldLabel>
      <div className="rounded border border-zinc-800 bg-zinc-950/60 p-1.5">
        <button
          type="button"
          onClick={() => onChange(null)}
          className={cn(
            'flex w-full items-center gap-1.5 rounded px-2 py-1 text-left text-[13px] transition-colors',
            value === null
              ? 'bg-zinc-700 text-zinc-100'
              : 'text-zinc-500 hover:bg-zinc-800/80 hover:text-zinc-300',
          )}
        >
          <span className="text-[10px] text-zinc-600">⌂</span>
          <span>Root</span>
        </button>
        {rootFolderIds.length > 0 ? (
          <div className="ml-3 border-l border-zinc-800 pl-2">
            {rootFolderIds.map((id) => (
              <FolderPickerNode key={id} folderId={id} selectedId={value} excludeId={excludeId} onSelect={onChange} />
            ))}
          </div>
        ) : null}
      </div>
    </div>
  )
}

function FolderEditorPanel({ folderId }: { folderId: FolderId }) {
  const state = useAppStore((s) => s.state)
  const updateFolder = useAppStore((s) => s.updateFolder)
  const deleteFolder = useAppStore((s) => s.deleteFolder)
  const moveNode = useAppStore((s) => s.moveNode)
  const reorderSibling = useAppStore((s) => s.reorderSibling)

  const folder = state.catalog.foldersById[folderId]
  // The panel is keyed by folder id, so the draft is seeded once per selected folder.
  const [draft, setDraft] = useState<FolderDraft>(() =>
    folder ? { name: folder.name, parentId: folder.parentId, color: folder.color } : EMPTY_FOLDER_DRAFT,
  )
  const [errors, setErrors] = useState<Record<string, string>>({})

  if (!folder) return <EmptyEditor />

  function setField<K extends keyof FolderDraft>(field: K, value: FolderDraft[K]) {
    setDraft((d) => ({ ...d, [field]: value }))
    setErrors((prev) => withoutFieldError(prev, field))
  }

  function handleSave() {
    const errs = validateDraft(folderDraftSchema, draft)
    setErrors(errs)
    if (Object.keys(errs).length > 0) return
    updateFolder(folderId, draft)
  }

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-[15px] font-medium text-zinc-100">Edit Folder</h2>
        <p className="mt-0.5 text-[12px] text-zinc-500">Modify folder properties and organization.</p>
      </div>

      <div className="space-y-3 rounded border border-zinc-800 bg-zinc-900/50 p-4">
        <label className="block space-y-1">
          <FieldLabel>Name</FieldLabel>
          <TextField value={draft.name} onChange={(e) => setField('name', e.target.value)} placeholder="Folder name" error={errors.name} />
        </label>

        <div className="space-y-1">
          <FieldLabel>Color</FieldLabel>
          <ColorField value={draft.color ?? ''} onChange={(color) => setField('color', color)} />
        </div>

        <FolderTreePicker
          value={draft.parentId}
          onChange={(parentId) => setField('parentId', parentId)}
          excludeId={folderId}
        />

        <div className="flex gap-2 pt-1">
          <ActionButton onClick={handleSave} className="flex-1">Save Changes</ActionButton>
          <ActionButton onClick={() => moveNode({ nodeId: folderId, nextParentId: draft.parentId })} className="flex-1">Move</ActionButton>
        </div>
      </div>

      <div className="flex items-center gap-1.5">
        <ActionButton onClick={() => reorderSibling(folderId, 'up')}>↑ Up</ActionButton>
        <ActionButton onClick={() => reorderSibling(folderId, 'down')}>↓ Down</ActionButton>
        <div className="flex-1" />
        <button
          onClick={() => deleteFolder(folderId)}
          className="rounded border border-rose-900/60 bg-rose-950/40 px-3 py-1.5 text-[11px] font-medium text-rose-300 transition hover:bg-rose-900/30"
        >
          Delete Folder
        </button>
      </div>
    </div>
  )
}

function TargetEditorPanel({ targetId }: { targetId: TargetId }) {
  const state = useAppStore((s) => s.state)
  const updateTarget = useAppStore((s) => s.updateTarget)
  const deleteTarget = useAppStore((s) => s.deleteTarget)
  const toggleFavorite = useAppStore((s) => s.toggleFavorite)
  const activateTarget = useAppStore((s) => s.activateTarget)
  const moveNode = useAppStore((s) => s.moveNode)
  const reorderSibling = useAppStore((s) => s.reorderSibling)

  const target = state.catalog.targetsById[targetId]
  // The panel is keyed by target id, so the draft is seeded once per selected target.
  const [draft, setDraft] = useState<TargetDraft>(() =>
    target
      ? {
          displayName: target.displayName,
          parentId: target.parentId,
          accountId: target.accountId,
          accountAlias: target.accountAlias,
          roleName: target.roleName,
          destinationPath: target.destinationPath,
          sourceAccount: target.sourceAccount,
          sourceIdentity: target.sourceIdentity,
        }
      : EMPTY_TARGET_DRAFT,
  )
  const [errors, setErrors] = useState<Record<string, string>>({})

  if (!target) return <EmptyEditor />

  function setField<K extends keyof TargetDraft>(field: K, value: TargetDraft[K]) {
    setDraft((d) => ({ ...d, [field]: value }))
    setErrors((prev) => withoutFieldError(prev, field))
  }

  function handleSave() {
    const errs = validateDraft(targetDraftSchema, draft)
    setErrors(errs)
    if (Object.keys(errs).length > 0) return
    updateTarget(targetId, draft)
  }

  const isFavorite = state.usage.favoriteTargetIds.includes(targetId)
  const pathLabel = getTargetPathLabel(state, targetId)

  return (
    <div className="space-y-5">
      <div>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-[15px] font-medium text-zinc-100">Edit Target</h2>
            <p className="mt-0.5 text-[12px] text-zinc-500">{pathLabel}</p>
          </div>
          <div className="flex gap-1.5">
            <button
              onClick={() => toggleFavorite(targetId)}
              className={cn(
                'rounded border px-2.5 py-1 text-[11px] transition',
                isFavorite ? 'border-amber-800/50 bg-amber-950/40 text-amber-300' : 'border-zinc-700 text-zinc-500 hover:border-zinc-600',
              )}
            >
              {isFavorite ? '★ Pinned' : '☆ Pin'}
            </button>
            <button
              onClick={(event) => { void activateTarget(targetId, { manual: event.shiftKey }) }}
              className="rounded bg-zinc-100 px-3 py-1 text-[11px] font-medium text-zinc-900 transition hover:bg-white"
              title="Hold Shift to use the manual AWS switch-role page."
            >
              Switch
            </button>
          </div>
        </div>
      </div>

      <div className="space-y-3 rounded border border-zinc-800 bg-zinc-900/50 p-4">
        <label className="block space-y-1">
          <FieldLabel>Display Name</FieldLabel>
          <TextField value={draft.displayName} onChange={(e) => setField('displayName', e.target.value)} placeholder="Admin" error={errors.displayName} />
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label className="block space-y-1">
            <FieldLabel>Account ID</FieldLabel>
            <TextField value={draft.accountId} onChange={(e) => setField('accountId', e.target.value)} placeholder="123456789012 or alias" error={errors.accountId} />
          </label>

          <label className="block space-y-1">
            <FieldLabel>Account Alias</FieldLabel>
            <TextField value={draft.accountAlias ?? ''} onChange={(e) => setField('accountAlias', e.target.value)} placeholder="customer-prod" error={errors.accountAlias} />
          </label>
        </div>

        <label className="block space-y-1">
          <FieldLabel>Role Name</FieldLabel>
          <TextField value={draft.roleName} onChange={(e) => setField('roleName', e.target.value)} placeholder="AdministratorAccess" error={errors.roleName} />
        </label>

        <label className="block space-y-1">
          <FieldLabel>Destination Path</FieldLabel>
          <TextField value={draft.destinationPath ?? ''} onChange={(e) => setField('destinationPath', e.target.value)} placeholder="/console/home" error={errors.destinationPath} />
        </label>

        <div className="space-y-2 rounded border border-zinc-800 bg-zinc-950/40 p-3">
          <div>
            <FieldLabel>Source Session</FieldLabel>
            <p className="mt-0.5 text-[11px] text-zinc-500">Optional. Used only when AWS asks which active session to switch from.</p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <FieldLabel>Source Account</FieldLabel>
              <TextField value={draft.sourceAccount ?? ''} onChange={(e) => setField('sourceAccount', e.target.value)} placeholder="768236070178 or alias" error={errors.sourceAccount} />
            </label>

            <label className="block space-y-1">
              <FieldLabel>Source Identity</FieldLabel>
              <TextField value={draft.sourceIdentity ?? ''} onChange={(e) => setField('sourceIdentity', e.target.value)} placeholder="MOCAdmin/thor.li@knowit.no" error={errors.sourceIdentity} />
            </label>
          </div>
        </div>

        <FolderTreePicker
          value={draft.parentId}
          onChange={(parentId) => setField('parentId', parentId)}
        />

        <div className="flex gap-2 pt-1">
          <ActionButton onClick={handleSave} className="flex-1">Save Changes</ActionButton>
          <ActionButton onClick={() => moveNode({ nodeId: targetId, nextParentId: draft.parentId })} className="flex-1">Move</ActionButton>
        </div>
      </div>

      <div className="flex items-center gap-1.5">
        <ActionButton onClick={() => reorderSibling(targetId, 'up')}>↑ Up</ActionButton>
        <ActionButton onClick={() => reorderSibling(targetId, 'down')}>↓ Down</ActionButton>
        <div className="flex-1" />
        <button
          onClick={() => deleteTarget(targetId)}
          className="rounded border border-rose-900/60 bg-rose-950/40 px-3 py-1.5 text-[11px] font-medium text-rose-300 transition hover:bg-rose-900/30"
        >
          Delete Target
        </button>
      </div>
    </div>
  )
}

function NewFolderPanel({ onCreated }: { onCreated: (id: FolderId) => void }) {
  const createFolder = useAppStore((s) => s.createFolder)
  const [draft, setDraft] = useState<FolderDraft>(EMPTY_FOLDER_DRAFT)
  const [errors, setErrors] = useState<Record<string, string>>({})

  function setField<K extends keyof FolderDraft>(field: K, value: FolderDraft[K]) {
    setDraft((d) => ({ ...d, [field]: value }))
    setErrors((prev) => withoutFieldError(prev, field))
  }

  function handleCreate() {
    const errs = validateDraft(folderDraftSchema, draft)
    setErrors(errs)
    if (Object.keys(errs).length > 0) return

    onCreated(createFolder(draft))
    setDraft(EMPTY_FOLDER_DRAFT)
    setErrors({})
  }

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-[15px] font-medium text-zinc-100">New Folder</h2>
        <p className="mt-0.5 text-[12px] text-zinc-500">Create a folder to organize your targets.</p>
      </div>

      <div className="space-y-3 rounded border border-zinc-800 bg-zinc-900/50 p-4">
        <label className="block space-y-1">
          <FieldLabel>Name</FieldLabel>
          <TextField value={draft.name} onChange={(e) => setField('name', e.target.value)} placeholder="Folder name" error={errors.name} />
        </label>

        <div className="space-y-1">
          <FieldLabel>Color</FieldLabel>
          <ColorField value={draft.color ?? ''} onChange={(color) => setField('color', color)} />
        </div>

        <FolderTreePicker
          value={draft.parentId}
          onChange={(parentId) => setField('parentId', parentId)}
        />

        <ActionButton onClick={handleCreate} className="w-full">
          Create Folder
        </ActionButton>
      </div>
    </div>
  )
}

function NewTargetPanel({ onCreated }: { onCreated: (id: TargetId) => void }) {
  const createTarget = useAppStore((s) => s.createTarget)
  const [draft, setDraft] = useState<TargetDraft>(EMPTY_TARGET_DRAFT)
  const [errors, setErrors] = useState<Record<string, string>>({})

  function setField<K extends keyof TargetDraft>(field: K, value: TargetDraft[K]) {
    setDraft((d) => ({ ...d, [field]: value }))
    setErrors((prev) => withoutFieldError(prev, field))
  }

  function handleCreate() {
    const errs = validateDraft(targetDraftSchema, draft)
    setErrors(errs)
    if (Object.keys(errs).length > 0) return

    onCreated(createTarget(draft))
    setDraft(EMPTY_TARGET_DRAFT)
    setErrors({})
  }

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-[15px] font-medium text-zinc-100">New Target</h2>
        <p className="mt-0.5 text-[12px] text-zinc-500">Add an AWS account/role switch target.</p>
      </div>

      <div className="space-y-3 rounded border border-zinc-800 bg-zinc-900/50 p-4">
        <label className="block space-y-1">
          <FieldLabel>Display Name</FieldLabel>
          <TextField value={draft.displayName} onChange={(e) => setField('displayName', e.target.value)} placeholder="Admin" error={errors.displayName} />
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label className="block space-y-1">
            <FieldLabel>Account ID</FieldLabel>
            <TextField value={draft.accountId} onChange={(e) => setField('accountId', e.target.value)} placeholder="123456789012 or alias" error={errors.accountId} />
          </label>

          <label className="block space-y-1">
            <FieldLabel>Account Alias</FieldLabel>
            <TextField value={draft.accountAlias ?? ''} onChange={(e) => setField('accountAlias', e.target.value)} placeholder="customer-prod" error={errors.accountAlias} />
          </label>
        </div>

        <label className="block space-y-1">
          <FieldLabel>Role Name</FieldLabel>
          <TextField value={draft.roleName} onChange={(e) => setField('roleName', e.target.value)} placeholder="AdministratorAccess" error={errors.roleName} />
        </label>

        <label className="block space-y-1">
          <FieldLabel>Destination Path</FieldLabel>
          <TextField value={draft.destinationPath ?? ''} onChange={(e) => setField('destinationPath', e.target.value)} placeholder="/console/home" error={errors.destinationPath} />
        </label>

        <div className="space-y-2 rounded border border-zinc-800 bg-zinc-950/40 p-3">
          <div>
            <FieldLabel>Source Session</FieldLabel>
            <p className="mt-0.5 text-[11px] text-zinc-500">Optional. Used only when AWS asks which active session to switch from.</p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <FieldLabel>Source Account</FieldLabel>
              <TextField value={draft.sourceAccount ?? ''} onChange={(e) => setField('sourceAccount', e.target.value)} placeholder="768236070178 or alias" error={errors.sourceAccount} />
            </label>

            <label className="block space-y-1">
              <FieldLabel>Source Identity</FieldLabel>
              <TextField value={draft.sourceIdentity ?? ''} onChange={(e) => setField('sourceIdentity', e.target.value)} placeholder="MOCAdmin/thor.li@knowit.no" error={errors.sourceIdentity} />
            </label>
          </div>
        </div>

        <FolderTreePicker
          value={draft.parentId}
          onChange={(parentId) => setField('parentId', parentId)}
        />

        <ActionButton onClick={handleCreate} className="w-full">
          Create Target
        </ActionButton>
      </div>
    </div>
  )
}

function ImportExportPanel({ initialBuffer = '' }: { initialBuffer?: string }) {
  const exportState = useAppStore((s) => s.exportState)
  const importState = useAppStore((s) => s.importState)
  const [buffer, setBuffer] = useState(initialBuffer)
  const [status, setStatus] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-[15px] font-medium text-zinc-100">Import / Export</h2>
        <p className="mt-0.5 text-[12px] text-zinc-500">Transfer your catalog between devices or back it up as JSON.</p>
      </div>

      <div className="space-y-3 rounded border border-zinc-800 bg-zinc-900/50 p-4">
        <textarea
          aria-label="Import export payload"
          value={buffer}
          onChange={(e) => { setBuffer(e.target.value); setError(null); setStatus(null) }}
          className="min-h-48 w-full rounded border border-zinc-800 bg-zinc-950 p-3 font-mono text-[12px] text-zinc-300 outline-none placeholder:text-zinc-600 focus:border-zinc-600"
          placeholder="Paste exported JSON here or click Export to generate it"
        />
        <div className="flex gap-2">
          <ActionButton
            onClick={() => { setBuffer(exportState()); setStatus('Exported current catalog.'); setError(null) }}
            className="flex-1"
          >
            Export JSON
          </ActionButton>
          <ActionButton
            onClick={async () => {
              try { await importState(buffer); setStatus('Imported successfully.'); setError(null) }
              catch (e) { setError(e instanceof Error ? e.message : 'Import failed.'); setStatus(null) }
            }}
            className="flex-1"
          >
            Import JSON
          </ActionButton>
        </div>
        {status ? <p className="text-[11px] text-emerald-400">{status}</p> : null}
        {error ? <p className="text-[11px] text-rose-400">{error}</p> : null}
      </div>
    </div>
  )
}

function SwitchRolePreferencesPanel() {
  const preferences = useAppStore((s) => s.state.preferences.switchRole)
  const updateSwitchRolePreferences = useAppStore((s) => s.updateSwitchRolePreferences)
  const [draft, setDraft] = useState<SwitchRolePreferencesDraft>(() => ({ ...preferences }))
  const [status, setStatus] = useState<string | null>(null)

  function setField<K extends keyof SwitchRolePreferencesDraft>(field: K, value: SwitchRolePreferencesDraft[K]) {
    setDraft((current) => ({ ...current, [field]: value }))
    setStatus(null)
  }

  function handleSave() {
    const errs = validateDraft(switchRolePreferencesDraftSchema, draft)
    if (Object.keys(errs).length > 0) return

    updateSwitchRolePreferences(draft)
    setStatus('Saved switch-role defaults.')
  }

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-[15px] font-medium text-zinc-100">Switch Defaults</h2>
        <p className="mt-0.5 text-[12px] text-zinc-500">Set global switch-role behavior. Source sessions are configured per target.</p>
      </div>

      <div className="space-y-3 rounded border border-zinc-800 bg-zinc-900/50 p-4">
        <label className="flex items-start gap-2 rounded border border-zinc-800 bg-zinc-950/50 px-3 py-2">
          <input
            type="checkbox"
            checked={draft.autoSubmit}
            onChange={(event) => setField('autoSubmit', event.target.checked)}
            className="mt-0.5 h-3.5 w-3.5 accent-zinc-100"
          />
          <span>
            <span className="block text-[13px] text-zinc-200">Auto-submit Switch Role</span>
            <span className="block text-[11px] text-zinc-500">Targets can optionally choose a source session. Hold Shift while selecting a target to leave the AWS page manual.</span>
          </span>
        </label>

        <ActionButton onClick={handleSave} className="w-full">
          Save Switch Behavior
        </ActionButton>
        {status ? <p className="text-[11px] text-emerald-400">{status}</p> : null}
      </div>
    </div>
  )
}

function StorageAlerts({ onRecover }: { onRecover: (raw: string) => void }) {
  const backup = useAppStore((s) => s.backup)
  const persistError = useAppStore((s) => s.persistError)
  const discardBackup = useAppStore((s) => s.discardBackup)
  const dismissPersistError = useAppStore((s) => s.dismissPersistError)

  if (!backup && !persistError) return null

  return (
    <div className="mb-5 space-y-2">
      {backup ? (
        <div className="rounded border border-amber-900/60 bg-amber-950/30 p-3 text-[12px] text-amber-200">
          <p>Saved data could not be read, so the catalog was reset. The unreadable data was kept as a backup.</p>
          <div className="mt-2 flex gap-2">
            <ActionButton onClick={() => onRecover(backup.raw)}>Open backup in Import</ActionButton>
            <ActionButton onClick={() => { void discardBackup() }}>Discard backup</ActionButton>
          </div>
        </div>
      ) : null}
      {persistError ? (
        <div className="flex items-start justify-between gap-3 rounded border border-rose-900/60 bg-rose-950/30 p-3 text-[12px] text-rose-200">
          <p>{persistError}</p>
          <button onClick={dismissPersistError} className="text-rose-400 hover:text-rose-200" aria-label="Dismiss">✕</button>
        </div>
      ) : null}
    </div>
  )
}

function EmptyEditor() {
  return (
    <div className="flex h-full flex-col items-center justify-center text-center">
      <p className="text-[11px] uppercase tracking-widest text-zinc-600">Select from sidebar</p>
      <p className="mt-1 text-[12px] text-zinc-700">or create a new folder / target.</p>
    </div>
  )
}

/* ── Main shell ── */

type EditorView =
  | { kind: 'folder'; id: FolderId }
  | { kind: 'target'; id: TargetId }
  | { kind: 'new-folder' }
  | { kind: 'new-target' }
  | { kind: 'import-export'; initialBuffer?: string }
  | { kind: 'switch-preferences' }
  | { kind: 'empty' }

export default function Options() {
  const initialize = useAppStore((s) => s.initialize)
  const hydrated = useAppStore((s) => s.hydrated)
  const state = useAppStore((s) => s.state)
  const hashEditId = useHashEditId()

  const [view, setView] = useState<EditorView>({ kind: 'empty' })

  useEffect(() => {
    void initialize()
  }, [initialize])

  // Sync hash-based deep link into view once hydrated (adjust state during render
  // instead of in an effect; retries until the id appears in the loaded catalog).
  const [syncedHash, setSyncedHash] = useState<string | null>(null)
  if (hydrated && hashEditId && hashEditId !== syncedHash) {
    if (hashEditId in state.catalog.foldersById) {
      setSyncedHash(hashEditId)
      setView({ kind: 'folder', id: hashEditId })
    } else if (hashEditId in state.catalog.targetsById) {
      setSyncedHash(hashEditId)
      setView({ kind: 'target', id: hashEditId })
    }
  }

  function handleSelect(id: NodeId) {
    if (isFolderId(state, id)) {
      setView({ kind: 'folder', id })
    } else if (isTargetId(state, id)) {
      setView({ kind: 'target', id })
    }
    globalThis.history.replaceState(null, '', `#edit=${id}`)
  }

  function handleNew(kind: 'folder' | 'target') {
    setView(kind === 'folder' ? { kind: 'new-folder' } : { kind: 'new-target' })
  }

  if (!hydrated) {
    return (
      <div className="flex min-h-screen items-center justify-center text-[11px] uppercase tracking-widest text-zinc-600">
        Loading…
      </div>
    )
  }

  const selectedId = view.kind === 'folder' ? view.id : view.kind === 'target' ? view.id : null

  return (
    <div className="flex min-h-screen bg-[#0c0c0e] text-zinc-100">
      <Sidebar selectedId={selectedId} onSelect={handleSelect} onNew={handleNew} />

      <main className="flex-1 overflow-auto">
        {/* Header */}
        <header className="flex items-center justify-between border-b border-zinc-800 px-6 py-3">
          <div>
            <h1 className="text-[14px] font-medium text-zinc-200">{APP_NAME}</h1>
            <p className="text-[10px] uppercase tracking-widest text-zinc-600">Settings</p>
          </div>
          <div className="flex gap-2">
            <ActionButton onClick={() => setView({ kind: 'switch-preferences' })}>Switch Defaults</ActionButton>
            <ActionButton onClick={() => setView({ kind: 'import-export' })}>Import / Export</ActionButton>
          </div>
        </header>

        {/* Editor area */}
        <div className="mx-auto max-w-xl px-6 py-6">
          <StorageAlerts onRecover={(raw) => setView({ kind: 'import-export', initialBuffer: raw })} />
          {view.kind === 'folder' ? <FolderEditorPanel key={view.id} folderId={view.id} /> : null}
          {view.kind === 'target' ? <TargetEditorPanel key={view.id} targetId={view.id} /> : null}
          {view.kind === 'new-folder' ? <NewFolderPanel onCreated={(id) => { setView({ kind: 'folder', id }); globalThis.history.replaceState(null, '', `#edit=${id}`) }} /> : null}
          {view.kind === 'new-target' ? <NewTargetPanel onCreated={(id) => { setView({ kind: 'target', id }); globalThis.history.replaceState(null, '', `#edit=${id}`) }} /> : null}
          {view.kind === 'import-export' ? <ImportExportPanel key={view.initialBuffer ?? ''} initialBuffer={view.initialBuffer} /> : null}
          {view.kind === 'switch-preferences' ? <SwitchRolePreferencesPanel /> : null}
          {view.kind === 'empty' ? <EmptyEditor /> : null}
        </div>
      </main>
    </div>
  )
}
