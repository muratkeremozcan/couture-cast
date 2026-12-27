// Story 5.2 Decision 7, called by Story 8.17: forget one member at both billing processors.
import type { Prisma } from '@prisma/client'
import type { RevenueCatClient } from './revenuecat-client.js'
import type { StripeBillingClient } from './stripe-client.js'

export type BillingErasureDeps = {
  revenueCat: Pick<RevenueCatClient, 'deleteSubscriber'>
  stripe: Pick<StripeBillingClient, 'findCustomers' | 'deleteCustomer'>
}

/**
 * Deletes the RevenueCat subscriber and every Stripe customer of the member: the mapped one, and any
 * that Stripe holds under their id, because a checkout can be cut off between creating a customer
 * and saving its mapping. The caller holds the member's billing lock, passes that transaction as
 * `db`, and logs the outcome under its own request id: a member who is being erased is not named in
 * a log. A failure propagates, because a deletion must know that the erasure did not happen. A
 * repeat succeeds when either processor has already forgotten the member. Local rows are the
 * caller's.
 */
export async function eraseProcessorData(
  { revenueCat, stripe }: BillingErasureDeps,
  db: Pick<Prisma.TransactionClient, 'billingCustomer'>,
  userId: string
): Promise<void> {
  await revenueCat.deleteSubscriber(userId)
  const billingCustomer = await db.billingCustomer.findUnique({
    where: { user_id: userId },
    select: { stripe_customer_id: true },
  })
  const customers = new Set(await stripe.findCustomers(userId))
  if (billingCustomer) customers.add(billingCustomer.stripe_customer_id)
  for (const id of customers) await stripe.deleteCustomer(id)
}
