// Story 8.17: unit doubles for `withOpenMemberBilling`. The lock itself is proven on real Postgres
// in `integration/account-deletion-races.integration.spec.ts`.
import type { PrismaClient } from '@prisma/client'

/** `delegates` plus a transaction that runs at once for a member whose account is open. */
export function withOpenBilling(delegates: Record<string, unknown> = {}): PrismaClient {
  const tx = {
    ...delegates,
    $executeRaw: () => Promise.resolve(1),
    user: { findUnique: () => Promise.resolve({ account_deletion_request: null }) },
  }
  return {
    ...delegates,
    $transaction: (work: (client: unknown) => unknown) => Promise.resolve(work(tx)),
  } as unknown as PrismaClient
}
