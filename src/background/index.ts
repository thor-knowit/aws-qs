/// <reference types="chrome" />
import { Effect } from 'effect'
import { clearStaleBadge, isLaunchMessage, launchTarget } from './launch'

// A worker stopped mid-switch leaves its badge behind; this one starts with nothing in flight.
Effect.runFork(clearStaleBadge)

chrome.runtime.onInstalled.addListener(() => {
  console.info('AWS Quick Switch installed')
})

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!isLaunchMessage(message)) return false

  Effect.runPromise(launchTarget(message)).then(
    () => sendResponse({ ok: true }),
    (error: unknown) => sendResponse({ ok: false, error: String(error) }),
  )
  return true
})
