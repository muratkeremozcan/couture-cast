// Story CC-8.5 AC4 owner: the content-free `/premium` realtime events on `/api/realtime`.
import { z } from 'zod'

/**
 * `premium:update`, sent to one member's own sockets when their recorded premium state changed
 * (entitlement, complimentary grant or Stripe subscription event). A doorbell only: it carries
 * no status, store, product, date or identifier, so a client re-reads its existing GETs, which
 * authorize on their own. Extra fields are refused.
 */
export const premiumUpdateEventSchema = z
  .object({ version: z.literal(1), type: z.literal('premium:update') })
  .strict()

/** `premium:connected`, sent once per accepted connection. Content-free. */
export const premiumConnectedEventSchema = z.object({ version: z.literal(1) }).strict()

/**
 * `premium:availability`, the control the server sends before it disconnects a socket it can
 * no longer serve (`unavailable`) or a bearer it refused after verifying it (`denied`). The
 * same payload rides on a refused handshake's `connect_error` data.
 */
export const premiumAvailabilityEventSchema = z
  .object({ version: z.literal(1), status: z.enum(['unavailable', 'denied']) })
  .strict()

export type PremiumUpdateEvent = z.infer<typeof premiumUpdateEventSchema>
export type PremiumConnectedEvent = z.infer<typeof premiumConnectedEventSchema>
export type PremiumAvailabilityEvent = z.infer<typeof premiumAvailabilityEventSchema>

export const PREMIUM_REALTIME_NAMESPACE = '/premium'
export const PREMIUM_UPDATE_EVENT = 'premium:update'
export const PREMIUM_CONNECTED_EVENT = 'premium:connected'
export const PREMIUM_AVAILABILITY_EVENT = 'premium:availability'
