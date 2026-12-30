// The accounts a guest makes by signing up in the app. The fixture and its unit test share it.
import { removeMobileE2EMember } from '../../scripts/lib/mobile-e2e-identity.mjs'
import { findAuthUserId } from '../../scripts/lib/verified-signup.mjs'
import { ownedBy } from './member.mjs'
import { newAddress } from './owned.mjs'

/**
 * @param {import('./member.mjs').Backend} backend
 * @param {string} test the test that owns the accounts
 * @param {(tx: any, commentIds: string[]) => Promise<void>} cleanupComments
 */
export function createGuest(backend, test, cleanupComments) {
  const { record, remove } = ownedBy(backend, test)
  const addresses = []
  const appUserIds = (email) =>
    backend.withPrisma(async (prisma) =>
      (await prisma.user.findMany({ where: { email }, select: { id: true } })).map(
        (user) => user.id
      )
    )

  async function removeAccount(email) {
    const authUserId = await findAuthUserId(backend.auth(), email)
    const [userId, ...others] = await appUserIds(email)
    if (others.length) throw new Error('guest_has_two_accounts')
    if (authUserId) record({ kind: 'auth', id: authUserId })
    if (userId) record({ kind: 'user', id: userId })
    if (authUserId || userId)
      await removeMobileE2EMember(
        { ...backend, cleanupComments },
        // A guest without an app user yet is found by its address, under the lock a signup takes.
        { email, authUserId, userId: userId ?? 'none', accessToken: '' }
      )
  }

  return {
    /** A new address, recorded for the cleanup before anything is sent to it. */
    newAddress: () => {
      const email = newAddress(backend.directory, test, 'real-email')
      addresses.push(email)
      return email
    },
    appUserIds,
    /** Deletes every account made with these addresses, and fails when anything is left. */
    remove: () => remove(addresses.map((email) => () => removeAccount(email))),
  }
}
