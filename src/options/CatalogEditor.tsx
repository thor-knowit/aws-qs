import { useRef, useState, type ReactNode } from 'react'
import { getFolderPath, getNodeChildren } from '@/domain/catalog'
import { isSelfOrDescendant } from '@/domain/integrity'
import { folderDraftSchema, targetDraftSchema } from '@/domain/schema'
import { useAppStore } from '@/popup/store'
import { ColorField } from '@/shared/ColorField'
import { ActionButton, FolderIcon, Icon, TextField } from '@/shared/components'
import { EMPTY_FOLDER_DRAFT, EMPTY_TARGET_DRAFT } from '@/shared/constants'
import type { FolderDraft, FolderNode, NodeId, TargetDraft, TargetNode } from '@/shared/types'
import { validateDraft } from '@/shared/validation'

type CatalogNode = FolderNode | TargetNode
type OnSelect = (id: NodeId | null) => void

function ParentFolder({ value, onChange, exclude }: {
  value: string | null
  onChange: (value: string | null) => void
  exclude?: string
}) {
  const state = useAppStore((s) => s.state)
  const folders = Object.values(state.catalog.foldersById)
    .filter(({ id }) => !exclude || !isSelfOrDescendant(state.catalog, exclude, id))
    .map(({ id }) => ({ id, path: getFolderPath(state, id).join(' / ') }))
    .sort((a, b) => a.path.localeCompare(b.path))

  return (
    <label>
      <span className="field-label">Parent folder</span>
      <select className="field" value={value ?? ''} onChange={(event) => onChange(event.target.value || null)}>
        <option value="">Root</option>
        {folders.map(({ id, path }) => <option key={id} value={id}>{path}</option>)}
      </select>
    </label>
  )
}

function DangerZone({ node, onSelect }: { node: CatalogNode; onSelect: OnSelect }) {
  const state = useAppStore((s) => s.state)
  const deleteFolder = useAppStore((s) => s.deleteFolder)
  const deleteTarget = useAppStore((s) => s.deleteTarget)
  const dialog = useRef<HTMLDialogElement>(null)
  const name = node.type === 'folder' ? node.name : node.displayName
  const hasChildren = node.type === 'folder' && getNodeChildren(state, node.id).length > 0
  const description = hasChildren
    ? 'This permanently removes the folder and all targets and subfolders inside it.'
    : `This permanently removes the ${node.type} from your catalog.`

  return (
    <section className="danger-zone">
      <div>
        <h3 className="font-semibold">Danger zone</h3>
        <p>{description}</p>
      </div>
      <ActionButton className="destructive" onClick={() => dialog.current?.showModal()}>
        <Icon name="trash" />Delete {node.type}
      </ActionButton>
      <dialog ref={dialog} aria-labelledby="confirm-title" aria-describedby="confirm-detail">
        <h2 id="confirm-title">Delete “{name}”?</h2>
        <p id="confirm-detail" className="my-4">{description} This can’t be undone.</p>
        <div className="flex flex-wrap justify-end gap-2">
          <ActionButton autoFocus onClick={() => dialog.current?.close()}>Cancel</ActionButton>
          <ActionButton className="destructive" onClick={() => {
            dialog.current?.close()
            if (node.type === 'folder') deleteFolder(node.id)
            else deleteTarget(node.id)
            onSelect(node.parentId)
          }}>
            {hasChildren ? 'Delete folder and contents' : 'Confirm deletion'}
          </ActionButton>
        </div>
      </dialog>
    </section>
  )
}

function TargetActions({ target }: { target: TargetNode }) {
  const state = useAppStore((s) => s.state)
  const toggleFavorite = useAppStore((s) => s.toggleFavorite)
  const activateTarget = useAppStore((s) => s.activateTarget)
  const pinned = state.usage.favoriteTargetIds.includes(target.id)
  return (
    <div className="flex gap-2">
      <ActionButton onClick={() => toggleFavorite(target.id)} aria-pressed={pinned}>
        <Icon name="star" className={pinned ? 'starred' : ''} />{pinned ? 'Pinned' : 'Pin'}
      </ActionButton>
      <ActionButton onClick={(event) => void activateTarget(target.id, { manual: event.shiftKey })}
        title="Switch using saved settings. Hold Shift to switch manually.">
        Switch <Icon name="launch" size={14} />
      </ActionButton>
    </div>
  )
}

function OrderControls({ node }: { node: CatalogNode }) {
  const state = useAppStore((s) => s.state)
  const reorderSibling = useAppStore((s) => s.reorderSibling)
  const siblings = getNodeChildren(state, node.parentId)
  const index = siblings.indexOf(node.id)
  return (
    <div className="flex items-center gap-1">
      <span className="muted mr-1 text-[13px]">Order {index + 1} of {siblings.length}</span>
      <button type="button" className="icon-button" disabled={index <= 0} title="Move up" aria-label="Move up"
        onClick={() => reorderSibling(node.id, 'up')}><Icon name="up" /></button>
      <button type="button" className="icon-button" disabled={index >= siblings.length - 1} title="Move down" aria-label="Move down"
        onClick={() => reorderSibling(node.id, 'down')}><Icon name="down" /></button>
    </div>
  )
}

