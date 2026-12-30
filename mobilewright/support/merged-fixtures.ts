import { mergeTests, test as base } from '@playwright/test'
import { expect } from '@mobilewright/test'
import {
  apiRequest as rawApiRequest,
  type ApiRequestParams,
  type ApiRequestResponse,
} from '@seontechnologies/playwright-utils/api-request'
import { captureTestContext, log } from '@seontechnologies/playwright-utils/log'
import { test as logFixture } from '@seontechnologies/playwright-utils/log/fixtures'
import { test as recurseFixture } from '@seontechnologies/playwright-utils/recurse/fixtures'
import { test as appFixture } from '../fixtures/app'
import { test as evidenceFixture } from '../fixtures/evidence'
import { test as memberFixture } from '../fixtures/member'
import { signIn } from './actions/sign-in'

type NativeApiRequestParams = Omit<ApiRequestParams, 'request' | 'page' | 'uiMode'>

// playwright-utils deviation: its apiRequest fixture asks for Playwright's browser `page`, which
// collides with Mobilewright's `screen`. This passes the same function the run's API address.
const apiRequestFixture = memberFixture.extend<{
  apiRequest: <T = unknown>(
    params: NativeApiRequestParams
  ) => Promise<ApiRequestResponse<T>>
}>({
  apiRequest: async ({ request, backend }, use) => {
    await use((params) =>
      rawApiRequest({
        ...params,
        request,
        baseUrl: params.baseUrl ?? backend.apiBaseUrl,
        body: params.body ?? null,
        uiMode: false,
      })
    )
  },
})

/**
 * The one `test` every spec imports: Mobilewright's screen and device, playwright-utils, and this
 * suite's member. The library's browser-only fixtures (network interception, error monitor and
 * recorder, downloads) are left out, because native screens have no page.
 */
export const test = mergeTests(
  base,
  appFixture,
  apiRequestFixture,
  recurseFixture,
  logFixture,
  evidenceFixture
).extend<{ signIn: () => Promise<void> }>({
  signIn: async ({ screen, recurse, backend, member, platform }, use) => {
    await use(() =>
      signIn({ screen, recurse, backend, member, platform: platform ?? 'android' })
    )
  },
})

test.beforeEach(({}, testInfo) => {
  captureTestContext(testInfo)
})

export { expect, log }
