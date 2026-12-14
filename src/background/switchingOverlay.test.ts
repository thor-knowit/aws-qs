import { afterEach, describe, expect, it } from 'vitest'
import { OVERLAY_ID, showSwitchingOverlay } from './switchingOverlay'

const target = { name: 'Admin', roleName: 'AdministratorAccess', account: 'acme-prod · 123456789012' }
const overlay = () => document.getElementById(OVERLAY_ID)
const shadow = () => overlay()!.shadowRoot!

describe('showSwitchingOverlay', () => {
  afterEach(() => overlay()?.remove())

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
})