function Editor({ kind, node, onSelect, onSave, children }: {
  kind: CatalogNode['type']
  node?: CatalogNode
  onSelect: OnSelect
  onSave: () => boolean
  children: ReactNode
}) {
  const state = useAppStore((s) => s.state)
  const persistError = useAppStore((s) => s.persistError)
  const [saved, setSaved] = useState(false)
  const parent = node?.parentId ? state.catalog.foldersById[node.parentId] : null
  return (
    <>
      <div className="panel">
        <header className="panel-heading">
          <div>
            <h2>{node ? 'Edit' : 'New'} {kind}</h2>
            {node && (
              <p className="flex items-center gap-1.5">
                <FolderIcon color={parent?.color} size={15} />
                {getFolderPath(state, node.parentId).join(' / ') || 'Root'}
              </p>
            )}
          </div>
          {node?.type === 'target' && <TargetActions target={node} />}
        </header>
        <form noValidate onChange={() => setSaved(false)} onSubmit={(event) => {
          event.preventDefault()
          const form = event.currentTarget
          const valid = onSave()
          setSaved(valid)
          if (!valid) requestAnimationFrame(() => form.querySelector<HTMLElement>('[aria-invalid=true]')?.focus())
        }}>
          {children}
          <footer className="panel-actions">
            {node && <OrderControls node={node} />}
            <span className="ml-auto saved" role="status">{saved && !persistError && 'Changes saved'}</span>
            <ActionButton type="submit" className="primary">{node ? 'Save changes' : `Create ${kind}`}</ActionButton>
          </footer>
        </form>
      </div>
      {node && <DangerZone node={node} onSelect={onSelect} />}
    </>
  )
}

export function FolderEditor({ folder, onSelect }: { folder?: FolderNode; onSelect: OnSelect }) {
  const updateFolder = useAppStore((s) => s.updateFolder)
  const createFolder = useAppStore((s) => s.createFolder)
  const [draft, setDraft] = useState<FolderDraft>(folder ?? EMPTY_FOLDER_DRAFT)
  const [error, setError] = useState<string>()

  function save() {
    const errors = validateDraft(folderDraftSchema, draft)
    setError(errors.name)
    if (errors.name) return false
    if (folder) updateFolder(folder.id, draft)
    else onSelect(createFolder(draft))
    return true
  }

  return (
    <Editor kind="folder" node={folder} onSave={save} onSelect={onSelect}>
      <div className="panel-body grid gap-5">
        <TextField label="Name" value={draft.name} placeholder="Folder name" error={error}
          onChange={(e) => { setDraft({ ...draft, name: e.target.value }); setError(undefined) }} />
        <ParentFolder exclude={folder?.id} value={draft.parentId} onChange={(parentId) => setDraft({ ...draft, parentId })} />
        <ColorField value={draft.color ?? ''} onChange={(color) => setDraft({ ...draft, color })} />
      </div>
    </Editor>
  )
}

export function TargetEditor({ target, onSelect }: { target?: TargetNode; onSelect: OnSelect }) {
  const updateTarget = useAppStore((s) => s.updateTarget)
  const createTarget = useAppStore((s) => s.createTarget)
  const [draft, setDraft] = useState<TargetDraft>(target ?? EMPTY_TARGET_DRAFT)
  const [errors, setErrors] = useState<Record<string, string>>({})

  function save() {
    const errors = validateDraft(targetDraftSchema, draft)
    setErrors(errors)
    if (Object.keys(errors).length) return false
    if (target) updateTarget(target.id, draft)
    else onSelect(createTarget(draft))
    return true
  }

  function field(key: Exclude<keyof TargetDraft, 'parentId'>, label: string, placeholder: string) {
    return (
      <TextField label={label} placeholder={placeholder} value={draft[key] ?? ''} error={errors[key]}
        onChange={(event) => {
          setDraft({ ...draft, [key]: event.target.value })
          setErrors({ ...errors, [key]: '' })
        }} />
    )
  }

  return (
    <Editor kind="target" node={target} onSave={save} onSelect={onSelect}>
      <div className="panel-body fields">
        {field('displayName', 'Display name', 'Admin')}
        {field('roleName', 'Role name', 'AdministratorAccess')}
        {field('accountId', 'Account ID', '123456789012 or alias')}
        {field('accountAlias', 'Account alias (optional)', 'customer-prod')}
        {field('destinationPath', 'Destination path (optional)', '/console/home')}
        <ParentFolder value={draft.parentId} onChange={(parentId) => setDraft({ ...draft, parentId })} />
      </div>
      <section className="panel-body source">
        <h3>Source session <span className="muted font-normal">(optional)</span></h3>
        <p className="muted mb-4 mt-1 text-[13px]">Used when AWS asks which active session to switch from.</p>
        <div className="fields">
          {field('sourceAccount', 'Source account', 'Account ID or alias')}
          {field('sourceIdentity', 'Source identity', 'Role/user@example.com')}
        </div>
      </section>
    </Editor>
  )
}
