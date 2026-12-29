import { mergeTests, test as base } from '@playwright/test'
import { expect, test as mobilewrightTest } from '@mobilewright/test'
import {
  apiRequest as rawApiRequest,
  type ApiRequestParams,
  type ApiRequestResponse,
} from '@seontechnologies/playwright-utils/api-request'
import { captureTestContext, log } from '@seontechnologies/playwright-utils/log'
import { test as logFixture } from '@seontechnologies/playwright-utils/log/fixtures'
import { test as recurseFixture } from '@seontechnologies/playwright-utils/recurse/fixtures'
import { test as mobileRuntimeFixture } from './mobile-runtime-fixture'

type NativeApiRequestParams = Omit<ApiRequestParams, 'request' | 'page' | 'uiMode'>
type NativeApiRequestFn = <T = unknown>(
  params: NativeApiRequestParams
) => Promise<ApiRequestResponse<T>>

// playwright-utils deviation: @seontechnologies/playwright-utils/api-request/fixtures requests
// Playwright's browser `page` fixture for UI Mode rendering, which launches a browser context
// and collides with @mobilewright/test's native `screen` fixture (`browser.newContext: screen.width`).
// Wrapping the pure `apiRequest` function over `{ request, baseURL }` preserves full retry,
// status/body parsing, and schema-validation capabilities with zero browser dependency.
const nativeApiRequestFixture = base.extend<{ apiRequest: NativeApiRequestFn }>({
  apiRequest: async ({ request, baseURL }, use) => {
    await use((params) =>
      rawApiRequest({
        ...params,
        request,
        configBaseUrl: params.configBaseUrl ?? baseURL,
        body: params.body ?? null,
        uiMode: false,
      })
    )
  },
})

// Single composed Mobilewright + playwright-utils test entry point.
// playwright-utils deviation: browser-only fixtures (interceptNetworkCall, networkErrorMonitor,
// networkRecorder, fileUtils downloads) are omitted because native mobile drivers have no browser
// page/route context; runner-compatible utilities (apiRequest, recurse, log) are merged directly.
export const test = mergeTests(
  mobilewrightTest,
  nativeApiRequestFixture,
  recurseFixture,
  logFixture,
  mobileRuntimeFixture
)

test.beforeEach(({}, testInfo) => {
  captureTestContext(testInfo)
})

export { expect, log }
export type {
  GarmentMaterial,
  MobilePlatform,
  MobileRuntime,
} from './mobile-runtime-fixture'
