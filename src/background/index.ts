/// <reference types="chrome" />
import { runSwitchRoleAutomation, type SwitchRoleAutomation } from './switchRoleAutomation'

interface LaunchTargetMessage {
  type: 'aws-quick-switch/launch-target'
  url: string
  automation?: SwitchRoleAutomation
}


interface TabChangeInfo {
  status?: string
  url?: string
}

function isLaunchMessage(value: unknown): value is LaunchTargetMessage {
  return Boolean(
    value &&
      typeof value === 'object' &&
      (value as { type?: unknown }).type === 'aws-quick-switch/launch-target' &&
      typeof (value as { url?: unknown }).url === 'string',
  )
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

async function openLaunchTab(message: LaunchTargetMessage) {
  const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true })
  const index = activeTab?.index != null ? activeTab.index + 1 : undefined
  const tab = await chrome.tabs.create({ url: message.url, active: true, index })

  if (tab.id != null && message.automation) {
    scheduleSwitchRoleAutomation(tab.id, message.automation)
  }
}

function scheduleSwitchRoleAutomation(tabId: number, automation: SwitchRoleAutomation) {
  let complete = false
  const timeoutId = setTimeout(cleanup, 15_000)

  function cleanup() {
    if (complete) return
    complete = true
    chrome.tabs.onUpdated.removeListener(handleUpdated)
    if (timeoutId != null) {
      clearTimeout(timeoutId)
    }
  }

  async function run() {
    cleanup()
    try {
      await chrome.scripting.executeScript({
        target: { tabId },
        func: runSwitchRoleAutomation,
        args: [automation],
      })
    } catch (error) {
      console.warn('AWS Quick Switch automation failed', error)
    }
  }

  function handleUpdated(updatedTabId: number, changeInfo: TabChangeInfo, tab: chrome.tabs.Tab) {
    if (updatedTabId !== tabId || complete) return

    const currentUrl = changeInfo.url ?? tab.url
    if (currentUrl && !isSwitchRoleUrl(currentUrl)) {
      cleanup()
      return
    }

    if (changeInfo.status === 'complete' && isSwitchRoleUrl(currentUrl)) {
      void run()
    }
  }

  chrome.tabs.onUpdated.addListener(handleUpdated)
  chrome.tabs
    .get(tabId)
    .then((tab) => {
      if (!complete && tab.status === 'complete' && isSwitchRoleUrl(tab.url)) {
        void run()
      }
    })
    .catch(cleanup)
}

chrome.runtime.onInstalled.addListener(() => {
  console.info('AWS Quick Switch installed')
})

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!isLaunchMessage(message)) return false

  void openLaunchTab(message)
    .then(() => sendResponse({ ok: true }))
    .catch((error: unknown) => sendResponse({ ok: false, error: String(error) }))

  return true
})

if (chrome.commands?.onCommand) {
  chrome.commands.onCommand.addListener((command) => {
    if (command !== 'open-popup') return
    void chrome.action.openPopup?.()
  })
}
