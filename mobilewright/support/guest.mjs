// The accounts a guest makes by signing up in the app. The fixture and its unit test share it.
import { cleanupFetch } from '../../scripts/lib/cleanup-fetch.mjs'
import { removeMobileE2EMember } from '../../scripts/lib/mobile-e2e-identity.mjs'
import { findAuthUserId } from '../../scripts/lib/verified-signup.mjs'
import { attemptAll } from './attempts.mjs'
import { ownedBy } from './member.mjs'
import { newAddress } from './owned.mjs'

/**
 * @param {import('./member.mjs').Backend} backend
 * @param {string} test the test that owns the accounts
 * @param {(tx: any, commentIds: string[]) => Promise<void>} cleanupComments
 */
export function createGuest(backend, test, cleanupComments) {
  const { record, recordFiles, remove } = ownedBy(backend, test)
  const addresses = []

  /**
   * Every app user with this address, in any spelling.
   * @param {string} email
   * @returns {Promise<{ id: string, email: string, auth_user_id: string | null }[]>}
   */
  const accounts = (email) =>
    backend.withPrisma((prisma) =>
      prisma.user.findMany({
        where: { email: { in: [email], mode: 'insensitive' } },
        select: { id: true, email: true, auth_user_id: true },
      })
    )

  async function removeAddress(email) {
    // One lookup that never answers ends after five seconds, so the next address gets its turn.
    const authUserId = await findAuthUserId(backend.auth(), email, {
      fetchImpl: cleanupFetch,
    })
    if (authUserId) record({ kind: 'auth', id: authUserId })
    const removeOne = (account) => async () => {
      if (account.auth_user_id && account.auth_user_id !== authUserId)
        throw new Error('guest_account_not_owned')
      record({ kind: 'user', id: account.id })
      // A deleted post takes the only link to its photo with it.
      await recordFiles()
      await removeMobileE2EMember(
        { ...backend, cleanupComments },
        { email: account.email, authUserId, userId: account.id, accessToken: '' }
      )
    }
    const found = await accounts(email)
    // A signup that is still running is found by its address, under the lock it takes.
    if (authUserId && !found.length)
      found.push({ id: 'none', email, auth_user_id: authUserId })
    const errors = await attemptAll(found.map(removeOne))
    if (errors.length)
      throw new Error(errors.map((error) => error.message).join('; '), {
        cause: errors[0],
      })
  }

  return {
    /** A new address, recorded for the cleanup before anything is sent to it. */
    newAddress: () => {
      const email = newAddress(backend.directory, test, 'real-email')
      addresses.push(email)
      return email
    },
    accounts,
    /** Deletes every account made with these addresses, and fails when anything is left. */
    remove: () => remove(addresses.map((email) => () => removeAddress(email))),
  }
}
