/** One cleanup request that never answers takes only this much of the cleanup's time. */
export const CLEANUP_REQUEST_MS = 5_000

/** @type {typeof fetch} */
export const cleanupFetch = (url, init = {}) =>
  fetch(url, { ...init, signal: AbortSignal.timeout(CLEANUP_REQUEST_MS) })
