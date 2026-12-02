import {
  forbiddenHttpErrorSchema,
  guardianConsentRevokeResponseSchema,
  userProfileResponseSchema,
} from '@couture/api-client/contracts/http'
import { test, expect } from '../support/fixtures/merged-fixtures'
import { installApiProxy, proxyApiCall } from '../support/helpers/browser-api-proxy'
import {
  authHeaders,
  createGuardianEmail,
  createTeenSignupPayload,
  isNonLocalEnvironment,
  resolveApiBaseUrl,
} from '../support/helpers/api-test'
import {
  cleanupGuardianConsentTestData,
  createAcceptedGuardianConsent,
  type GuardianConsentCleanupTarget,
} from '../support/helpers/guardian-consent'
import { log } from '@seontechnologies/playwright-utils/log'
import {
  CONSENT_LANE_ONLY,
  CONSENT_REQUIRED_TAG,
  e2eConsentPolicy,
} from '../support/helpers/guardian-consent-policy'

test.describe('Guardian consent browser smoke', { tag: CONSENT_REQUIRED_TAG }, () => {
  let cleanupTargets: GuardianConsentCleanupTarget[] = []

  test.beforeEach(({}, testInfo) => {
    test.skip(
      isNonLocalEnvironment(testInfo),
      'Skipping guardian consent write-path browser smoke tests outside local runs until cleanup isolation is available for remote environments.'
    )
    test.skip(e2eConsentPolicy() !== 'required_13_15', CONSENT_LANE_ONLY)
  })

  test.afterEach(async () => {
    await cleanupGuardianConsentTestData(cleanupTargets)
    cleanupTargets = []
  })

  // Story 8.1 AC7: the accept screen now asks the guardian to prove the invited address with a
  // real email code before Accept, and only the real-session lane (real GoTrue and Mailpit) can
  // issue that code. The browser acceptance moved there as GA-01 and GA-02 in
  // guardian-accept-real-session.spec.ts; the API refusals are in
  // api/guardian-consent-lifecycle.spec.ts. This smoke keeps the guardian dashboard.
  test('[P0] guardian dashboard shows linked teen and revoke feedback', async ({
    apiRequest,
    interceptNetworkCall,
    page,
  }, testInfo) => {
    cleanupTargets.push({
      guardianEmail: createGuardianEmail(testInfo, 'guardian-ui-dashboard'),
      teenEmail: createTeenSignupPayload(testInfo, 'guardian-ui-dashboard-teen').email,
    })

    await log.step('Create accepted guardian consent setup')
    const consent = await createAcceptedGuardianConsent(apiRequest, testInfo)
    cleanupTargets.push(consent)
    let linkedTeen = page.getByTestId(`linked-teen-${consent.teenId}`)

    await log.step('Install browser API proxy routes')
    await installApiProxy(page, testInfo)

    await log.step('Open dashboard and assert linked teen visibility')
    const profileCallPromise = proxyApiCall({
      interceptNetworkCall,
      method: 'GET',
      page,
      path: '/api/v1/user/profile',
      auth: {
        role: 'guardian',
        userId: consent.guardianId,
      },
    })
    await page.goto('/guardian/dashboard')
    const profileCall = await profileCallPromise
    expect(profileCall.status).toBe(200)
    const profileBody = userProfileResponseSchema.parse(profileCall.responseJson)
    expect(profileBody.linkedTeens).toContainEqual(
      expect.objectContaining({
        teenId: consent.teenId,
        status: 'granted',
      })
    )

    linkedTeen = page.getByTestId(`linked-teen-${consent.teenId}`)
    await expect(linkedTeen).toContainText(consent.teenId)
    await expect(linkedTeen).toContainText('granted')

    await log.step('Revoke consent in the dashboard and assert UI feedback')
    const revokeCallPromise = proxyApiCall({
      interceptNetworkCall,
      method: 'POST',
      page,
      path: '/api/v1/guardian/revoke',
      auth: {
        role: 'guardian',
        userId: consent.guardianId,
      },
    })
    await page
      .getByRole('button', { name: `Revoke consent for ${consent.teenId}` })
      .click()
    const revokeCall = await revokeCallPromise
    expect(revokeCall.status).toBe(200)
    const revokeBody = guardianConsentRevokeResponseSchema.parse(revokeCall.responseJson)

    expect(revokeBody.guardianId).toBe(consent.guardianId)
    expect(revokeBody.teenId).toBe(consent.teenId)
    expect(revokeBody.sessionInvalidated).toBe(true)
    await expect(page.getByTestId('guardian-dashboard-message')).toContainText(
      `Consent revoked for ${consent.teenId}`
    )
    await expect(page.getByTestId('guardian-dashboard-message')).toContainText(
      'Teen session invalidated: yes'
    )
    await expect(linkedTeen).toContainText('revoked')

    await log.step('Assert revocation blocks the teen from changing account preferences')
    const revokedTeenResponse = await apiRequest({
      method: 'PUT',
      path: '/api/v1/user/preferences',
      baseUrl: resolveApiBaseUrl(testInfo),
      headers: authHeaders(consent.teenId, 'teen'),
      body: { locale: 'en-US' },
      retryConfig: { maxRetries: 0 },
    })

    expect(revokedTeenResponse.status).toBe(403)
    const revokedTeenBody = forbiddenHttpErrorSchema.parse(revokedTeenResponse.body)
    expect(revokedTeenBody.message).toContain(
      'Guardian consent required before continuing'
    )
  })
})
