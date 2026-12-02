// Story 5.1 Task 9: browser and API sessions for the affiliate commerce journeys.
import type { APIRequestContext, BrowserContext, Page } from '@playwright/test'
import { expect, test } from '../fixtures/merged-fixtures'
import { localE2EAccessToken } from './local-e2e-token'
import { SYNTHETIC_EMAIL_DOMAIN } from '../../../scripts/lib/synthetic-account.mjs'
import {
  authHeaders,
  buildUniqueId,
  createBirthdate,
  isNonLocalEnvironment,
  resolveApiBaseUrl,
} from './api-test'

export const WEB_ACCESS_TOKEN_STORAGE_KEY = 'couturecast.access-token'

/**
 * Signs a browser in the way the app itself is signed in: the bearer lives in
 * sessionStorage and the web client attaches it to each request. No context-level
 * Authorization header is set, so a client path that forgets its bearer fails
 * here exactly as it would for a real user.
 */
export async function seedWebSession(target: BrowserContext | Page, accessToken: string) {
  await target.addInitScript(
    ({ key, token }) => {
      // Init scripts also run in a fresh page's opaque about:blank, where storage throws.
      if (window.location.origin !== 'null') window.sessionStorage.setItem(key, token)
    },
    { key: WEB_ACCESS_TOKEN_STORAGE_KEY, token: accessToken }
  )
}

export const COMMERCE_PREFERENCES_PATH = '/api/v1/commerce/preferences'
export const AFFILIATE_CLICKS_PATH = '/api/v1/commerce/affiliate/clicks'
export const AFFILIATE_WEBHOOK_PATH = '/api/v1/commerce/affiliate/webhook'

export type CommerceSession = {
  userId: string
  accessToken: string
  apiBaseUrl: string
}

/**
 * Signs up one throwaway account through the public API and returns its id.
 *
 * Every commerce journey mutates `CommercePreference`, which is a single row
 * per user. Sharing one seeded account across specs would mean a test that
 * toggles the opt-out off decides what a parallel worker's "renders enabled by
 * default" assertion sees. `fullyParallel` is on, so that is not hypothetical.
 * One fresh account per test removes the shared row entirely.
 */
export async function signUpCommerceUser(
  request: APIRequestContext,
  apiBaseUrl: string,
  prefix: string,
  uniqueSuffix: string
): Promise<string> {
  const response = await request.post(`${apiBaseUrl}/api/v1/auth/signup`, {
    data: {
      email: `${prefix}-${uniqueSuffix}@${SYNTHETIC_EMAIL_DOMAIN}`,
      // An adult birthdate on purpose. A teen account is gated behind active
      // guardian consent by `RequestAuthGuard`, so every commerce call would be
      // rejected with 403 before any commerce code ran. Decision 1 settled that
      // affiliate content is NOT age-suppressed, so the account's age is not
      // what these specs are exercising.
      birthdate: createBirthdate(30),
    },
  })

  expect(
    response.status(),
    `Signup failed: ${response.status()} ${await response.text()}`
  ).toBe(201)

  const body = (await response.json()) as { userId: string }
  expect(body.userId).toBeTruthy()
  return body.userId
}

/**
 * The integration bypass form the API accepts locally.
 *
 * `guardian` rather than `teen` for the reason above: the role only decides
 * which guard branch runs, and the identity is still the freshly created
 * account acting on its own preference row.
 */
export function commerceAccessToken(userId: string): string {
  return localE2EAccessToken(userId)
}

/**
 * Gives the account a location preference.
 *
 * `GET /api/v1/ritual` answers 400 "No location preferences found for user"
 * (`ritual.service.ts:906`) for an account that has none, so a freshly signed-up
 * user cannot read a ritual, and therefore cannot reach the commerce block, until
 * this exists. `ritual-daily-outfits.spec.ts` does the same thing for the same
 * reason.
 */
export async function createLocationForUser(
  request: APIRequestContext,
  apiBaseUrl: string,
  userId: string
): Promise<void> {
  const response = await request.post(`${apiBaseUrl}/api/v1/locations`, {
    headers: authHeaders(userId, 'admin'),
    data: {
      label: 'Chicago',
      locationKey: 'chicago-il',
      latitude: 41.878,
      longitude: -87.63,
      timezone: 'America/Chicago',
    },
  })

  expect(
    response.status(),
    `Location setup failed: ${response.status()} ${await response.text()}`
  ).toBe(201)
}

/**
 * A signed-in browser session on a brand-new account.
 *
 * The session is seeded on the context rather than the page so a reload, or a
 * second page, is still authenticated.
 */
export const commerceTest = test.extend<{ commerceSession: CommerceSession }>({
  commerceSession: async ({ context, request }, use, testInfo) => {
    test.skip(
      isNonLocalEnvironment(testInfo),
      'Commerce journeys need the seeded local catalog and the local auth bypass.'
    )

    const apiBaseUrl = resolveApiBaseUrl(testInfo, { fallback: 'http://localhost:4000' })
    const userId = await signUpCommerceUser(
      request,
      apiBaseUrl,
      'commerce-e2e',
      buildUniqueId('web', testInfo)
    )
    const accessToken = commerceAccessToken(userId)

    await seedWebSession(context, accessToken)

    await use({ userId, accessToken, apiBaseUrl })

    /*
     * Cleanup through the public API. The account is disposable, so this is not
     * strictly required, but a retry of a failed test re-enters with the
     * preference already at its default rather than at whatever the failed
     * attempt left behind. There is no DELETE for a preference row; setting it
     * back to the default is the whole of the public surface.
     */
    await request.put(`${apiBaseUrl}${COMMERCE_PREFERENCES_PATH}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      data: { affiliateCtasEnabled: true },
    })
  },
})

export type CommerceApiContext = {
  userId: string
  apiBaseUrl: string
  /** Ready to spread onto any authenticated commerce or ritual request. */
  headers: Record<string, string>
}

/**
 * One throwaway account per API test, for the same reason as the browser
 * fixture above and one more: a `beforeAll`-scoped account is shared by every
 * test in the worker, so the opted-out case would decide what the eligible case
 * sees. Per-test isolation removes the ordering dependency instead of papering
 * over it with a restore step that a failed assertion can skip.
 *
 * The role is `admin` rather than `guardian` only because that is the proven
 * Playwright bypass shape for API specs in this repo
 * (`ritual-daily-outfits.spec.ts`). Commerce reads `auth.userId`; the role
 * decides nothing here.
 */
export const commerceApiTest = test.extend<{ commerceApi: CommerceApiContext }>({
  commerceApi: async ({ request }, use, testInfo) => {
    test.skip(
      isNonLocalEnvironment(testInfo),
      'Commerce API journeys need the seeded local catalog and the local auth bypass.'
    )

    const apiBaseUrl = resolveApiBaseUrl(testInfo, { fallback: 'http://localhost:4000' })
    const userId = await signUpCommerceUser(
      request,
      apiBaseUrl,
      'commerce-api-e2e',
      buildUniqueId('api', testInfo)
    )
    await createLocationForUser(request, apiBaseUrl, userId)

    await use({ userId, apiBaseUrl, headers: authHeaders(userId, 'admin') })
  },
})

export { expect }
