import type { APIRequestContext } from '@playwright/test'
import {
  apiRequest,
  type ApiRequestParams,
  type EnhancedApiPromise,
} from '@seontechnologies/playwright-utils/api-request'

export type NativeApiRequest = <T = unknown>(
  params: Omit<ApiRequestParams, 'request' | 'page' | 'uiMode'>
) => EnhancedApiPromise<T>

/**
 * playwright-utils' `apiRequest` for native tests.
 *
 * playwright-utils deviation: the library's fixture asks for Playwright's browser `page`, which
 * collides with Mobilewright's `screen`, so this passes the same function the run's API address.
 * The library also retries a 5xx answer three times, POST included. Here a call runs once. A call
 * that needs a retry passes `retryConfig` and says why. `.validateSchema(schema)` works as in the
 * library.
 */
export const nativeApiRequest =
  (request: APIRequestContext, baseUrl: string): NativeApiRequest =>
  (params) =>
    apiRequest({
      ...params,
      request,
      baseUrl: params.baseUrl ?? baseUrl,
      body: params.body ?? null,
      retryConfig: { maxRetries: 0, ...params.retryConfig },
      uiMode: false,
    })
