import { Effect, Schema } from 'effect'
import { DESTINATION_PATH_PATTERN, STORAGE_VERSION } from '@/shared/constants'
import { findFolderCycle } from '@/domain/integrity'
import type {
  AppStorageState,
  CatalogState,
  FolderDraft,
  FolderNode,
  SwitchRolePreferencesDraft,
  TargetDraft,
  TargetNode,
} from '@/shared/types'

const ACCOUNT_ID_PATTERN = /^(\d{12}|[a-z0-9][a-z0-9-]{1,61}[a-z0-9])$/

const required = Schema.isNonEmpty({ message: 'Required' })
const NonEmpty = Schema.String.check(required)
/** Drafts are trimmed before they are checked and stored. */
const TrimmedNonEmpty = Schema.Trim.check(required)
const AccountId = Schema.String.check(Schema.isPattern(ACCOUNT_ID_PATTERN, { message: '12-digit ID or account alias' }))
const Ids = Schema.mutable(Schema.Array(Schema.String))
const NullableId = Schema.NullOr(Schema.String)

const folderSchema = Schema.Struct({
  id: Schema.String,
  type: Schema.Literal('folder'),
  name: NonEmpty,
  parentId: NullableId,
  color: Schema.optional(Schema.String),
})

const targetSchema = Schema.Struct({
  id: Schema.String,
  type: Schema.Literal('target'),
  parentId: NullableId,
  displayName: NonEmpty,
  accountId: AccountId,
  accountAlias: Schema.optional(Schema.String),
  roleName: NonEmpty,
  destinationPath: Schema.optional(Schema.String),
  sourceAccount: Schema.optional(Schema.String),
  sourceIdentity: Schema.optional(Schema.String),
})

const catalogSchema = Schema.Struct({
  foldersById: Schema.Record(Schema.String, folderSchema),
  targetsById: Schema.Record(Schema.String, targetSchema),
  childrenByFolderId: Schema.Record(Schema.String, Ids),
  rootChildIds: Ids,
}).check(Schema.makeFilter((catalog: CatalogState) => {
  // A parent cycle would hang every tree walk, so it is never accepted.
  const cycle = findFolderCycle(catalog)
  return cycle ? { path: ['foldersById', cycle], issue: `Folder "${cycle}" is nested inside itself` } : undefined
}))

const usageSchema = Schema.Struct({
  favoriteTargetIds: Ids,
  recentTargetIds: Ids,
  launchCountByTargetId: Schema.Record(Schema.String, Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))),
  lastLaunchedAtByTargetId: Schema.Record(Schema.String, Schema.String),
})

const preferencesSchema = Schema.Struct({
  switchRole: Schema.Struct({
    autoSubmit: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(true))),
  }).pipe(Schema.withDecodingDefault(Effect.succeed({}))),
})

const uiSchema = Schema.Struct({
  expandedFolderIds: Ids,
  searchQuery: Schema.String,
  selectedTargetId: NullableId,
})

export const appStorageSchema = Schema.Struct({
  schemaVersion: Schema.Int.pipe(Schema.withDecodingDefault(Effect.succeed(STORAGE_VERSION))),
  catalog: catalogSchema,
  usage: usageSchema,
  preferences: preferencesSchema.pipe(Schema.withDecodingDefault(Effect.succeed({}))),
  ui: uiSchema,
})

export const folderDraftSchema = Schema.Struct({
  name: TrimmedNonEmpty,
  parentId: NullableId,
  color: Schema.optional(Schema.String),
})

export const targetDraftSchema = Schema.Struct({
  displayName: TrimmedNonEmpty,
  parentId: NullableId,
  accountId: AccountId,
  accountAlias: Schema.optional(Schema.String),
  roleName: TrimmedNonEmpty,
  destinationPath: Schema.optional(Schema.Trim.check(Schema.makeFilter(
    (value: string) => value === '' || DESTINATION_PATH_PATTERN.test(value),
    { message: 'Must be a console path starting with /' },
  ))),
  sourceAccount: Schema.optional(Schema.Trim),
  sourceIdentity: Schema.optional(Schema.Trim),
})

export const switchRolePreferencesDraftSchema = Schema.Struct({
  autoSubmit: Schema.Boolean,
})

