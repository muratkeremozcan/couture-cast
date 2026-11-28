import type { Prisma } from '@prisma/client'

export async function lockWearLogOwner(
  tx: Prisma.TransactionClient,
  userId: string
): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('wear_log:' || ${userId}))`
}
