export interface SwitchingTarget {
  name: string
  roleName: string
  /** Alias and/or account id, as the user knows the account. */
  account: string
}

/** Element id of the overlay host; runSwitchRoleAutomation looks it up by this literal too. */
export const OVERLAY_ID = 'aws-quick-switch-overlay'

/** After this long without the page navigating away, the card hands the page back on its own. */
export const OVERLAY_WATCHDOG_MS = 30_000

/**
 * Covers the AWS switch-role page with a "switching" card while the automation runs. Injected via
 * chrome.scripting.executeScript, possibly before the page has a body, so it must stay self-contained
 * (no imports or outer references at runtime) and is safe to run more than once.
 *
 * Setting data-state="attention" on the host turns the card into a corner hint and hands the page back,
 * for when the automation cannot finish on its own. The card never depends on the extension to get
 * out of the way: it can always be dismissed, and a watchdog turns it into the hint if the page is
 * still here after OVERLAY_WATCHDOG_MS.
 */
export function showSwitchingOverlay(target: SwitchingTarget) {
  const id = 'aws-quick-switch-overlay'
  // The tab may have been redirected between the check in the worker and this injection.
  if (location.hostname !== 'signin.aws.amazon.com' || !location.pathname.startsWith('/switchrole')) return
  if (document.getElementById(id)) return

  const host = document.createElement('div')
  host.id = id
  host.setAttribute('data-state', 'switching')
  const root = host.attachShadow({ mode: 'open' })

  const style = document.createElement('style')
  style.textContent = `
    :host {
      all: initial;
      position: fixed;
      inset: 0;
      z-index: 2147483647;
      color-scheme: light dark;
      --paper: light-dark(#fff, #191d25);
      --ink: light-dark(#182131, #f1f3f8);
      --muted: light-dark(#56647a, #aeb9ca);
      --line: light-dark(#dce1e9, #333b48);
      --hover: light-dark(#edf1f7, #262e3b);
      --marker: light-dark(#df690d, #ffa14a);
      font: 14px/1.4 -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
    }
    .backdrop {
      position: absolute;
      inset: 0;
      display: grid;
      place-items: center;
      background: light-dark(rgb(244 246 249 / .94), rgb(16 19 25 / .94));
      transition: background .2s;
    }
    .card {
      box-sizing: border-box;
      position: relative;
      display: grid;
      gap: 14px;
      width: min(340px, calc(100vw - 40px));
      padding: 22px 24px 18px;
      border: 1px solid var(--line);
      border-radius: 12px;
      background: var(--paper);
      color: var(--ink);
      box-shadow: 0 12px 36px rgb(0 0 0 / .18);
    }
    .status { display: flex; align-items: center; gap: 10px; font-weight: 600; }
    .spinner {
      width: 16px;
      height: 16px;
      border: 2px solid var(--line);
      border-top-color: var(--marker);
      border-radius: 50%;
      animation: spin .8s linear infinite;
    }
    @keyframes spin { to { transform: rotate(360deg); } }
    @media (prefers-reduced-motion: reduce) { .spinner { animation: none; border-color: var(--marker); } }
    .target { display: grid; gap: 4px; min-width: 0; }
    .name { font-size: 17px; font-weight: 650; letter-spacing: -.015em; }
    .role {
      justify-self: start;
      max-width: 100%;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      padding: 2px 6px;
      border-radius: 4px;
      background: var(--hover);
      font: 550 12px/1.4 ui-monospace, 'SFMono-Regular', Menlo, Consolas, monospace;
    }
    .account { color: var(--muted); font-size: 13px; }
    .brand { color: var(--muted); font-size: 11.5px; padding-top: 10px; border-top: 1px solid var(--line); }
    .hint { display: none; color: var(--muted); font-size: 13px; }
    .close {
      position: absolute;
      top: 8px;
      right: 8px;
      width: 26px;
      height: 26px;
      border: 0;
      border-radius: 6px;
      background: transparent;
      color: var(--muted);
      font: 18px/1 sans-serif;
      cursor: pointer;
    }
    .close:hover { background: var(--hover); color: var(--ink); }
    :host([data-state="attention"]) { inset: auto 16px auto auto; top: 16px; }
    :host([data-state="attention"]) .backdrop { position: static; background: none; }
    :host([data-state="attention"]) .card { gap: 10px; padding: 16px 40px 14px 18px; box-shadow: 0 8px 24px rgb(0 0 0 / .2); }
    :host([data-state="attention"]) .spinner { display: none; }
    :host([data-state="attention"]) .hint { display: block; }
  `

  const backdrop = document.createElement('div')
  backdrop.className = 'backdrop'
  const card = document.createElement('div')
  card.className = 'card'
  card.setAttribute('role', 'status')

  const status = document.createElement('div')
  status.className = 'status'
  const spinner = document.createElement('span')
  spinner.className = 'spinner'
  spinner.setAttribute('aria-hidden', 'true')
  const label = document.createElement('span')
  label.textContent = 'Switching role…'
  status.append(spinner, label)

  const details = document.createElement('div')
  details.className = 'target'
  for (const [className, text] of [['name', target.name], ['role', target.roleName], ['account', target.account]]) {
    if (!text) continue
    const line = document.createElement('span')
    line.className = className
    line.textContent = text
    details.append(line)
  }

  const hint = document.createElement('p')
  hint.className = 'hint'
  hint.style.margin = '0'
  hint.textContent = 'Finish on this page: pick the session to switch from if asked, then choose Switch Role.'

  const brand = document.createElement('span')
  brand.className = 'brand'
  brand.textContent = 'AWS Quick Switch'

  const close = document.createElement('button')
  close.className = 'close'
  close.type = 'button'
  close.setAttribute('aria-label', 'Dismiss')
  close.textContent = '×'
  close.addEventListener('click', () => host.remove())

  card.append(close, status, details, hint, brand)
  backdrop.append(card)
  root.append(style, backdrop)

  new MutationObserver(() => {
    if (host.getAttribute('data-state') === 'attention') label.textContent = 'Almost there'
  }).observe(host, { attributes: true, attributeFilter: ['data-state'] })

  // On the root element: it exists before the body is parsed, and survives the page replacing its body.
  document.documentElement.append(host)

  setTimeout(() => {
    if (host.getAttribute('data-state') === 'switching') host.setAttribute('data-state', 'attention')
  }, 30_000) // OVERLAY_WATCHDOG_MS
}
