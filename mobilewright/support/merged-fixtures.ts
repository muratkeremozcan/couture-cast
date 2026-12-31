import { mergeTests, test as base } from '@playwright/test'
import { expect } from '@mobilewright/test'
import { captureTestContext, log } from '@seontechnologies/playwright-utils/log'
import { test as logFixture } from '@seontechnologies/playwright-utils/log/fixtures'
import { test as recurseFixture } from '@seontechnologies/playwright-utils/recurse/fixtures'
import { test as appFixture } from '../fixtures/app'
import { test as evidenceFixture } from '../fixtures/evidence'
import { test as guestFixture } from '../fixtures/guest'
import { test as memberFixture } from '../fixtures/member'
import { signIn } from './actions/sign-in'
import { nativeApiRequest, type NativeApiRequest } from './api-request'
import { test as phoneFixture } from './os/phone'
import { startSignIn } from './sign-ins.mjs'

interface Fixtures {
  apiRequest: NativeApiRequest
  /** Every test starts by reading the exact health status of the run's API. */
  healthyApi: void
  /** Adds a check that runs after the test, once the app is closed and before the member goes. */
  beforeRemoval: (check: () => Promise<void>) => void
  /** Signs the member in through the app. */
  signIn: () => Promise<void>
}

/**
 * The one `test` every spec imports: Mobilewright's screen and device, playwright-utils, and this
 * suite's member. The library's browser-only fixtures (network interception, error monitor and
 * recorder, downloads) are left out, because native screens have no page.
 */
export const test = mergeTests(
  base,
  appFixture,
  memberFixture,
  guestFixture,
  recurseFixture,
  logFixture,
  evidenceFixture,
  phoneFixture
).extend<Fixtures>({
  apiRequest: async ({ request, backend }, use) => {
    await use(nativeApiRequest(request, backend.apiBaseUrl))
  },
  healthyApi: [
    async ({ apiRequest }, use) => {
      const { status } = await apiRequest({ method: 'GET', path: '/api/health' })
      expect(status, 'health of the local API').toBe(200)
      await use()
    },
    { auto: true },
  ],
  // It asks for the member, so Playwright ends it before the member is removed.
  beforeRemoval: async ({ member, device, bundleId }, use, testInfo) => {
    const checks: (() => Promise<void>)[] = []
    await use((check) => checks.push(check))
    if (testInfo.errors.length || !member || !bundleId) return
    await device.terminateApp(bundleId)
    for (const check of checks) await check()
  },
  signIn: async (
    { screen, recurse, backend, member, platform, phone, beforeRemoval },
    use,
    testInfo
  ) => {
    await use(async () => {
      const signedIn = startSignIn(backend.directory, testInfo)
      await signIn({
        screen,
        recurse,
        backend,
        member,
        beforeRemoval,
        phone,
        platform: platform ?? 'android',
      })
      signedIn()
    })
  },
})

test.beforeEach(({}, testInfo) => {
  captureTestContext(testInfo)
})

export { expect, log }
