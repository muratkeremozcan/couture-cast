// Learning path Step 133: Real sign-in and first launch.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-133-real-sign-in-and-first-launch
import type { Screen } from '@mobilewright/core'
import { mergeTests } from '@playwright/test'
import { expectSignedOutHome } from '../support/actions/navigation'
import { createGuest } from '../support/guest.mjs'
import { test as appTest } from './app'
import type { Backend } from './backend'
import { cleanupCommunityCommentFixtures, test as memberTest } from './member'

type Accounts = ReturnType<typeof createGuest>
/** `newAddress` gives an address to sign up with, and `accounts` the app users that have it. */
export type Guest = Pick<Accounts, 'newAddress' | 'accounts'>

/** The only way to a guest: it fails with `stale_session` unless the app is signed out. */
export async function startGuest(screen: Screen, backend: Backend, owner: string) {
  await expectSignedOutHome(screen)
  return createGuest(backend, owner, cleanupCommunityCommentFixtures)
}

/**
 * A visitor without an account, on the signed-out Home of a first launch. When the test ends, the
 * app is closed and every account the guest made is deleted. Anything left behind fails the test.
 */
export const test = mergeTests(appTest, memberTest).extend<{ guest: Guest }>({
  guest: [
    async ({ backend, owner, device, bundleId }, use, testInfo) => {
      const guest = await startGuest(device.screen, backend, owner)
      try {
        await use(guest)
      } finally {
        try {
          // A late save of the app cannot follow the cleanup. After a failure the app stays open for
          // the screenshot and the element tree.
          if (!testInfo.errors.length) await device.terminateApp(bundleId!)
        } finally {
          await guest.remove()
        }
      }
    },
    { timeout: 75_000 },
  ],
})
