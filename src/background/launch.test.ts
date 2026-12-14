import { Effect } from 'effect'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { automateSwitchRole, isLaunchMessage, launchTarget } from './launch'
import { showSwitchingOverlay } from './switchingOverlay'
import { runSwitchRoleAutomation, type SwitchRoleOutcome } from './switchRoleAutomation'

const SWITCH_URL = 'https://signin.aws.amazon.com/switchrole?roleName=Admin&account=123456789012'
const CONSOLE_URL = 'https://us-east-1.console.aws.amazon.com/console/home'
type UpdateListener = (tabId: number, change: { status?: string; url?: string }, tab: chrome.tabs.Tab) => void
type RemoveListener = (tabId: number) => void

const visible = <T extends { url?: string }>(value: T): T => {
  if (!value.url || value.url.startsWith('https://signin.aws.amazon.com/') || value.url === 'about:blank') return value
  const rest = { ...value }
  delete rest.url
  return rest
}

function fakeChrome(initial: Partial<chrome.tabs.Tab> = { id: 7, status: 'loading', url: SWITCH_URL }, outcome: SwitchRoleOutcome = 'switched') {
  const updateListeners = new Set<UpdateListener>()
  const removeListeners = new Set<RemoveListener>()
  const tab = { ...initial }
  const badge: string[] = []
  const executeScript = vi.fn(async (injection: { func: unknown }) =>
    [{ result: injection.func === runSwitchRoleAutomation ? outcome : undefined }])
  const fake = {
    badge,
    listenerCount: () => updateListeners.size + removeListeners.size,
    /**
     * Fire a tabs.onUpdated event; changes to tab 7 also update what tabs.get returns. Like Chrome, it
     * withholds URLs outside the extension's host permissions (only signin.aws.amazon.com).
     */
    update(change: { status?: string; url?: string }, tabId = 7) {
      if (tabId === 7) Object.assign(tab, change)
      for (const listener of [...updateListeners]) listener(tabId, visible(change), visible({ ...tab, ...change }) as chrome.tabs.Tab)
    },
    close() {
      for (const listener of [...removeListeners]) listener(7)
    },
    /** Scripts injected into the tab, by kind. */
    injected(func: unknown) {
      return executeScript.mock.calls.filter(([injection]) => injection.func === func).map(([injection]) => injection)
    },
    tabs: {
      onUpdated: { addListener: (l: UpdateListener) => updateListeners.add(l), removeListener: (l: UpdateListener) => updateListeners.delete(l) },
      onRemoved: { addListener: (l: RemoveListener) => removeListeners.add(l), removeListener: (l: RemoveListener) => removeListeners.delete(l) },
      get: vi.fn(async () => visible({ ...tab })),
      query: vi.fn(async () => [{ index: 2 }]),
      create: vi.fn(async () => ({ id: 7 })),
    },
    scripting: { executeScript },
    action: {
      setBadgeText: vi.fn(async ({ text }: { text: string }) => { badge.push(text) }),
      setBadgeBackgroundColor: vi.fn(async () => {}),
    },
  }
  vi.stubGlobal('chrome', fake)
  return fake
}

