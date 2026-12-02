// The real-session harness address shapes, on their own so a script that only checks an
// address (the share-card cleanup) imports no harness module and none of the repository
// paths the harness reads. That keeps each native evidence leg's inputs to what it uses.

/**
 * The only Auth users the harness ever creates: `realCommunityEmail()` in the Playwright
 * real-session helper.
 */
export const REAL_SESSION_EMAIL =
  /^story65-real-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}@synthetic\.test$/

/**
 * The exact address shape runs wrote before Story CC-8.6 moved them to `@synthetic.test`. Only
 * cleanup of recorded identities accepts it, so a run interrupted before the move can still be
 * cleaned up; nothing provisions it and no OTP is issued for it.
 */
export const LEGACY_REAL_SESSION_EMAIL =
  /^story65-real-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}@example\.test$/

/**
 * True for an address cleanup may resolve and delete: the current harness shape or the exact
 * legacy one.
 *
 * @param {unknown} email
 */
export function isRecordedRealSessionEmail(email) {
  return (
    typeof email === 'string' &&
    (REAL_SESSION_EMAIL.test(email) || LEGACY_REAL_SESSION_EMAIL.test(email))
  )
}
