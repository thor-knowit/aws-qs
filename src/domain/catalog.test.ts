import { describe, expect, it } from 'vitest'
import { buildAwsSwitchUrl, getTargetPathLabel, searchCatalog } from '@/domain/catalog'
import { defaultAppState } from '@/domain/schema'

describe('catalog domain', () => {
  it('derives full target paths', () => {
    expect(getTargetPathLabel(defaultAppState, 'target-acme-admin')).toBe('Acme Corp / Production / Admin')
  })

  it('ranks actionable target results before folders', () => {
    const results = searchCatalog(defaultAppState, 'admin')

    expect(results[0]?.type).toBe('target')
    expect(results[0]?.label).toBe('Admin')
  })

  it('returns nothing for a query that matches no text, even with pinned and recent targets', () => {
    expect(searchCatalog(defaultAppState, 'zzzz-no-such-role')).toEqual([])
  })

  it('still ranks pinned targets above equal text matches', () => {
    const results = searchCatalog(defaultAppState, 'acme-prod')
    expect(results[0]?.id).toBe('target-acme-admin')
  })

  it.each([
    ['@evil.example/x'],
    ['ec2/home'],
    ['//evil.example/x'],
    ['/\\evil.example/x'],
    [':x'],
  ])('keeps the redirect on the AWS console for destinationPath %j', (destinationPath) => {
    const target = { ...defaultAppState.catalog.targetsById['target-acme-admin'], destinationPath }
    const redirect = new URL(new URL(buildAwsSwitchUrl(target)).searchParams.get('redirect_uri')!)

    expect(redirect.origin).toBe('https://console.aws.amazon.com')
    expect(redirect.pathname).toBe('/console/home')
  })

  it('keeps a valid destinationPath with its query string', () => {
    const target = { ...defaultAppState.catalog.targetsById['target-acme-admin'], destinationPath: '/ec2/home?region=eu-west-1' }
    const redirect = new URL(buildAwsSwitchUrl(target)).searchParams.get('redirect_uri')

    expect(redirect).toBe('https://console.aws.amazon.com/ec2/home?region=eu-west-1')
  })

  it('builds deterministic AWS switch URLs', () => {
    const target = defaultAppState.catalog.targetsById['target-acme-admin']
    const url = buildAwsSwitchUrl(target)

    expect(url).toContain('https://signin.aws.amazon.com/switchrole')
    expect(url).toContain('account=123456789012')
    expect(url).toContain('roleName=AdministratorAccess')
    expect(url).toContain('redirect_uri=https%3A%2F%2Fconsole.aws.amazon.com%2Fconsole%2Fhome')
  })
})
