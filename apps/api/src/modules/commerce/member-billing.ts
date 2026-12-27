// Story 8.17 owner: one billing provider operation per member at a time.
import type { Prisma, PrismaClient } from '@prisma/client'
import { singleRunTransaction } from '../../prisma/prisma-client.js'

/** The most one call to RevenueCat or Stripe may take, retries aside. */
export const BILLING_PROVIDER_TIMEOUT_MS = 10_000

/** Why a payment event was never forwarded. */
export const ACCOUNT_DELETED = 'closed: account deleted'

/** The most a member's next operation waits for the one in progress. */
const LOCK_WAIT_MS = 20_000
/** The lock wait, and then more than any operation's provider calls and writes take. */
const TRANSACTION = { timeout: LOCK_WAIT_MS + 90_000, maxWait: 10_000 }

type Work<T> = (tx: Prisma.TransactionClient) => Promise<T>

/**
 * Runs `work` while this member's billing lock is held. Every operation that can create or read a
 * record at RevenueCat (a read alone creates a subscriber) or a Stripe customer holds it, and so
 * does the erasure. Whichever comes first finishes before the other starts.
 *
 * The lock belongs to a transaction, because the pooled connection has no session of its own. The
 * provider call cannot be rolled back, so the transaction runs once. The wait for the lock has its
 * own limit, so an operation that gets the lock always has the time its provider calls need.
 * `work` uses `tx` alone: another connection may not be free while this one is held.
 */
export function withMemberBillingLock<T>(
  prisma: Pick<PrismaClient, '$transaction'>,
  userId: string,
  work: Work<T>,
  lockWaitMs = LOCK_WAIT_MS
): Promise<T> {
  return singleRunTransaction(
    prisma,
    async (tx) => {
      await tx.$executeRaw`SELECT set_config('lock_timeout', ${`${lockWaitMs}ms`}, true)`
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('member_billing:' || ${userId}))`
      return work(tx)
    },
    TRANSACTION
  )
}

/** Ends the obligation to forward a payment event of an account that is being deleted. */
export const closeForward = (
  db: Pick<Prisma.TransactionClient, 'billingEvent'>,
  billingEventId: string
) =>
  db.billingEvent.updateMany({
    where: { id: billingEventId, forwarded_at: null },
    data: { forward_due: false, forward_last_error: ACCOUNT_DELETED },
  })

/** Thrown when the member's account is being deleted, or is gone. */
export class MemberBillingClosedError extends Error {
  constructor() {
    super('This account is being deleted')
    this.name = 'MemberBillingClosedError'
  }
}

/**
 * {@link withMemberBillingLock} for everything except the erasure. The account is checked after
 * the lock is held: a deletion accepted before that is seen here, and one accepted later has its
 * erasure wait for this work and remove what it created.
 */
export function withOpenMemberBilling<T>(
  prisma: Pick<PrismaClient, '$transaction'>,
  userId: string,
  work: Work<T>
): Promise<T> {
  return withMemberBillingLock(prisma, userId, async (tx) => {
    const member = await tx.user.findUnique({
      where: { id: userId },
      select: { account_deletion_request: { select: { id: true } } },
    })
    if (!member || member.account_deletion_request) throw new MemberBillingClosedError()
    return work(tx)
  })
}
