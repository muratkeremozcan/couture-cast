/**
 * Closed Android dialog lifecycle events. Only the isolated Story 6.8 native test build
 * installs a sink, so production builds record nothing.
 */
export type ShareCardPresentationEvent =
  | 'open'
  | 'drop:root'
  | 'drop:signed-out'
  | 'render'
  | 'close'
  | 'retire'
  | 'retire:detail'
let sink: ((event: ShareCardPresentationEvent) => void) | null = null
export function traceShareCardPresentation(event: ShareCardPresentationEvent) {
  sink?.(event)
}
export function installShareCardPresentationTrace(
  next: ((event: ShareCardPresentationEvent) => void) | null
) {
  sink = next
}

/**
 * Closed events along the share-card opener path, recorded by the isolated Story 6.8 native test
 * build only (no sink in production). They show whether a press reached the opener, whether the
 * screen opened the composer, and which guard in the composer ended the attempt.
 */
export type ShareCardOpenerEvent =
  | 'press'
  // The opener's press began, and iOS cancelled its touch: a press-in without a press.
  | 'opener-press-in'
  | 'opener-touch-cancel'
  | 'state-open'
  | 'composer-idle'
  | 'composer-cached'
  | 'composer-prepare'
  | 'reset-identity'
  | 'reset-blur'
  | `today-details-${'collapsed' | 'expanded'}-${'eligible' | 'ineligible'}`
  | `today-details-press-${'collapsed' | 'expanded'}`
  // Sign-in input path of the same build: whether the email and code fields took focus, how many
  // characters the code field held after each change and the address held at the Send press
  // (lengths, never a character), and how the code request and verify ended.
  | 'signin-email-focus'
  | 'signin-request-press'
  | 'signin-request-ok'
  | 'signin-request-denied'
  | 'signin-request-code_invalid'
  | 'signin-request-unavailable'
  | 'signin-code-focus'
  | 'signin-code-change'
  | 'signin-verify-press'
  | 'signin-verify-ok'
  | 'signin-verify-denied'
  | 'signin-verify-code_invalid'
  | 'signin-verify-unavailable'
  // Notification settings load after sign-in: why the owner's controls did or did not render.
  | 'prefs-loaded'
  | 'prefs-failed'
  | 'prefs-token-null'
  | 'prefs-stale'
  | 'prefs-retry'
type OpenerSink = (event: ShareCardOpenerEvent, length?: number) => void
let openerSink: OpenerSink | null = null
export function traceShareCardOpener(event: ShareCardOpenerEvent, length?: number) {
  openerSink?.(event, length)
}
export function installShareCardOpenerTrace(next: OpenerSink | null) {
  openerSink = next
}
