// Premium billing on a deployment. The local file premium-subscription.api.spec.ts holds the
// subscription contract against the fake billing clients and the seeded entitlement users, and
// its premiumApi fixture skips every non-local run, so none of it can say anything about a
// deployment's routing or keys. These cases can, with bare requests to the deployment the
// project metadata names (see deployed-api.ts: no inherited API credentials, no redirects).
//
// - DEPLOYED-BILL-01 (preview and production, writes nothing): the subscription status route is
//   mounted and guarded. A signed-out read answers the API's own 401 body, which a 401 or 404
//   from Vercel's protection or routing in front of the API cannot match.
// - DEPLOYED-BILL-02 (the Vercel preview lane only, because it signs up a member): the on-demand
//   refresh pulls the RevenueCat ledger with the deployment's REVENUECAT_SECRET_API_KEY. Only
//   preview has that key; production has no billing keys, so the case cannot run there.
//
// Why the refresh and not a webhook: both billing webhooks answer one uniform 401 for every
// failure by design (BILLING_WEBHOOK_UNAUTHORIZED_MESSAGE), so no webhook call can tell a
// configured secret from a missing one. The refresh is the one endpoint whose answer depends on
// a real call to RevenueCat.
//
// Retention: DEPLOYED-BILL-02's synthetic member (its app row and, since Story 8.1, its verified
// Auth user) stays in the preview database like every other preview spec's signup (that
// database is shared and has no per-run teardown), and RevenueCat
// keeps the empty subscriber its subscriber GET creates for a new app user id (an accepted quirk,
// story 5.2 Decision 4). Neither holds an entitlement.
import {
  signupResponseSchema,
  subscriptionResponseSchema,
  unauthorizedHttpErrorSchema,
} from '@couture/api-client/contracts/http'
import { expect, test } from '../../support/fixtures/merged-fixtures'
import {
  buildUniqueId,
  isNonLocalEnvironment,
  resolveApiBaseUrl,
} from '../../support/helpers/api-test'
import {
  deployed,
  environmentOf,
  expectPreviewApi,
  jsonOf,
} from '../../support/helpers/deployed-api'
import { localE2EAccessToken } from '../../support/helpers/local-e2e-token'
import {
  SUBSCRIPTION_PATH,
  SUBSCRIPTION_REFRESH_PATH,
} from '../../support/helpers/premium-session'
import { createVerifiedIdentity } from '../../support/helpers/verified-signup'

test.describe('Premium billing on a deployment @deployed-smoke', () => {
  // Bare requests only: the persisted browser session would sign in for nothing.
  test.use({ authSessionEnabled: false })

  test('DEPLOYED-BILL-01: the subscription status route is mounted and guarded, so a signed-out read answers the API 401 body', async ({}, testInfo) => {
    test.skip(
      !isNonLocalEnvironment(testInfo),
      'Deployments only: 5.2-E2E-API-003 holds the same refusal on the local stack.'
    )
    const baseUrl = resolveApiBaseUrl(testInfo)

    const response = await deployed(testInfo, baseUrl, SUBSCRIPTION_PATH, {
      method: 'GET',
    })

    expect(response.status).toBe(401)
    // Strict schema: statusCode 401, error 'Unauthorized' and a message, nothing else.
    unauthorizedHttpErrorSchema.parse(await jsonOf(response))
  })

  test('DEPLOYED-BILL-02: a fresh member refresh pulls the RevenueCat ledger with the deployed key and answers status none with every key present', async ({}, testInfo) => {
    test.skip(
      environmentOf(testInfo) !== 'preview',
      'Signs up a member and needs REVENUECAT_SECRET_API_KEY: the preview lane only. Production status runs read-only checks and has no billing keys; local runs use the fake ledger (5.2-E2E-API-030).'
    )
    const baseUrl = resolveApiBaseUrl(testInfo)
    // Before any write: the target is a preview API, whatever URL a manual run was given.
    await expectPreviewApi(testInfo, baseUrl)

    // Story 8.1: an account needs a verified identity. The helper creates one in the Supabase
    // project the preview API verifies against (SUPABASE_URL and its keys), and the finish step
    // goes through `deployed` so it carries the preview's protection cookie.
    const identity = await createVerifiedIdentity(
      `${buildUniqueId('deployed-billing', testInfo)}@synthetic.test`
    )
    const signup = await deployed(testInfo, baseUrl, '/api/v1/auth/signup/federated', {
      method: 'POST',
      headers: { Authorization: `Bearer ${identity.accessToken}` },
      body: { birthdate: '1990-06-15' },
    })
    const signupBody = await jsonOf(signup)
    expect(signup.status, JSON.stringify(signupBody)).toBe(201)
    const { userId } = signupResponseSchema.parse(signupBody)

    // A fresh member has never been pulled, so this refresh is outside the per-user rate-limit
    // window and makes a real ledger call: RealRevenueCatClient.getSubscriberEntitlement, a GET
    // of RevenueCat's /v1/subscribers/{userId} with the key as its Bearer token.
    //
    // How a bad key fails here (revenuecat-client.ts, subscription.service.ts):
    // - a wrong or revoked key: RevenueCat answers 401, the client throws RevenueCatRequestError,
    //   which permanentLedgerProjectionFailure classifies as transient, so the refresh answers
    //   503 with SUBSCRIPTION_LEDGER_UNAVAILABLE_MESSAGE;
    // - no key: resolveRevenueCatClient picks UnconfiguredRevenueCatClient, whose throw takes the
    //   same 503 path. That holds while allowsTestOnlySecrets() is false on the deployment:
    //   Vercel runs with NODE_ENV=production, and a TEST_ENV of `local` there would hand a
    //   keyless preview the fake ledger, which answers this same 200.
    // A slow ledger also answers 503, after the 15 s pull timeout. Every one of these fails the
    // 200 below, with the body in the message.
    const refresh = await deployed(testInfo, baseUrl, SUBSCRIPTION_REFRESH_PATH, {
      method: 'POST',
      headers: { Authorization: `Bearer ${localE2EAccessToken(userId)}` },
    })
    const body = await jsonOf(refresh)
    expect(refresh.status, JSON.stringify(body)).toBe(200)

    // RevenueCat knows no premium entitlement for a brand-new app user id, so the projection is
    // null and the member stays on `none`. The strict schema pins every key and its null; the key
    // list makes a dropped key read as such in the failure.
    const { data } = subscriptionResponseSchema.parse(body)
    expect(data.status).toBe('none')
    expect(Object.keys(data).sort()).toEqual(
      [
        'currentPeriodEnd',
        'productId',
        'purchasesEnabled',
        'status',
        'store',
        'syncedAt',
        'willRenew',
      ].sort()
    )
  })
})
