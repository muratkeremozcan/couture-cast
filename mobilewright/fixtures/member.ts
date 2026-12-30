// Learning path Step 131: Shared Mobilewright test kit.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-131-shared-mobilewright-test-kit
import { createRequire } from 'node:module'
import { relative } from 'node:path'
import {
  createMobileE2EMember,
  mobileE2ECapsuleId,
  mobileE2EWeatherAlertId,
  removeMobileE2EMember,
} from '../../scripts/lib/mobile-e2e-identity.mjs'
import { listMember, updateMember } from '../support/members.mjs'
import { test as base, type Backend } from './backend'

const { cleanupCommunityCommentFixtures } = createRequire(import.meta.url)(
  '@couture/testing'
) as { cleanupCommunityCommentFixtures: (tx: unknown, ids: string[]) => Promise<void> }

export interface Member {
  readonly email: string
  readonly userId: string
  readonly authUserId: string
  /** For API calls as this member. The app itself signs in with an emailed code. */
  readonly accessToken: string
  /** The seeded garments, one of each category, all cotton. */
  readonly garments: Record<'top' | 'bottom' | 'outerwear' | 'shoes', string>
  readonly capsuleId: string
  readonly weatherAlertId: string
}

/** Seeds one member and returns it with the function that deletes everything it owns. */
async function createMember(backend: Backend, label: string) {
  const { directory } = backend
  const started = Date.now()
  const removeListed = async (email: string, userId: string) => {
    await backend.removeStoredObjects(userId)
    // Its Auth user is gone, so the proxy must issue no more codes for this address.
    updateMember(directory, email, { pending: true, authUserId: undefined })
  }
  let signup: { userId: string; authUserId: string; email: string } | undefined
  const context = {
    ...backend,
    cleanupComments: cleanupCommunityCommentFixtures,
    newEmail: () => listMember(directory, label),
    onSignup: (created: NonNullable<typeof signup>) => {
      signup = created
      const { email, authUserId, userId: appUserId } = created
      updateMember(directory, email, { pending: false, authUserId, appUserId })
    },
  }
  try {
    const seeded = await createMobileE2EMember(context)
    updateMember(directory, seeded.email, { setupMs: Date.now() - started })
    return {
      seeded,
      remove: async () => {
        await removeMobileE2EMember(context, seeded)
        await removeListed(seeded.email, seeded.userId)
      },
    }
  } catch (cause) {
    // The shared seed has already removed the member's rows and Auth user.
    if (signup) await removeListed(signup.email, signup.userId)
    throw new Error(`member_seed_failed: ${String(cause)}`, { cause })
  }
}

/**
 * A new member for one test, with a location, a ritual, an alert, garments and a capsule. The app
 * is still signed out. When the test ends, everything the member owns is deleted, and anything
 * left behind fails the test.
 */
export const test = base.extend<{ member: Member }>({
  member: [
    async ({ backend }, use, testInfo) => {
      const file = relative(testInfo.project.testDir, testInfo.file)
      const label = `${file} (run ${testInfo.repeatEachIndex + 1})`
      const { seeded, remove } = await createMember(backend, label)
      try {
        const [top, bottom, outerwear, shoes] = seeded.garmentIds
        if (!top || !bottom || !outerwear || !shoes)
          throw new Error('member_garments_missing')
        // The signup itself made one session. Any other could sign the app in without a code.
        const sessions = await backend.sessions(seeded.authUserId)
        if (sessions.length !== 1) throw new Error('stale_session')

        await use({
          ...seeded,
          garments: { top, bottom, outerwear, shoes },
          capsuleId: mobileE2ECapsuleId(seeded.userId),
          weatherAlertId: mobileE2EWeatherAlertId(seeded.userId),
        })
      } finally {
        await remove()
      }
      const left = await backend.leftovers()
      if (left.includes(label)) throw new Error(`member_leak: ${label}`)
    },
    { timeout: 60_000 },
  ],
})
