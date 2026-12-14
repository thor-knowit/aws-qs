/** After clicking Switch Role, how long the page may stay before the overlay hands it back. */
export const SWITCH_NAVIGATION_GRACE_MS = 10_000

/** 'needs-you' when no session or Switch Role button could be picked unambiguously in time. */
export type SwitchRoleOutcome = 'switched' | 'needs-you'

export interface SwitchRoleAutomation {
  sourceAccount?: string
  sourceRoleName?: string
}

/**
 * Injected into the AWS switch-role page via chrome.scripting.executeScript, which serializes it by
 * source: it must stay self-contained (no imports or outer references at runtime).
 */
export async function runSwitchRoleAutomation(automation: SwitchRoleAutomation): Promise<SwitchRoleOutcome> {
  const sourceAccount = automation.sourceAccount?.trim().toLowerCase()
  const sourceRoleName = automation.sourceRoleName?.trim().toLowerCase()
  const wantsSource = Boolean(sourceAccount || sourceRoleName)
  // AWS renders account ids as 1234-5678-9012, so compare a numeric source by its digits.
  const sourceAccountDigits = sourceAccount?.replace(/[\s-]/g, '')
  const sourceAccountId = sourceAccountDigits && /^\d{12}$/.test(sourceAccountDigits) ? sourceAccountDigits : null

  function visible(element: Element): boolean {
    const htmlElement = element as HTMLElement
    const rect = htmlElement.getBoundingClientRect()
    const style = globalThis.getComputedStyle(htmlElement)
    return rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.display !== 'none'
  }

  /** Text of every descendant text node, space-separated so adjacent elements never fuse into one token. */
  function spacedText(element: Element): string {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
    const parts: string[] = []
    while (walker.nextNode()) parts.push(walker.currentNode.textContent ?? '')
    return parts.join(' ')
  }

  function textFor(element: Element): string {
    const control = element as HTMLInputElement | HTMLButtonElement | HTMLOptionElement
    return [
      spacedText(element),
      element.getAttribute('aria-label'),
      element.getAttribute('title'),
      'value' in control ? control.value : '',
    ]
      .filter(Boolean)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase()
  }

  function escapeRegExp(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  }

  /** Whole-token match, so "prod2" does not match "prod20". */
  function containsToken(haystack: string, needle: string): boolean {
    return new RegExp(`(^|[^a-z0-9])${escapeRegExp(needle)}([^a-z0-9]|$)`).test(haystack)
  }

  function textMatches(haystack: string, needle: string | undefined): boolean {
    if (!needle) return true

    const normalizedNeedle = needle.replace(/\s+/g, ' ').trim()
    if (!normalizedNeedle) return true
    if (containsToken(haystack, normalizedNeedle)) return true

    // Tolerate spacing differences around separators, e.g. "Role / user@example.com".
    const compactNeedle = normalizedNeedle.replace(/\s+/g, '')
    return compactNeedle !== normalizedNeedle && containsToken(haystack.replace(/\s+/g, ''), compactNeedle)
  }

  function accountMatches(text: string): boolean {
    if (!sourceAccount) return true
    if (sourceAccountId) {
      const collapsed = text.replace(/(\d)[\s-]+(?=\d)/g, '$1')
      return new RegExp(`(^|\\D)${sourceAccountId}(\\D|$)`).test(collapsed)
    }
    return textMatches(text, sourceAccount)
  }

  function matchesSource(element: Element): boolean {
    const text = textFor(element)
    return Boolean(text) && accountMatches(text) && textMatches(text, sourceRoleName)
  }

  /** The widest ancestor that still wraps only this one choice, i.e. the option row. */
  function getOptionContainer(input: Element): Element {
    let container: Element = input
    let current = input.parentElement

    while (
      current &&
      current !== document.body &&
      current.querySelectorAll('input[type="radio"], input[type="checkbox"]').length === 1
    ) {
      container = current
      current = current.parentElement
    }

    return container
  }

  function deepestOnly(elements: Element[]): Element[] {
    return elements.filter((element) => !elements.some((other) => other !== element && element.contains(other)))
  }

  // Each strategy needs exactly one match; anything ambiguous is left for the user to pick.
  function selectDefaultSource(): boolean {
    if (!wantsSource) return true

    const optionMatches = Array.from(document.querySelectorAll('select'))
      .filter(visible)
      .flatMap((select) => Array.from(select.options).filter(matchesSource).map((option) => ({ select, option })))

    if (optionMatches.length > 1) return false
    if (optionMatches.length === 1) {
      const [{ select, option }] = optionMatches
      select.value = option.value
      select.dispatchEvent(new Event('input', { bubbles: true }))
      select.dispatchEvent(new Event('change', { bubbles: true }))
      return true
    }

    const sourceInputs = Array.from(document.querySelectorAll('input[type="radio"], input[type="checkbox"]'))
      .filter(visible)
      .filter((input) => {
        const id = input.getAttribute('id')
        const label = id ? document.querySelector(`label[for="${CSS.escape(id)}"]`) : null
        return (
          matchesSource(input) ||
          Boolean(label && matchesSource(label)) ||
          matchesSource(getOptionContainer(input))
        )
      })

    if (sourceInputs.length > 1) return false
    if (sourceInputs.length === 1) {
      const input = sourceInputs[0] as HTMLInputElement
      if (!input.checked) input.click()
      input.dispatchEvent(new Event('input', { bubbles: true }))
      input.dispatchEvent(new Event('change', { bubbles: true }))
      return input.checked
    }

    const candidates = deepestOnly(
      Array.from(document.querySelectorAll('button, [role="button"], [role="option"], [role="radio"], li, tr'))
        .filter(visible)
        .filter(matchesSource),
    )

    if (candidates.length !== 1) return false
    ;(candidates[0] as HTMLElement).click()
    return true
  }

  function clickSwitchRole(): boolean {
    const submitControl = Array.from(document.querySelectorAll('button, input[type="submit"], input[type="button"], [role="button"]'))
      .filter(visible)
      .find((element) => {
        const text = textFor(element)
        const disabled = (element as HTMLButtonElement | HTMLInputElement).disabled || element.getAttribute('aria-disabled') === 'true'
        return !disabled && /\bswitch\s+role\b/.test(text) && !/\bswitch\s+back\b/.test(text)
      }) as HTMLElement | undefined

    if (!submitControl) return false
    submitControl.click()
    return true
  }

  const clicked = await new Promise<boolean>((resolve) => {
    const startedAt = Date.now()
    const intervalId = setInterval(() => {
      const sourceReady = selectDefaultSource()
      const clicked = sourceReady && clickSwitchRole()

      if (clicked || Date.now() - startedAt > 8_000) {
        clearInterval(intervalId)
        resolve(clicked)
      }
    }, 250)
  })

  // Hand the page back: the "switching" overlay (OVERLAY_ID in switchingOverlay.ts) becomes a hint.
  const handBack = () => document.getElementById('aws-quick-switch-overlay')?.setAttribute('data-state', 'attention')
  if (!clicked) {
    handBack()
    return 'needs-you'
  }
  // A successful click navigates away and ends this page; if it is still here, AWS refused the switch.
  setTimeout(handBack, 10_000) // SWITCH_NAVIGATION_GRACE_MS
  return 'switched'
}