const target = { name: 'Admin', roleName: 'AdministratorAccess', account: 'acme-prod · 123456789012' }
const automation = { sourceAccount: 'acme', target }
const launch = { type: 'aws-quick-switch/launch-target', url: SWITCH_URL, automation } as const
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('background launch', () => {
  let log: ReturnType<typeof vi.spyOn>
  // Effect's default logger writes every level through console.log.
  beforeEach(() => { log = vi.spyOn(console, 'log').mockImplementation(() => {}) })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('accepts only well-formed launch messages', () => {
    expect(isLaunchMessage({ type: 'aws-quick-switch/launch-target', url: SWITCH_URL })).toBe(true)
    expect(isLaunchMessage(launch)).toBe(true)
    expect(isLaunchMessage({ type: 'aws-quick-switch/launch-target' })).toBe(false)
    expect(isLaunchMessage({ type: 'other', url: SWITCH_URL })).toBe(false)
    expect(isLaunchMessage(null)).toBe(false)
    expect(isLaunchMessage({ ...launch, extra: true })).toBe(true)
    expect(isLaunchMessage({ ...launch, automation: { ...automation, sourceAccount: 42 } })).toBe(false)
    expect(isLaunchMessage({ ...launch, automation: { sourceAccount: 'acme' } })).toBe(false)
  })

  it('covers the page as it starts loading, automates it once loaded, and shows progress until the console', async () => {
    vi.useFakeTimers()
    const chrome = fakeChrome({ id: 7, status: 'loading', url: 'about:blank' })
    await Effect.runPromise(launchTarget(launch))
    expect(chrome.tabs.create).toHaveBeenCalledWith({ url: SWITCH_URL, active: true, index: 3 })
    expect(chrome.badge).toEqual(['…'])
    expect(chrome.scripting.executeScript).not.toHaveBeenCalled()

    chrome.update({ status: 'loading', url: SWITCH_URL })
    await vi.advanceTimersByTimeAsync(0)
    expect(chrome.injected(showSwitchingOverlay)).toEqual([expect.objectContaining({ args: [target], injectImmediately: true })])
    expect(chrome.injected(runSwitchRoleAutomation)).toHaveLength(0)

    chrome.update({ status: 'complete' })
    await vi.advanceTimersByTimeAsync(0)
    expect(chrome.injected(runSwitchRoleAutomation)).toEqual([expect.objectContaining({ target: { tabId: 7 }, args: [{ sourceAccount: 'acme' }] })])

    chrome.update({ status: 'loading', url: CONSOLE_URL })
    await vi.advanceTimersByTimeAsync(0)
    expect(chrome.badge).toEqual(['…', '✓'])
    await vi.advanceTimersByTimeAsync(3_000)
    expect(chrome.badge).toEqual(['…', '✓', ''])
    expect(chrome.listenerCount()).toBe(0)
  })

  it('flags a switch that needs the user, then confirms once they finish it', async () => {
    vi.useFakeTimers()
    const chrome = fakeChrome({ id: 7, status: 'complete', url: SWITCH_URL }, 'needs-you')
    const run = Effect.runPromise(automateSwitchRole(7, automation))
    await vi.advanceTimersByTimeAsync(0)
    expect(chrome.badge).toEqual(['…', '!'])

    chrome.update({ url: CONSOLE_URL })
    await vi.advanceTimersByTimeAsync(3_000)
    await run
    expect(chrome.badge).toEqual(['…', '!', '✓', ''])
  })

  it('clears the badge when the switched tab is closed', async () => {
    const chrome = fakeChrome({ id: 7, status: 'complete', url: SWITCH_URL })
    const run = Effect.runPromise(automateSwitchRole(7, automation))
    await settle()
    chrome.close()
    await run
    expect(chrome.badge).toEqual(['…', ''])
  })

  it('leaves the badge to a newer switch', async () => {
    const chrome = fakeChrome({ id: 7, status: 'complete', url: SWITCH_URL })
    const older = Effect.runPromise(automateSwitchRole(7, automation))
    await settle()
    const newer = Effect.runPromise(automateSwitchRole(7, automation))
    await settle()
    chrome.close()
    await Promise.all([older, newer])
    expect(chrome.badge).toEqual(['…', '…', ''])
  })

  it('automates a page that finished loading before the listener was attached', async () => {
    const chrome = fakeChrome({ id: 7, status: 'complete', url: SWITCH_URL })
    const run = Effect.runPromise(automateSwitchRole(7, automation))
    await settle()
    chrome.close()
    await run
    expect(chrome.injected(runSwitchRoleAutomation)).toHaveLength(1)
    expect(chrome.listenerCount()).toBe(0)
  })

  it('injects the automation only once when the early check and a completion event both fire', async () => {
    const chrome = fakeChrome({ id: 7, status: 'complete', url: SWITCH_URL })
    const run = Effect.runPromise(automateSwitchRole(7, automation))
    chrome.update({ status: 'complete' })
    await settle()
    chrome.close()
    await run
    expect(chrome.injected(runSwitchRoleAutomation)).toHaveLength(1)
  })

  it('watches the tab before replying, so a redirect right after launch cancels automation', async () => {
    const chrome = fakeChrome()
    // Even with the badge update still pending, the tab listener must already be attached.
    chrome.action.setBadgeText.mockImplementationOnce(() => new Promise(() => {}))
    await Effect.runPromise(launchTarget(launch))
    // The popup has its reply; the tab is redirected before anything else runs.
    chrome.update({ url: 'https://signin.aws.amazon.com/signin' })
    await settle()
    chrome.update({ url: SWITCH_URL, status: 'complete' })
    await settle()
    expect(chrome.injected(runSwitchRoleAutomation)).toHaveLength(0)
    expect(chrome.badge).toEqual([''])
  })

  it('gives up when the tab navigates away from the switch-role page', async () => {
    const chrome = fakeChrome()
    const run = Effect.runPromise(automateSwitchRole(7, automation))
    await settle()
    chrome.update({ status: 'complete' }, 8)
    // Chrome withholds this URL from the extension.
    chrome.update({ status: 'loading', url: 'https://example.com/' })
    await run
    expect(chrome.injected(runSwitchRoleAutomation)).toHaveLength(0)
    expect(chrome.listenerCount()).toBe(0)
    expect(chrome.badge).toEqual(['…', ''])
  })

  it('gives up after the timeout and removes its listener', async () => {
    vi.useFakeTimers()
    const chrome = fakeChrome()
    const run = Effect.runPromise(automateSwitchRole(7, automation))
    await vi.advanceTimersByTimeAsync(15_000)
    await run
    expect(chrome.listenerCount()).toBe(0)
    chrome.update({ status: 'complete' })
    expect(chrome.injected(runSwitchRoleAutomation)).toHaveLength(0)
    expect(chrome.badge).toEqual(['…', ''])
  })

  it('logs and flags the badge instead of failing when the script cannot be injected', async () => {
    vi.useFakeTimers()
    const chrome = fakeChrome({ id: 7, status: 'complete', url: SWITCH_URL })
    chrome.scripting.executeScript.mockRejectedValueOnce(new Error('Cannot access contents of the page'))
    const run = Effect.runPromise(automateSwitchRole(7, automation))
    await vi.advanceTimersByTimeAsync(3_000)
    await expect(run).resolves.toBeUndefined()
    expect(log).toHaveBeenCalledWith(expect.anything(), 'AWS Quick Switch automation failed', expect.anything())
    expect(chrome.badge).toEqual(['…', '!', ''])
  })

  it('stops waiting on the user within the worker\'s lifetime', async () => {
    vi.useFakeTimers()
    const chrome = fakeChrome({ id: 7, status: 'complete', url: SWITCH_URL }, 'needs-you')
    const run = Effect.runPromise(automateSwitchRole(7, automation))
    await vi.advanceTimersByTimeAsync(20_000)
    await run
    expect(chrome.badge).toEqual(['…', '!', ''])
    expect(chrome.listenerCount()).toBe(0)
  })

  it('covers the page before automating it even when its loading was never observed', async () => {
    const chrome = fakeChrome({ id: 7, status: 'complete', url: SWITCH_URL })
    const run = Effect.runPromise(automateSwitchRole(7, automation))
    await settle()
    chrome.close()
    await run
    const funcs = chrome.scripting.executeScript.mock.calls.map(([injection]) => injection.func)
    expect(funcs).toEqual([showSwitchingOverlay, runSwitchRoleAutomation])
  })
})
