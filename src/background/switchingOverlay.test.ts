// @vitest-environment-options {"url": "https://signin.aws.amazon.com/switchrole?roleName=Admin&account=123456789012"}
import { afterEach, describe, expect, it, vi } from 'vitest'
import { OVERLAY_ID, OVERLAY_WATCHDOG_MS, showSwitchingOverlay } from './switchingOverlay'

const target = { name: 'Admin', roleName: 'AdministratorAccess', account: 'acme-prod · 123456789012' }
const overlay = () => document.getElementById(OVERLAY_ID)
const shadow = () => overlay()!.shadowRoot!

describe('showSwitchingOverlay', () => {
  afterEach(() => {
    vi.useRealTimers()
    overlay()?.remove()
  })

  it('shows which role it is switching to, isolated in a shadow root on the root element', () => {
    showSwitchingOverlay(target)

    expect(overlay()!.parentElement).toBe(document.documentElement)
    expect(overlay()).toHaveAttribute('data-state', 'switching')
    const card = shadow().querySelector('[role="status"]')!
    expect(card.textContent).toContain('Switching role…')
    expect(card.textContent).toContain('Admin')
    expect(card.textContent).toContain('AdministratorAccess')
    expect(card.textContent).toContain('acme-prod · 123456789012')
  })

  it('is safe to inject twice', () => {
    showSwitchingOverlay(target)
    showSwitchingOverlay({ ...target, name: 'Other' })

    expect(document.querySelectorAll(`#${OVERLAY_ID}`)).toHaveLength(1)
    expect(shadow().textContent).not.toContain('Other')
  })

  it('becomes a dismissable hint when the switch needs the user', async () => {
    showSwitchingOverlay(target)
    overlay()!.setAttribute('data-state', 'attention')
    await Promise.resolve()

    expect(shadow().textContent).toContain('Almost there')
    shadow().querySelector<HTMLButtonElement>('button[aria-label="Dismiss"]')!.click()
    expect(overlay()).toBeNull()
  })

  it('can be dismissed while switching, so it never traps the page', () => {
    showSwitchingOverlay(target)
    const dismiss = shadow().querySelector<HTMLButtonElement>('button[aria-label="Dismiss"]')!
    expect(getComputedStyle(dismiss).display).not.toBe('none')
    dismiss.click()
    expect(overlay()).toBeNull()
  })

  it('hands the page back on its own if the page is still here after the watchdog', async () => {
    vi.useFakeTimers()
    showSwitchingOverlay(target)
    await vi.advanceTimersByTimeAsync(OVERLAY_WATCHDOG_MS - 1)
    expect(overlay()).toHaveAttribute('data-state', 'switching')
    await vi.advanceTimersByTimeAsync(1)
    expect(overlay()).toHaveAttribute('data-state', 'attention')
  })
})
