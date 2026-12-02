// Story 4.4 Task 8 owner: shared test-identity scaffolding for the wardrobe
// onboarding/silhouette Playwright journeys. Extracted out of the three specs
// that each independently defined an identical `CleanupState`, `cleanupState`
// fixture, and `signUpAndAuthenticate` -- centralizing the
// explicit local E2E token claims and the
// `couturecast.access-token` session-storage key here means an auth-scheme
// change only needs one edit instead of three.
import type { Page, TestInfo } from '@playwright/test'
import { test as base } from '../fixtures/merged-fixtures'
import { resolveEnvironmentConfig } from '../../config/environments'
import { buildUniqueId, type ApiRequestFixture } from './api-test'
import { cleanupWardrobeUserTestData } from './user-test-data'
import { seedWebSession } from './commerce-session'
import { localE2EAccessToken } from './local-e2e-token'
import { signUpVerifiedMember } from './verified-signup'
import { SYNTHETIC_EMAIL_DOMAIN } from '../../../scripts/lib/synthetic-account.mjs'

const environment = resolveEnvironmentConfig('local')

export type WardrobeCleanupState = {
  userId?: string
  accessToken?: string
}

/**
 * A wardrobe onboarding/silhouette journey signs up its own isolated API user
 * rather than reusing the shared persisted session (`authSessionEnabled:
 * false` in each describe block), so cleanup is per-test, not global.
 */
export const wardrobeOnboardingTest = base.extend<{
  cleanupState: WardrobeCleanupState
}>({
  cleanupState: async ({ apiRequest }, use) => {
    const state: WardrobeCleanupState = {}
    try {
      await use(state)
    } finally {
      await cleanupWardrobeUserTestData(
        apiRequest,
        state.accessToken,
        state.userId,
        environment.apiBaseUrl
      )
    }
  },
})

/**
 * Signs up an isolated user through the real API and authenticates the browser as them.
 *
 * Story 8.1: the account is created from a verified identity through the finish step.
 * `_apiRequest` stays for the existing call sites; cleanup removes the bound Auth user with
 * the row (`cleanupUserTestData`).
 */
export async function signUpAndAuthenticate(
  _apiRequest: ApiRequestFixture,
  page: Page,
  cleanupState: WardrobeCleanupState,
  testInfo: TestInfo,
  prefix: string
): Promise<string> {
  const { userId } = await signUpVerifiedMember({
    apiBaseUrl: environment.apiBaseUrl,
    email: `${buildUniqueId(prefix, testInfo)}@${SYNTHETIC_EMAIL_DOMAIN}`,
    birthdate: '1990-06-15',
  })
  cleanupState.userId = userId
  const accessToken = localE2EAccessToken(userId)
  cleanupState.accessToken = accessToken

  await seedWebSession(page, accessToken)

  return accessToken
}

export { environment as wardrobeOnboardingEnvironment }