// Decoders throw a SchemaError (an Error) on invalid input; the parsed types must match the app's own types.
// All issues, not just the first, so a rejected import explains everything wrong with it.
export const decodeAppState: (value: unknown) => AppStorageState = Schema.decodeUnknownSync(appStorageSchema, { errors: 'all' })
export const decodeFolderDraft: (value: unknown) => FolderDraft = Schema.decodeUnknownSync(folderDraftSchema)
export const decodeTargetDraft: (value: unknown) => TargetDraft = Schema.decodeUnknownSync(targetDraftSchema)
export const decodeSwitchRolePreferencesDraft: (value: unknown) => SwitchRolePreferencesDraft =
  Schema.decodeUnknownSync(switchRolePreferencesDraftSchema)

function createFolder(id: string, name: string, parentId: string | null, color?: string): FolderNode {
  return { id, type: 'folder', name, parentId, color }
}

function createTarget(
  id: string,
  displayName: string,
  parentId: string | null,
  accountId: string,
  roleName: string,
  accountAlias?: string,
  destinationPath?: string,
  sourceAccount?: string,
  sourceIdentity?: string,
): TargetNode {
  return {
    id,
    type: 'target',
    parentId,
    displayName,
    accountId,
    accountAlias,
    roleName,
    destinationPath,
    sourceAccount,
    sourceIdentity,
  }
}

export const seedCatalog: CatalogState = {
  foldersById: {
    'folder-acme': createFolder('folder-acme', 'Acme Corp', null, '#f59e0b'),
    'folder-acme-prod': createFolder('folder-acme-prod', 'Production', 'folder-acme', '#f97316'),
    'folder-acme-stage': createFolder('folder-acme-stage', 'Staging', 'folder-acme', '#38bdf8'),
    'folder-beta': createFolder('folder-beta', 'Beta Retail', null, '#22c55e'),
    'folder-beta-eu': createFolder('folder-beta-eu', 'EU West', 'folder-beta', '#84cc16'),
  },
  targetsById: {
    'target-acme-admin': createTarget(
      'target-acme-admin',
      'Admin',
      'folder-acme-prod',
      '123456789012',
      'AdministratorAccess',
      'acme-prod',
      '/console/home',
    ),
    'target-acme-readonly': createTarget(
      'target-acme-readonly',
      'Read Only',
      'folder-acme-prod',
      '123456789012',
      'ReadOnlyAccess',
      'acme-prod',
      '/cloudwatch/home',
    ),
    'target-acme-devops': createTarget(
      'target-acme-devops',
      'DevOps',
      'folder-acme-stage',
      '210987654321',
      'PowerUserAccess',
      'acme-stage',
      '/systems-manager/home',
    ),
    'target-beta-support': createTarget(
      'target-beta-support',
      'Support',
      'folder-beta-eu',
      '345678901234',
      'SupportEngineer',
      'beta-eu',
      '/support/home',
    ),
  },
  childrenByFolderId: {
    'folder-acme': ['folder-acme-prod', 'folder-acme-stage'],
    'folder-acme-prod': ['target-acme-admin', 'target-acme-readonly'],
    'folder-acme-stage': ['target-acme-devops'],
    'folder-beta': ['folder-beta-eu'],
    'folder-beta-eu': ['target-beta-support'],
  },
  rootChildIds: ['folder-acme', 'folder-beta'],
}

export const defaultAppState: AppStorageState = {
  schemaVersion: STORAGE_VERSION,
  catalog: seedCatalog,
  usage: {
    favoriteTargetIds: ['target-acme-admin', 'target-beta-support'],
    recentTargetIds: ['target-acme-devops', 'target-acme-admin', 'target-beta-support'],
    launchCountByTargetId: {
      'target-acme-admin': 14,
      'target-acme-readonly': 6,
      'target-acme-devops': 9,
      'target-beta-support': 5,
    },
    lastLaunchedAtByTargetId: {
      'target-acme-admin': '2026-04-22T09:00:00.000Z',
      'target-acme-readonly': '2026-04-21T15:00:00.000Z',
      'target-acme-devops': '2026-04-22T08:45:00.000Z',
      'target-beta-support': '2026-04-20T14:15:00.000Z',
    },
  },
  preferences: {
    switchRole: {
      autoSubmit: true,
    },
  },
  ui: {
    expandedFolderIds: ['folder-acme', 'folder-acme-prod', 'folder-beta'],
    searchQuery: '',
    selectedTargetId: 'target-acme-admin',
  },
}

export function parseAppState(value: unknown): AppStorageState {
  return decodeAppState(value)
}
