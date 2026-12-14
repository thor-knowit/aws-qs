import { describe, expect, it } from 'vitest'
import { defaultAppState } from '@/domain/schema'
import {
  createFolder,
  createTarget,
  deleteFolder,
  deleteTarget,
  exportCatalogState,
  importCatalogState,
  moveNode,
  toggleFavorite,
  toggleFolderExpanded,
  updateSwitchRolePreferences,
  updateFolder,
} from '@/domain/mutations'

describe('catalog mutations', () => {
  it('creates a folder under a parent and auto-expands it', () => {
    const next = createFolder(defaultAppState, {
      name: 'New Team',
      parentId: 'folder-acme',
    })

    const created = Object.values(next.catalog.foldersById).find((f) => f.name === 'New Team')
    expect(created).toBeTruthy()
    expect(next.catalog.childrenByFolderId['folder-acme']).toContain(created!.id)
    expect(next.ui.expandedFolderIds).toContain('folder-acme')
  })

  it('validates target account id format', () => {
    // Too short (under 3 chars)
    expect(() =>
      createTarget(defaultAppState, {
        displayName: 'Bad',
        parentId: null,
        accountId: 'ab',
        roleName: 'Role',
      }),
    ).toThrow()

    // Invalid characters (uppercase, spaces)
    expect(() =>
      createTarget(defaultAppState, {
        displayName: 'Bad',
        parentId: null,
        accountId: 'INVALID ID!',
        roleName: 'Role',
      }),
    ).toThrow()

    // Valid 12-digit account ID should pass
    expect(() =>
      createTarget(defaultAppState, {
        displayName: 'Good',
        parentId: null,
        accountId: '123456789012',
        roleName: 'Role',
      }),
    ).not.toThrow()

    // Valid account alias should pass
    expect(() =>
      createTarget(defaultAppState, {
        displayName: 'Good',
        parentId: null,
        accountId: 'my-account-alias',
        roleName: 'Role',
      }),
    ).not.toThrow()
  })

  it('creates a target and adds it to the parent folder', () => {
    const next = createTarget(defaultAppState, {
      displayName: 'Auditor',
      parentId: 'folder-beta-eu',
      accountId: '999888777666',
      roleName: 'AuditRole',
    })

    const created = Object.values(next.catalog.targetsById).find((t) => t.displayName === 'Auditor')
    expect(created).toBeTruthy()
    expect(next.catalog.childrenByFolderId['folder-beta-eu']).toContain(created!.id)
  })

  it('moves a target between folders', () => {
    const next = moveNode(defaultAppState, {
      nodeId: 'target-acme-admin',
      nextParentId: 'folder-beta-eu',
    })

    expect(next.catalog.targetsById['target-acme-admin'].parentId).toBe('folder-beta-eu')
    expect(next.catalog.childrenByFolderId['folder-acme-prod']).not.toContain('target-acme-admin')
    expect(next.catalog.childrenByFolderId['folder-beta-eu']).toContain('target-acme-admin')
  })

  it('prevents a folder from becoming its own parent', () => {
    expect(() =>
      moveNode(defaultAppState, { nodeId: 'folder-acme', nextParentId: 'folder-acme' }),
    ).toThrow()
  })

  it('deleting a folder removes descendants and cleans expanded state', () => {
    const expanded = toggleFolderExpanded(defaultAppState, 'folder-acme-stage')
    const next = deleteFolder(expanded, 'folder-acme')

    expect(next.catalog.foldersById['folder-acme']).toBeUndefined()
    expect(next.catalog.foldersById['folder-acme-prod']).toBeUndefined()
    expect(next.catalog.targetsById['target-acme-admin']).toBeUndefined()
    expect(next.ui.expandedFolderIds).not.toContain('folder-acme')
    expect(next.ui.expandedFolderIds).not.toContain('folder-acme-stage')
    expect(next.catalog.rootChildIds).not.toContain('folder-acme')
  })

  it('deleting a target removes it from favorites and recents', () => {
    const next = deleteTarget(defaultAppState, 'target-acme-admin')

    expect(next.catalog.targetsById['target-acme-admin']).toBeUndefined()
    expect(next.usage.favoriteTargetIds).not.toContain('target-acme-admin')
    expect(next.usage.recentTargetIds).not.toContain('target-acme-admin')
  })

  it('toggleFavorite adds and removes targets', () => {
    const withFav = toggleFavorite(defaultAppState, 'target-acme-readonly')
    expect(withFav.usage.favoriteTargetIds).toContain('target-acme-readonly')

    const withoutFav = toggleFavorite(withFav, 'target-acme-readonly')
    expect(withoutFav.usage.favoriteTargetIds).not.toContain('target-acme-readonly')
  })

  it('updates switch-role behavior', () => {
    const next = updateSwitchRolePreferences(defaultAppState, {
      autoSubmit: false,
    })

    expect(next.preferences.switchRole.autoSubmit).toBe(false)
  })

  it('stores optional source-session matching per target', () => {
    const next = createTarget(defaultAppState, {
      displayName: 'Auditor',
      parentId: 'folder-beta-eu',
      accountId: '999888777666',
      roleName: 'AuditRole',
      sourceAccount: '111122223333',
      sourceIdentity: 'MOCAdmin/thor.li@knowit.no',
    })

    const created = Object.values(next.catalog.targetsById).find((t) => t.displayName === 'Auditor')
    expect(created?.sourceAccount).toBe('111122223333')
    expect(created?.sourceIdentity).toBe('MOCAdmin/thor.li@knowit.no')
  })

  it('renaming a folder preserves its expanded state', () => {
    const expanded = toggleFolderExpanded(defaultAppState, 'folder-acme-stage')
    const renamed = updateFolder(expanded, 'folder-acme-stage', {
      name: 'QA',
      parentId: 'folder-acme',
    })

    expect(renamed.ui.expandedFolderIds).toContain('folder-acme-stage')
    expect(renamed.catalog.foldersById['folder-acme-stage'].name).toBe('QA')
  })

  it('export then import round-trips the catalog', () => {
    const payload = exportCatalogState(defaultAppState)
    const restored = importCatalogState(defaultAppState, payload)

    expect(restored.catalog.rootChildIds).toEqual(defaultAppState.catalog.rootChildIds)
    expect(Object.keys(restored.catalog.targetsById).sort()).toEqual(
      Object.keys(defaultAppState.catalog.targetsById).sort(),
    )
    expect(restored.preferences.switchRole.autoSubmit).toBe(true)
    expect(restored.ui.expandedFolderIds).toEqual([])
  })

  it('rejects malformed import JSON', () => {
    expect(() => importCatalogState(defaultAppState, 'not json')).toThrow()
  })

  it('rejects semantically invalid import payloads', () => {
    const badPayload = JSON.stringify({
      schemaVersion: 1,
      catalog: { foldersById: {}, targetsById: { x: { id: 'x' } }, childrenByFolderId: {}, rootChildIds: [] },
      usage: defaultAppState.usage,
    })

    expect(() => importCatalogState(defaultAppState, badPayload)).toThrow()
  })

  it('creates folders and targets under a caller-provided id', () => {
    const withFolder = createFolder(defaultAppState, { name: 'Production', parentId: null }, 'folder-new')
    expect(withFolder.catalog.foldersById['folder-new']?.name).toBe('Production')

    const withTarget = createTarget(
      withFolder,
      { displayName: 'Admin', parentId: 'folder-new', accountId: '123456789012', roleName: 'Admin' },
      'target-new',
    )
    expect(withTarget.catalog.childrenByFolderId['folder-new']).toEqual(['target-new'])
  })

  it('rejects destination paths that are not root-relative console paths', () => {
    const draft = { displayName: 'X', parentId: null, accountId: '123456789012', roleName: 'R' }
    expect(() => createTarget(defaultAppState, { ...draft, destinationPath: '@evil.example/x' })).toThrow()
    expect(() => createTarget(defaultAppState, { ...draft, destinationPath: '//evil.example' })).toThrow()

    const blank = createTarget(defaultAppState, { ...draft, destinationPath: '' }, 'target-blank')
    expect(blank.catalog.targetsById['target-blank']?.destinationPath).toBeUndefined()
  })

  it('refuses to move a folder into its own subfolder', () => {
    expect(() => moveNode(defaultAppState, { nodeId: 'folder-acme', nextParentId: 'folder-acme-prod' })).toThrow()
    expect(() =>
      updateFolder(defaultAppState, 'folder-acme', { name: 'Acme Corp', parentId: 'folder-acme-prod' }),
    ).toThrow()
  })

  it('rejects imports whose folders form a cycle', () => {
    const payload = JSON.parse(exportCatalogState(defaultAppState))
    payload.catalog.foldersById['folder-acme'].parentId = 'folder-acme-prod'
    payload.catalog.rootChildIds = ['folder-beta']
    payload.catalog.childrenByFolderId['folder-acme-prod'].push('folder-acme')

    expect(() => importCatalogState(defaultAppState, JSON.stringify(payload))).toThrow(/nested inside itself/)
  })

  it('rejects imports whose child lists reference missing nodes', () => {
    const payload = JSON.parse(exportCatalogState(defaultAppState))
    payload.catalog.rootChildIds.push('folder-ghost')

    expect(() => importCatalogState(defaultAppState, JSON.stringify(payload))).toThrow(/does not exist/)
  })

  it('rejects import payloads without a catalog', () => {
    expect(() => importCatalogState(defaultAppState, '{}')).toThrow(/exported catalog/)
    expect(() => importCatalogState(defaultAppState, 'null')).toThrow(/exported catalog/)
  })

  it('drops usage entries for targets that are not in the imported catalog', () => {
    const payload = JSON.parse(exportCatalogState(defaultAppState))
    delete payload.usage
    payload.catalog = {
      foldersById: {},
      targetsById: { 'target-only': { ...payload.catalog.targetsById['target-acme-admin'], id: 'target-only', parentId: null } },
      childrenByFolderId: {},
      rootChildIds: ['target-only'],
    }

    const next = importCatalogState(defaultAppState, JSON.stringify(payload))
    expect(next.usage.favoriteTargetIds).toEqual([])
    expect(next.usage.recentTargetIds).toEqual([])
    expect(next.usage.launchCountByTargetId).toEqual({})
  })
})
