// Learning path Step 133: Real sign-in and first launch.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-133-real-sign-in-and-first-launch
import { mergeTests } from '@playwright/test'
import { expectSignedOutHome } from '../support/actions/navigation'
import { createGuest } from '../support/guest.mjs'
import { test as appTest } from './app'
import { cleanupCommunityCommentFixtures, test as memberTest } from './member'

export interface Guest {
  /** A new address to sign up with. Local Auth mails its code. */
  newAddress: () => string
  /** The app users that signed up with an address. */
  appUserIds: (email: string) => Promise<string[]>
}

/**
 * A visitor without an account, on the signed-out Home of a first launch. When the test ends, the
 * app is closed and every account the guest made is deleted. Anything left behind fails the test.
 */
export const test = mergeTests(appTest, memberTest).extend<{ guest: Guest }>({
  guest: [
    async ({ backend, owner, device, bundleId }, use, testInfo) => {
      await expectSignedOutHome(device.screen)
      const { newAddress, appUserIds, remove } = createGuest(
        backend,
        owner,
        cleanupCommunityCommentFixtures
      )
      try {
        await use({ newAddress, appUserIds })
      } finally {
        try {
          // A late save of the app cannot follow the cleanup. After a failure the app stays open for
          // the screenshot and the element tree.
          if (!testInfo.errors.length) await device.terminateApp(bundleId!)
        } finally {
          await remove()
        }
      }
    },
    { timeout: 75_000 },
  ],
})
