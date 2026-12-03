// The Auth proxy and real-session harness share these checks without pulling browser setup into native runs.
import { createHash } from 'node:crypto'
import { REAL_SESSION_EMAIL } from './real-session-email.mjs'

/** @param {string} hostname */
export function isLoopbackHost(hostname) {
  return ['127.0.0.1', 'localhost', '::1', '[::1]'].includes(hostname)
}

/**
 * The file the proxy writes a generated OTP to, and the spec helper reads it from.
 * Matches `readGeneratedCommunityCode` in `community-real-session.ts`.
 *
 * @param {string} email
 */
export function otpFileName(email) {
  return `${createHash('sha256').update(email).digest('hex')}.json`
}

/**
 * The recorded account the proxy may issue an OTP for, or undefined. Only an exact
 * match on an address the harness itself created qualifies, so the proxy can never
 * mint a code for any other user of the local Auth server. A pending row (written
 * ahead of the Auth call, see `identities.mjs`) names no user yet, so the proxy never
 * mints a code for it.
 *
 * Story 8.1: a pending `real-email` row is the one exception. It is a run-owned address
 * that signs up through the app (email signup, a guardian accepting an invitation), so
 * the Auth user does not exist until the OTP request creates it. The proxy mints
 * nothing for it: the request goes to the real local Auth server, which creates the
 * user and sends the code to Mailpit, and the run's cleanup resolves the pending row
 * by address.
 *
 * @template {{ email?: unknown; pending?: unknown; issueMode?: unknown }} T
 * @param {readonly T[]} rows
 * @param {unknown} email
 * @returns {T | undefined}
 */
export function findIssuableAccount(rows, email) {
  if (typeof email !== 'string' || !REAL_SESSION_EMAIL.test(email)) return undefined
  return rows.find(
    (row) =>
      row.email === email && (row.pending !== true || row.issueMode === 'real-email')
  )
}
