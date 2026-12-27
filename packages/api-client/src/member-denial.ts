// Story 8.17 owner: one place that hears of every 401 the API answers to a member's bearer. An
// account deleted from another device is refused by the next ordinary call, whichever it is, and the
// app then checks its session at once instead of waiting for the token to expire.

type DenialListener = (bearer: string) => void
let listener: DenialListener | undefined

/** The app's session module listens, one per app; a later call takes over. Returns the stop. */
export function onMemberDenial(next: DenialListener): () => void {
  listener = next
  return () => {
    if (listener === next) listener = undefined
  }
}

/** An endpoint can refuse a bearer whose account is fine. How long that answer is trusted. */
const RECHECK_AFTER_MS = 30_000

/**
 * Whether to verify the session behind a refused bearer now. Refusals that arrive together ask
 * once, and one that comes later asks again, because the account may have gone since.
 */
export function createDenialGate(): (bearer: string) => boolean {
  let last: { bearer: string; at: number } | undefined
  return (bearer) => {
    const at = Date.now()
    if (last?.bearer === bearer && at - last.at < RECHECK_AFTER_MS) return false
    last = { bearer, at }
    return true
  }
}

/** Reports the answer to a request that carried `authorization`, when it was a 401. */
export function reportMemberDenial(
  status: number,
  authorization: string | null | undefined
): void {
  const bearer =
    status === 401 ? /^Bearer (.+)$/i.exec(authorization ?? '')?.[1] : undefined
  if (bearer) listener?.(bearer)
}
