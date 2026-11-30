let restoreDisplayFocus = false

/** Capture a traversal from the display destination before the router unmounts it. */
export function listenForProfileDisplayReturn() {
  const onPopState = () => {
    restoreDisplayFocus = window.location.pathname === '/settings'
  }
  window.addEventListener('popstate', onPopState, true)
  return () => window.removeEventListener('popstate', onPopState, true)
}

export function requestProfileDisplayFocus() {
  restoreDisplayFocus = true
}

export function takeProfileDisplayFocus() {
  const requested = restoreDisplayFocus
  restoreDisplayFocus = false
  return requested
}

export function focusProfileDisplayOpener() {
  document
    .querySelector<HTMLElement>('[data-testid="profile-language-row"]')
    ?.focus({ preventScroll: true })
}
