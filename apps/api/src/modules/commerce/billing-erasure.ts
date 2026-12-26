// Story 5.2 Decision 7, called by Story 8.17: forget one member at both billing processors.
import type { PrismaClient } from '@prisma/client'
import type { RevenueCatClient } from './revenuecat-client.js'
import type { StripeBillingClient } from './stripe-client.js'

export type BillingErasureDeps = {
  prisma: Pick<PrismaClient, 'billingCustomer'>
  revenueCat: Pick<RevenueCatClient, 'deleteSubscriber'>
  stripe: Pick<StripeBillingClient, 'deleteCustomer'>
}

/**
 * Deletes the RevenueCat subscriber, and the Stripe customer when a `BillingCustomer` mapping
 * exists. The caller holds the member's billing lock and logs the outcome under its own request id:
 * a member who is being erased is not named in a log. A failure propagates, because a deletion must
 * know that the erasure did not happen. A repeat succeeds when either processor has already
 * forgotten the member. Local rows are the caller's.
 */
export async function eraseProcessorData(
  { prisma, revenueCat, stripe }: BillingErasureDeps,
  userId: string
): Promise<void> {
  await revenueCat.deleteSubscriber(userId)
  const billingCustomer = await prisma.billingCustomer.findUnique({
    where: { user_id: userId },
    select: { stripe_customer_id: true },
  })
  if (billingCustomer) await stripe.deleteCustomer(billingCustomer.stripe_customer_id)
}
