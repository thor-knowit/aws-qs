/// <reference types="chrome" />
import { Data, Effect, Option, Schema } from 'effect'
import { runSwitchRoleAutomation, type SwitchRoleAutomation, type SwitchRoleOutcome } from './switchRoleAutomation'
import { showSwitchingOverlay, type SwitchingTarget } from './switchingOverlay'

const LaunchTargetMessage = Schema.Struct({
  type: Schema.Literal('aws-quick-switch/launch-target'),
  url: Schema.String,
  automation: Schema.optional(Schema.Struct({
    sourceAccount: Schema.optional(Schema.String),
    sourceRoleName: Schema.optional(Schema.String),
    /** What the switching overlay shows. */
    target: Schema.Struct({ name: Schema.String, roleName: Schema.String, account: Schema.String }),
  })),
})
export type LaunchTargetMessage = typeof LaunchTargetMessage.Type
export const isLaunchMessage = Schema.is(LaunchTargetMessage)

/** How long to wait for the switch-role page before giving up on automation. */
export const AUTOMATION_TIMEOUT = '15 seconds'
/**
 * How long the badge waits for the console after the automation, whether it clicked Switch Role or left
 * it to the user. Chrome stops an idle extension worker after 30 seconds, taking any pending wait with
 * it, so this stays under that. The page itself keeps its own hint for as long as the user needs.
 */
export const OUTCOME_TIMEOUT = '20 seconds'
/** How long the toolbar badge shows the outcome before clearing. */
export const OUTCOME_BADGE_DURATION = '3 seconds'

/** A chrome.tabs or chrome.scripting call failed. */
export class BrowserError extends Data.TaggedError('BrowserError')<{
  readonly message: string
  readonly cause: unknown
}> {}

const chromeCall = <A>(run: () => Promise<A>) => Effect.tryPromise({
  try: run,
  catch: (cause) => new BrowserError({ cause, message: cause instanceof Error ? cause.message : String(cause) }),
})

function isSignInUrl(url: string | undefined): boolean {
  if (!url) return false
  try {
    return new URL(url).hostname === 'signin.aws.amazon.com'
  } catch {
    return false
  }
}

function isSwitchRoleUrl(url: string | undefined): boolean {
  if (!url) return false
  try {
    const parsed = new URL(url)
    return parsed.hostname === 'signin.aws.amazon.com' && parsed.pathname.startsWith('/switchrole')
  } catch {
    return false
  }
}

/**
 * Succeeds with true once the tab has finished loading the switch-role page, or false as soon as it
 * shows anything else (or is gone). The tab listener is removed when it settles or is interrupted.
 */
export const waitForSwitchRolePage = (tabId: number, onLoading: () => void = () => {}) => Effect.callback<boolean>((resume) => {
  let settled = false
  let loading = false
  /** The switch-role document has started loading: the earliest point anything can be injected into it. */
  const markLoading = () => {
    if (loading) return
    loading = true
    onLoading()
  }
  const settle = (ready: boolean) => {
    if (settled) return
    settled = true
    chrome.tabs.onUpdated.removeListener(onUpdated)
    resume(Effect.succeed(ready))
  }

  function onUpdated(updatedTabId: number, changeInfo: { status?: string; url?: string }, tab: chrome.tabs.Tab) {
    if (updatedTabId !== tabId) return
    // Chrome withholds URLs outside our host permissions, so once the switch-role page has been seen,
    // a missing URL means the tab went somewhere else.
    const url = tab.url
    if (url ? !isSwitchRoleUrl(url) : loading) settle(false)
    else if (changeInfo.status === 'complete' && isSwitchRoleUrl(url)) settle(true)
    else if (changeInfo.status === 'loading' && isSwitchRoleUrl(url)) markLoading()
  }

  chrome.tabs.onUpdated.addListener(onUpdated)
  // The page may have finished loading before the listener was attached.
  chrome.tabs.get(tabId).then(
    (tab) => {
      if (tab.status === 'complete' && isSwitchRoleUrl(tab.url)) settle(true)
      else if (!settled && tab.status === 'loading' && isSwitchRoleUrl(tab.url)) markLoading()
    },
    () => settle(false),
  )
  return Effect.sync(() => chrome.tabs.onUpdated.removeListener(onUpdated))
})

/**
 * Succeeds with true once the tab leaves signin.aws.amazon.com (the console is loading), false if it
 * closes. The console is outside our host permissions, so Chrome reports its URL as missing: any URL we
 * cannot see, or one off the sign-in host, counts as having left.
 */
