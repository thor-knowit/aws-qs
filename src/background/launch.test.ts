import { Effect } from 'effect'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { automateSwitchRole, isLaunchMessage, launchTarget } from './launch'

const SWITCH_URL = 'https://signin.aws.amazon.com/switchrole?roleName=Admin&account=123456789012'
type Listener = (tabId: number, change: { status?: string; url?: string }, tab: chrome.tabs.Tab) => void

function fakeChrome(tab: Partial<chrome.tabs.Tab> = { id: 7, status: 'loading', url: SWITCH_URL }) {
  const listeners = new Set<Listener>()
  const fake = {
    listeners,
    update(change: { status?: string; url?: string }, tabId = 7) {
      for (const listener of [...listeners]) listener(tabId, change, { ...tab, ...change } as chrome.tabs.Tab)
    },
    tabs: {
      onUpdated: { addListener: (l: Listener) => listeners.add(l), removeListener: (l: Listener) => listeners.delete(l) },
      get: vi.fn(async () => tab),
      query: vi.fn(async () => [{ index: 2 }]),
      create: vi.fn(async () => ({ id: 7 })),
    },
    scripting: { executeScript: vi.fn(async () => []) },
  }
  vi.stubGlobal('chrome', fake)
  return fake
}

const automation = { sourceAccount: 'acme' }
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('background launch', () => {
  beforeEach(() => vi.spyOn(console, 'warn').mockImplementation(() => {}))
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('accepts only well-formed launch messages', () => {
    expect(isLaunchMessage({ type: 'aws-quick-switch/launch-target', url: SWITCH_URL })).toBe(true)
    expect(isLaunchMessage({ type: 'aws-quick-switch/launch-target', url: SWITCH_URL, automation })).toBe(true)
    expect(isLaunchMessage({ type: 'aws-quick-switch/launch-target' })).toBe(false)
    expect(isLaunchMessage({ type: 'other', url: SWITCH_URL })).toBe(false)
    expect(isLaunchMessage(null)).toBe(false)
  })

  it('opens the target next to the active tab and automates it once the page has loaded', async () => {
    const chrome = fakeChrome()
    await Effect.runPromise(launchTarget({ type: 'aws-quick-switch/launch-target', url: SWITCH_URL, automation }))
    expect(chrome.tabs.create).toHaveBeenCalledWith({ url: SWITCH_URL, active: true, index: 3 })
    await settle()
    expect(chrome.scripting.executeScript).not.toHaveBeenCalled()

    chrome.update({ status: 'complete' })
    await settle()
    expect(chrome.scripting.executeScript).toHaveBeenCalledOnce()
    expect(chrome.scripting.executeScript).toHaveBeenCalledWith(expect.objectContaining({ target: { tabId: 7 }, args: [automation] }))
    expect(chrome.listeners.size).toBe(0)
  })

  it('automates a page that finished loading before the listener was attached, only once', async () => {
    const chrome = fakeChrome({ id: 7, status: 'complete', url: SWITCH_URL })
    const run = Effect.runPromise(automateSwitchRole(7, automation))
    chrome.update({ status: 'complete' })
    await run
    expect(chrome.scripting.executeScript).toHaveBeenCalledOnce()
    expect(chrome.listeners.size).toBe(0)
  })

  it('gives up when the tab navigates away from the switch-role page', async () => {
    const chrome = fakeChrome()
    const run = Effect.runPromise(automateSwitchRole(7, automation))
    chrome.update({ status: 'complete' }, 8)
    chrome.update({ url: 'https://example.com/' })
    await run
    expect(chrome.scripting.executeScript).not.toHaveBeenCalled()
    expect(chrome.listeners.size).toBe(0)
  })

  it('gives up after the timeout and removes its listener', async () => {
    vi.useFakeTimers()
    const chrome = fakeChrome()
    const run = Effect.runPromise(automateSwitchRole(7, automation))
    await vi.advanceTimersByTimeAsync(15_000)
    await run
    expect(chrome.listeners.size).toBe(0)
    chrome.update({ status: 'complete' })
    expect(chrome.scripting.executeScript).not.toHaveBeenCalled()
  })

  it('logs instead of failing when the script cannot be injected', async () => {
    const chrome = fakeChrome({ id: 7, status: 'complete', url: SWITCH_URL })
    chrome.scripting.executeScript.mockRejectedValueOnce(new Error('Cannot access contents of the page'))
    await expect(Effect.runPromise(automateSwitchRole(7, automation))).resolves.toBeUndefined()
  })
})
