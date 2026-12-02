import { createBaseLogger } from '../../logger/pino.config'
import type { SupabaseAuthAdmin } from './supabase-auth-admin'

/**
 * Story 8.1 AC8: a password someone set before the owner confirmed the address.
 *
 * Hosted Supabase allows password signups with email confirmations on, so anyone can create an
 * unconfirmed Auth user for another person's address with a password of their choosing. When the
 * owner later verifies an email code, Auth confirms that same user and the attacker's password
 * would open the account. CoutureCast members sign in with email codes and Google only, so on the
 * first binding of an app row to an Auth identity the identity gets a random password nobody
 * holds and every other session ends, before the binding commits. The password change runs with
 * the owner's own bearer, so the owner's session survives it. Setting a password on an
 * identity that never had one is harmless, and one code path runs on every database and lane.
 *
 * Identities the operators provision with a password on purpose carry
 * `app_metadata.provisioned_by = 'couturecast-ops'` (only the service role can set
 * app_metadata; it arrives with the verified identity from Auth). An unreachable Admin API fails
 * the binding (503), so an account is never bound while a pre-registered password may open it.
 */
export const PROVISIONED_BY_OPERATORS = 'couturecast-ops'

const logger = createBaseLogger().child({ feature: 'auth' })

export async function retirePreRegisteredPassword(
  admin: Pick<SupabaseAuthAdmin, 'replacePassword' | 'signOutOtherSessions'>,
  identity: { authUserId: string; appMetadata: Record<string, unknown> },
  accessToken: string
): Promise<void> {
  if (identity.appMetadata.provisioned_by === PROVISIONED_BY_OPERATORS) return
  await admin.replacePassword(accessToken)
  await admin.signOutOtherSessions(accessToken)
  // The Auth user id only: no address, password or token.
  logger.info({ authUserId: identity.authUserId }, 'pre_registered_password_retired')
}
