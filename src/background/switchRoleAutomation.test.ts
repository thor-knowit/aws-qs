// @vitest-environment-options {"url": "https://signin.aws.amazon.com/switchrole?roleName=Admin&account=123456789012"}
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OVERLAY_ID, showSwitchingOverlay } from '@/background/switchingOverlay'
import { runSwitchRoleAutomation, SWITCH_NAVIGATION_GRACE_MS } from '@/background/switchRoleAutomation'

function sessionRow(id: string, account: string, identity: string) {
  return `<div class="session"><input type="radio" name="source" id="${id}" /><label for="${id}">${account}</label><span>${identity}</span></div>`
}

function renderPage(sessions: string) {
  document.body.innerHTML = `<form><div class="sessions">${sessions}</div><button type="button" id="submit">Switch Role</button></form>`
  const submit = document.getElementById('submit') as HTMLButtonElement
  const onSubmit = vi.fn()
  submit.addEventListener('click', onSubmit)
  return onSubmit
}

async function run(automation: Parameters<typeof runSwitchRoleAutomation>[0]) {
  const done = runSwitchRoleAutomation(automation)
  await vi.advanceTimersByTimeAsync(9_000)
  return done
}

describe('runSwitchRoleAutomation', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    // jsdom does no layout; treat every element as visible.
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 10, height: 10 } as DOMRect)
    globalThis.CSS ??= { escape: (value: string) => value } as typeof CSS
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    document.body.innerHTML = ''
    document.getElementById(OVERLAY_ID)?.remove()
  })

  it('keeps polling until a late Switch Role button appears when no source is configured', async () => {
    document.body.innerHTML = '<form></form>'
    const onSubmit = vi.fn()
    setTimeout(() => {
      const button = document.createElement('button')
      button.textContent = 'Switch Role'
      button.addEventListener('click', onSubmit)
      document.querySelector('form')!.append(button)
    }, 600)

    await run({})

    expect(onSubmit).toHaveBeenCalledTimes(1)
  })

  it('selects the session whose full account id matches, ignoring ids that merely contain its digits', async () => {
    const onSubmit = renderPage(
      sessionRow('a', '1111-1111-1112', 'Admin/alice@example.com') +
        sessionRow('b', '2222-2222-2222', 'Admin/alice@example.com'),
    )

    expect(await run({ sourceAccount: '222222222222' })).toBe('switched')

    expect((document.getElementById('a') as HTMLInputElement).checked).toBe(false)
    expect((document.getElementById('b') as HTMLInputElement).checked).toBe(true)
    expect(onSubmit).toHaveBeenCalledTimes(1)
  })

  it('matches aliases as whole tokens', async () => {
    const onSubmit = renderPage(sessionRow('a', 'prod20', 'Admin') + sessionRow('b', 'prod2', 'Admin'))

    await run({ sourceAccount: 'prod2' })

    expect((document.getElementById('b') as HTMLInputElement).checked).toBe(true)
    expect((document.getElementById('a') as HTMLInputElement).checked).toBe(false)
    expect(onSubmit).toHaveBeenCalledTimes(1)
  })

  it('refuses to submit when more than one session matches', async () => {
    const onSubmit = renderPage(
      sessionRow('a', '2222-2222-2222', 'Admin/alice@example.com') +
        sessionRow('b', '2222-2222-2222', 'ReadOnly/alice@example.com'),
    )

    expect(await run({ sourceAccount: '222222222222' })).toBe('needs-you')

    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('hands the page back through the overlay when it cannot finish', async () => {
    renderPage(sessionRow('a', '2222-2222-2222', 'Admin') + sessionRow('b', '2222-2222-2222', 'Admin'))
    showSwitchingOverlay({ name: 'Admin', roleName: 'AdministratorAccess', account: 'acme-prod' })

    await run({ sourceAccount: '222222222222' })

    expect(document.getElementById(OVERLAY_ID)).toHaveAttribute('data-state', 'attention')
  })

  it('uses the role name to tell sessions in the same account apart', async () => {
    const onSubmit = renderPage(
      sessionRow('a', '2222-2222-2222', 'Admin/alice@example.com') +
        sessionRow('b', '2222-2222-2222', 'ReadOnly/alice@example.com'),
    )

    await run({ sourceAccount: '222222222222', sourceRoleName: 'ReadOnly/alice@example.com' })

    expect((document.getElementById('b') as HTMLInputElement).checked).toBe(true)
    expect(onSubmit).toHaveBeenCalledTimes(1)
  })

  it('hands the page back if AWS keeps the page after Switch Role was clicked', async () => {
    renderPage(sessionRow('a', '2222-2222-2222', 'Admin'))
    showSwitchingOverlay({ name: 'Admin', roleName: 'AdministratorAccess', account: 'acme-prod' })

    expect(await run({ sourceAccount: '222222222222' })).toBe('switched')
    expect(document.getElementById(OVERLAY_ID)).toHaveAttribute('data-state', 'switching')

    await vi.advanceTimersByTimeAsync(SWITCH_NAVIGATION_GRACE_MS)
    expect(document.getElementById(OVERLAY_ID)).toHaveAttribute('data-state', 'attention')
  })
})
