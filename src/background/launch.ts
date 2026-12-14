/// <reference types="chrome" />
import { Data, Effect, Option, Schema } from 'effect'
import { runSwitchRoleAutomation, type SwitchRoleAutomation } from './switchRoleAutomation'

const LaunchTargetMessage = Schema.Struct({
  type: Schema.Literal('aws-quick-switch/launch-target'),
  url: Schema.String,
  automation: Schema.optional(Schema.Struct({
    sourceAccount: Schema.optional(Schema.String),
    sourceRoleName: Schema.optional(Schema.String),
  })),
})
export type LaunchTargetMessage = typeof LaunchTargetMessage.Type
export const isLaunchMessage = Schema.is(LaunchTargetMessage)

/** How long to wait for the switch-role page before giving up on automation. */
export const AUTOMATION_TIMEOUT = '15 seconds'

/** A chrome.tabs or chrome.scripting call failed. */
export class BrowserError extends Data.TaggedError('BrowserError')<{
  readonly message: string
  readonly cause: unknown
}> {}

const chromeCall = <A>(run: () => Promise<A>) => Effect.tryPromise({
  try: run,
  catch: (cause) => new BrowserError({ cause, message: cause instanceof Error ? cause.message : String(cause) }),
})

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
export const waitForSwitchRolePage = (tabId: number) => Effect.callback<boolean>((resume) => {
  let settled = false
  const settle = (ready: boolean) => {
    if (settled) return
    settled = true
    chrome.tabs.onUpdated.removeListener(onUpdated)
    resume(Effect.succeed(ready))
  }

  function onUpdated(updatedTabId: number, changeInfo: { status?: string; url?: string }, tab: chrome.tabs.Tab) {
    if (updatedTabId !== tabId) return
    const url = changeInfo.url ?? tab.url
    if (url && !isSwitchRoleUrl(url)) settle(false)
    else if (changeInfo.status === 'complete' && isSwitchRoleUrl(url)) settle(true)
  }

  chrome.tabs.onUpdated.addListener(onUpdated)
  // The page may have finished loading before the listener was attached.
  chrome.tabs.get(tabId).then(
    (tab) => { if (tab.status === 'complete' && isSwitchRoleUrl(tab.url)) settle(true) },
    () => settle(false),
  )
  return Effect.sync(() => chrome.tabs.onUpdated.removeListener(onUpdated))
})

/** Runs the switch-role automation once the page is ready; never fails, only logs. */
export const automateSwitchRole = (tabId: number, automation: SwitchRoleAutomation) =>
  waitForSwitchRolePage(tabId).pipe(
    Effect.timeoutOption(AUTOMATION_TIMEOUT),
    Effect.flatMap((ready) => Option.getOrElse(ready, () => false)
      ? chromeCall(() => chrome.scripting.executeScript({ target: { tabId }, func: runSwitchRoleAutomation, args: [automation] }))
      : Effect.void),
    Effect.asVoid,
    Effect.catchTag('BrowserError', (error) => Effect.logWarning('AWS Quick Switch automation failed', error)),
  )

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
