export function openOptionsPage() {
  if (globalThis.chrome?.runtime?.openOptionsPage) {
    globalThis.chrome.runtime.openOptionsPage()
  } else {
    globalThis.open('options.html', '_blank')
  }
}

/** Focus an already open settings tab, if any, so edits are not split across stale copies. */
async function focusOpenOptionsTab(url: string): Promise<boolean> {
  const chromeApi = globalThis.chrome
  if (!chromeApi?.runtime?.getContexts || !chromeApi.tabs?.update) return false

  const optionsUrl = chromeApi.runtime.getURL('options.html')
  const contexts = await chromeApi.runtime.getContexts({ contextTypes: ['TAB'] })
  const existing = contexts.find((context) => context.documentUrl?.startsWith(optionsUrl) && context.tabId >= 0)
  if (!existing) return false

  await chromeApi.tabs.update(existing.tabId, { url, active: true })
  await chromeApi.windows?.update(existing.windowId, { focused: true })
  return true
}

export async function openEditorForNode(nodeId: string): Promise<void> {
  const hash = `#edit=${nodeId}`
  if (!globalThis.chrome?.runtime?.getURL) {
    globalThis.open(`options.html${hash}`, '_blank')
    return
  }

  const url = globalThis.chrome.runtime.getURL(`options.html${hash}`)
  try {
    if (await focusOpenOptionsTab(url)) return
  } catch {
    // Fall back to a new tab.
  }

  if (globalThis.chrome.tabs?.create) {
    await globalThis.chrome.tabs.create({ url })
  } else {
    globalThis.open(url, '_blank')
  }
}
