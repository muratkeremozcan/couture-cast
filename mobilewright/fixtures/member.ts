// Learning path Step 131: Shared Mobilewright test kit.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-131-shared-mobilewright-test-kit
import { createRequire } from 'node:module'
import { relative } from 'node:path'
import {
  mobileE2ECapsuleId,
  mobileE2EWeatherAlertId,
} from '../../scripts/lib/mobile-e2e-identity.mjs'
import { createMember } from '../support/member.mjs'
import { recordOwned } from '../support/owned.mjs'
import { test as base } from './backend'

export const { cleanupCommunityCommentFixtures } = createRequire(import.meta.url)(
  '@couture/testing'
) as { cleanupCommunityCommentFixtures: (tx: unknown, ids: string[]) => Promise<void> }

export interface Member {
  readonly email: string
  readonly userId: string
  readonly authUserId: string
  /** The Auth session the signup made. Signing in through the app adds one more. */
  readonly signupSession: string
  /** For API calls as this member. The app itself signs in with an emailed code. */
  readonly accessToken: string
  /** The seeded garments, one of each category, all cotton. */
  readonly garments: Record<'top' | 'bottom' | 'outerwear' | 'shoes', string>
  readonly capsuleId: string
  readonly weatherAlertId: string
}

interface Fixtures {
  /** Names this test in the registry and in a leak error. */
  owner: string
  member: Member
  /** Records something the test itself created, so the cleanup and the leak check cover it. */
  own: (resource: { kind: 'file' | 'garment' | 'capsule' | 'post'; id: string }) => void
}

/**
 * A new member for one test, with a location, a ritual, an alert, garments and a capsule. The app
 * is still signed out. When the test ends, everything the member owns is deleted, and anything
 * left behind fails the test.
 */
export const test = base.extend<Fixtures>({
  owner: async ({}, use, testInfo) => {
    const file = relative(testInfo.project.testDir, testInfo.file)
    await use(`${file} › ${testInfo.title} (run ${testInfo.repeatEachIndex + 1})`)
  },
  own: async ({ backend, owner }, use) => {
    await use((resource) => recordOwned(backend.directory, { test: owner, ...resource }))
  },
  member: [
    async ({ backend, owner }, use) => {
      const { seeded, remove } = await createMember(
        backend,
        owner,
        cleanupCommunityCommentFixtures
      )
      try {
        const [top, bottom, outerwear, shoes] = seeded.garmentIds
        if (!top || !bottom || !outerwear || !shoes)
          throw new Error('member_garments_missing')
        const [signup, ...others] = await backend.sessions(seeded)
        if (!signup || others.length) throw new Error('stale_session')

        await use({
          ...seeded,
          signupSession: signup.id,
          garments: { top, bottom, outerwear, shoes },
          capsuleId: mobileE2ECapsuleId(seeded.userId),
          weatherAlertId: mobileE2EWeatherAlertId(seeded.userId),
        })
      } finally {
        await remove()
      }
    },
    // The seed's 40 seconds, 20 for the slowest cleanup, and the rest for files and the check.
    { timeout: 75_000 },
  ],
})
