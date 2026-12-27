// Story 8.17 owner: the numbers and pure rules of member account deletion.
import type { AccountDeletionRequest, AccountDeletionStep } from '@prisma/client'
import type { AccountDeletionStatusResponse } from '@couture/api-client/contracts/http'

const MINUTE_MS = 60 * 1000
const HOUR_MS = 60 * MINUTE_MS

/** AC3: how recently the member must have entered the emailed code. */
export const DELETION_CODE_MAX_AGE_MS = 10 * MINUTE_MS
/** Auth and this server keep separate clocks; a code may look this far in the future. */
const DELETION_CODE_CLOCK_SKEW_MS = MINUTE_MS

/** Decision (d): a deletion finishes within 7 days of the request. */
export const DELETION_DEADLINE_MS = 7 * 24 * HOUR_MS

/**
 * How long a finished deletion still refuses its identity. Longer than any access token lives: one
 * hour in `supabase/config.toml` and on the hosted project (deployment guide).
 */
export const REVOKED_IDENTITY_MS = 24 * HOUR_MS

/** AC13: from this failure on, each retry logs `account_deletion_stuck`. */
export const DELETION_STUCK_ATTEMPTS = 5
const BASE_BACKOFF_MS = 15 * MINUTE_MS
/** Leaves a request that keeps failing at least a dozen more attempts inside the 7 days. */
const MAX_BACKOFF_MS = 12 * HOUR_MS

export function hasFreshDeletionCode(codeEnteredAt: Date | null, now: Date): boolean {
  if (!codeEnteredAt) return false
  const age = now.getTime() - codeEnteredAt.getTime()
  return age >= -DELETION_CODE_CLOCK_SKEW_MS && age <= DELETION_CODE_MAX_AGE_MS
}

export function deletionBackoffMs(attempts: number): number {
  return Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * 2 ** Math.max(0, attempts - 1))
}

/**
 * When a run stops taking requests. It shares one chain with the wardrobe purge and drain, and its
 * lock lasts 13 minutes. What is left is the oldest work of the next run.
 */
export const DELETION_RUN_BUDGET_MS = 8 * MINUTE_MS

/** Billing comes before the content because it reads the customer mapping. */
export const DELETION_STEPS = [
  'identity',
  'billing',
  'content',
  'storage',
  'account',
  'done',
] as const satisfies readonly AccountDeletionStep[]

/** An address nobody can sign in with (`.invalid` never resolves) and that names nobody. */
export const placeholderAddress = (requestId: string) =>
  `deleted-${requestId}@deleted.invalid`
export const isPlaceholderAddress = (address: string) =>
  address.endsWith('@deleted.invalid')

/** What the holder of the private link may see: a state and dates. */
export function toDeletionStatus(
  request: Pick<
    AccountDeletionRequest,
    'state' | 'requested_at' | 'complete_by' | 'completed_at'
  >
): AccountDeletionStatusResponse {
  return {
    state: request.state,
    requestedAt: request.requested_at.toISOString(),
    completeBy: request.complete_by.toISOString(),
    completedAt: request.completed_at?.toISOString() ?? null,
  }
}
