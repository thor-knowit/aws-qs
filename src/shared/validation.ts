import { Exit, Schema, SchemaIssue } from 'effect'

const formatIssues = SchemaIssue.makeFormatterStandardSchemaV1()

/**
 * Validate a draft against a schema, returning a field → message map.
 * Field messages come from the schema's own check annotations.
 */
export function validateDraft(schema: Schema.Decoder<unknown>, draft: unknown): Record<string, string> {
  const exit = Schema.decodeUnknownExit(schema)(draft, { errors: 'all' })
  if (Exit.isSuccess(exit)) return {}

  const errors: Record<string, string> = {}
  const failure = exit.cause.reasons.find((reason) => reason._tag === 'Fail')
  if (!failure || !Schema.isSchemaError(failure.error)) throw new Error('Unexpected validation failure', { cause: exit.cause })
  for (const { path, message } of formatIssues(failure.error.issue).issues) {
    const field = (path ?? []).map(String).join('.')
    errors[field] ??= message
  }
  return errors
}
