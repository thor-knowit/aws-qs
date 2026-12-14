import type { CatalogState, FolderId } from '@/shared/types'

/** Returns the id of a folder whose parent chain loops back on itself, or null. */
export function findFolderCycle(catalog: CatalogState): FolderId | null {
  for (const start of Object.keys(catalog.foldersById)) {
    const seen = new Set<FolderId>()
    let current: FolderId | null = start

    while (current) {
      if (seen.has(current)) return start
      seen.add(current)
      current = catalog.foldersById[current]?.parentId ?? null
    }
  }

  return null
}

/** True when `candidateId` is `folderId` itself or sits anywhere beneath it. */
export function isSelfOrDescendant(catalog: CatalogState, folderId: FolderId, candidateId: FolderId | null): boolean {
  const seen = new Set<FolderId>()
  let current = candidateId

  while (current && !seen.has(current)) {
    if (current === folderId) return true
    seen.add(current)
    current = catalog.foldersById[current]?.parentId ?? null
  }

  return false
}

/** Full structural check for imported catalogs. Returns a readable problem, or null when consistent. */
export function findCatalogIntegrityIssue(catalog: CatalogState): string | null {
  const { foldersById, targetsById, childrenByFolderId, rootChildIds } = catalog

  for (const [id, folder] of Object.entries(foldersById)) {
    if (folder.id !== id) return `Folder key "${id}" does not match its id "${folder.id}"`
    if (id in targetsById) return `"${id}" is both a folder and a target`
  }
  for (const [id, target] of Object.entries(targetsById)) {
    if (target.id !== id) return `Target key "${id}" does not match its id "${target.id}"`
  }

  const owner = new Map<string, FolderId | null>()
  const lists: Array<[FolderId | null, string[]]> = [[null, rootChildIds], ...Object.entries(childrenByFolderId)]

  for (const [parentId, childIds] of lists) {
    if (parentId !== null && !(parentId in foldersById)) return `Children listed for unknown folder "${parentId}"`

    for (const childId of childIds) {
      const node = foldersById[childId] ?? targetsById[childId]
      if (!node) return `"${childId}" is listed as a child but does not exist`
      if (owner.has(childId)) return `"${childId}" is listed under more than one parent`
      if (node.parentId !== parentId) return `"${childId}" is listed under a different parent than its parentId`
      owner.set(childId, parentId)
    }
  }

  for (const id of [...Object.keys(foldersById), ...Object.keys(targetsById)]) {
    if (!owner.has(id)) return `"${id}" is not listed under its parent`
  }

  const cycle = findFolderCycle(catalog)
  if (cycle) return `Folder "${cycle}" is nested inside itself`

  return null
}