export const waitForConsole = (tabId: number) => Effect.callback<boolean>((resume) => {
  let settled = false
  const settle = (landed: boolean) => {
    if (settled) return
    settled = true
    cleanup()
    resume(Effect.succeed(landed))
  }
  const onUpdated = (updatedTabId: number, _changeInfo: unknown, tab: chrome.tabs.Tab) => {
    if (updatedTabId === tabId && !isSignInUrl(tab.url)) settle(true)
  }
  const onRemoved = (removedTabId: number) => { if (removedTabId === tabId) settle(false) }
  const cleanup = () => {
    chrome.tabs.onUpdated.removeListener(onUpdated)
    chrome.tabs.onRemoved.removeListener(onRemoved)
  }

  chrome.tabs.onUpdated.addListener(onUpdated)
  chrome.tabs.onRemoved.addListener(onRemoved)
  chrome.tabs.get(tabId).then(
    (tab) => { if (!isSignInUrl(tab.url)) settle(true) },
    () => settle(false),
  )
  return Effect.sync(cleanup)
})

const BADGES = {
  switching: { text: '…', color: '#df690d' },
  attention: { text: '!', color: '#b32636' },
  done: { text: '✓', color: '#1f7a3d' },
} as const
type BadgeState = keyof typeof BADGES

// The toolbar badge belongs to the most recent switch; an older one finishing must not clear it.
let badgeOwner = 0

/** Cosmetic: a failure to update the badge never affects the switch. */
const setBadge = (owner: number, state: BadgeState | null) => Effect.suspend(() => {
  if (owner !== badgeOwner) return Effect.void
  const badge = state ? BADGES[state] : null
  // Both calls are issued at once, so badge updates reach Chrome in the order they were made.
  return chromeCall(() => Promise.all([
    badge && chrome.action.setBadgeBackgroundColor({ color: badge.color }),
    chrome.action.setBadgeText({ text: badge?.text ?? '' }),
  ])).pipe(Effect.ignore)
})

/** Clears a badge left behind by a worker that was stopped mid-switch. */
export const clearStaleBadge = chromeCall(() => chrome.action.setBadgeText({ text: '' })).pipe(Effect.ignore)

const injectOverlayNow = (tabId: number, target: SwitchingTarget) =>
  chrome.scripting.executeScript({ target: { tabId }, func: showSwitchingOverlay, args: [target], injectImmediately: true })
const injectOverlay = (tabId: number, target: SwitchingTarget) => chromeCall(() => injectOverlayNow(tabId, target))

/**
 * Shows the switching overlay as soon as the switch-role page starts loading, runs the automation once
 * it has loaded, and reflects progress in the toolbar badge until the console loads. Never fails, only logs.
 */
export const automateSwitchRole = (tabId: number, automation: SwitchRoleAutomation & { target: SwitchingTarget }) => {
  const owner = (badgeOwner += 1)
  const badge = (state: BadgeState | null) => setBadge(owner, state)
  const { target, ...source } = automation

  return Effect.gen(function* () {
    // Not awaited: the tab listener below must attach in this same tick (see launchTarget).
    yield* Effect.forkDetach(badge('switching'), { startImmediately: true })
    // Fire and forget: the page may not accept scripts yet, and the injection below covers that case.
    const injectEarly = () => void injectOverlayNow(tabId, target).catch(() => {})
    const ready = yield* waitForSwitchRolePage(tabId, injectEarly).pipe(
      Effect.timeoutOption(AUTOMATION_TIMEOUT),
      Effect.map(Option.getOrElse(() => false)),
    )
    if (!ready) return yield* badge(null)

    // Idempotent: covers the page if the early injection was too early or did not happen.
    yield* injectOverlay(tabId, target)
    const [injection] = yield* chromeCall(() =>
      chrome.scripting.executeScript({ target: { tabId }, func: runSwitchRoleAutomation, args: [source] }))
    const outcome = injection?.result as SwitchRoleOutcome | undefined
    if (outcome !== 'switched') yield* badge('attention')

    const landed = yield* waitForConsole(tabId).pipe(
      Effect.timeoutOption(OUTCOME_TIMEOUT),
      Effect.map(Option.getOrElse(() => false)),
    )
    if (landed) {
      yield* badge('done')
      yield* Effect.sleep(OUTCOME_BADGE_DURATION)
    }
    yield* badge(null)
  }).pipe(
    Effect.catchTag('BrowserError', (error) => Effect.gen(function* () {
      yield* Effect.logWarning('AWS Quick Switch automation failed', error)
      yield* badge('attention')
      yield* Effect.sleep(OUTCOME_BADGE_DURATION)
      yield* badge(null)
    })),
  )
}

/** Opens the target next to the active tab; automation continues in the background after this succeeds. */
export const launchTarget = (message: LaunchTargetMessage) => Effect.gen(function* () {
  const [activeTab] = yield* chromeCall(() => chrome.tabs.query({ active: true, currentWindow: true }))
  const index = activeTab?.index != null ? activeTab.index + 1 : undefined
  const tab = yield* chromeCall(() => chrome.tabs.create({ url: message.url, active: true, index }))

  if (tab.id != null && message.automation) {
    // Start now, so the tab listener is attached before the popup gets its reply.
    yield* Effect.forkDetach(automateSwitchRole(tab.id, message.automation), { startImmediately: true })
  }
})
