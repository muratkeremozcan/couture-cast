// Learning path Step 12: Cross-surface E2E confidence.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-12-cross-surface-e2e-confidence
// Learning path Step 104: Email signup and database identity safety.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-104-email-signup-and-database-identity-safety
//
// Story 8.1: an account is created only after its address is proven. Every case below starts
// from a verified Supabase identity and runs the age gate on the finish step,
// `POST /api/v1/auth/signup/federated`, whose body is the birthdate alone. The old
// unauthenticated `POST /api/v1/auth/signup` is gone, and the last case proves it stores nothing.
//
// playwright-utils deviation: the finish and status calls carry a real verified bearer, so they
// go through the shared helper's plain fetch to keep that bearer out of request logs.
// `apiRequest` still covers the unauthenticated removed-route probe.
import type { TestInfo } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'
import {
  badRequestHttpErrorSchema,
  conflictHttpErrorSchema,
  federatedSignupForbiddenSchema,
  federatedSignupStatusResponseSchema,
  signupResponseSchema,
} from '@couture/api-client/contracts/http'
import { deploymentCookie } from '../../global-setup-vercel-bypass'
import { test, expect } from '../../support/fixtures/merged-fixtures'
import {
  buildUniqueId,
  createBirthdate,
  extractErrorMessage,
  isProdEnvironment,
  resolveApiBaseUrl,
} from '../../support/helpers/api-test'
import {
  CONSENT_LANE_ONLY,
  CONSENT_OFF_ONLY,
  CONSENT_REQUIRED_TAG,
  e2eConsentPolicy,
} from '../../support/helpers/guardian-consent-policy'
import {
  createVerifiedIdentity,
  deleteVerifiedIdentities,
  finishSignup,
  verifiedSignupAuthConfig,
  type VerifiedIdentity,
} from '../../support/helpers/verified-signup'

/** Auth users this worker created; each test's afterEach removes its own. */
const createdAuthUserIds: string[] = []

async function verifiedIdentity(
  testInfo: TestInfo,
  prefix: string
): Promise<VerifiedIdentity> {
  const identity = await createVerifiedIdentity(
    `${buildUniqueId(prefix, testInfo)}@synthetic.test`
  )
  createdAuthUserIds.push(identity.authUserId)
  return identity
}

/** `GET /api/v1/auth/signup/federated` for a verified identity: what the API holds for it. */
async function federatedStatus(apiBaseUrl: string, accessToken: string) {
  const response = await fetch(
    `${apiBaseUrl.replace(/\/$/, '')}/api/v1/auth/signup/federated`,
    {
      headers: {
        ...deploymentCookie(apiBaseUrl),
        authorization: `Bearer ${accessToken}`,
      },
    }
  )
  expect(response.status).toBe(200)
  return federatedSignupStatusResponseSchema.parse(await response.json()).status
}

test.describe('Signup age-gate API contracts', () => {
  test.beforeEach(({}, testInfo) => {
    // These checks create accounts in the backing store. Keep them out of prod
    // until dedicated cleanup/isolation exists for signup identities.
    test.skip(
      isProdEnvironment(testInfo),
      'Skipping signup write-path contract tests in production.'
    )
  })

  test.afterEach(async () => {
    const authUserIds = createdAuthUserIds.splice(0)
    if (authUserIds.length > 0) await deleteVerifiedIdentities(authUserIds)
  })

  test('[P0] returns 403 underage for children younger than thirteen and deletes the identity', async ({
    validateSchema,
  }, testInfo) => {
    const identity = await verifiedIdentity(testInfo, 'signup-under-13')
    const { status, body } = await finishSignup(
      resolveApiBaseUrl(testInfo),
      identity.accessToken,
      { birthdate: createBirthdate(12) }
    )

    expect(status).toBe(403)
    await validateSchema(federatedSignupForbiddenSchema, body, {
      shape: { statusCode: 403, error: 'Forbidden', code: 'underage' },
    })
    expect(extractErrorMessage(body)).toContain('You must be 13 or older')
    // Story 8.1: a refused child keeps no Auth identity either.
    const config = verifiedSignupAuthConfig()
    const admin = createClient(config.url, config.serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    }).auth.admin
    const lookup = await admin.getUserById(identity.authUserId)
    expect(lookup.data.user).toBeNull()
  })

  // Owner ruling 2026-11-16: guardian consent is off, so 13 to 15 signs up active.
  for (const age of [13, 14, 15])
    test(`[P0] returns active status with no guardian for age ${age} while consent is off`, async ({
      validateSchema,
    }, testInfo) => {
      test.skip(e2eConsentPolicy() === 'required_13_15', CONSENT_OFF_ONLY)
      const identity = await verifiedIdentity(testInfo, `signup-consent-off-${age}`)
      const { status, body } = await finishSignup(
        resolveApiBaseUrl(testInfo),
        identity.accessToken,
        { birthdate: createBirthdate(age) }
      )

      expect(status).toBe(201)
      await validateSchema(signupResponseSchema, body, {
        shape: { age, accountStatus: 'active', guardianConsentRequired: false },
      })
    })

  test(
    '[P0] returns pending guardian consent for ages thirteen through fifteen',
    {
      tag: CONSENT_REQUIRED_TAG,
    },
    async ({ validateSchema }, testInfo) => {
      test.skip(e2eConsentPolicy() !== 'required_13_15', CONSENT_LANE_ONLY)
      const identity = await verifiedIdentity(testInfo, 'signup-guardian-required')
      const { status, body } = await finishSignup(
        resolveApiBaseUrl(testInfo),
        identity.accessToken,
        { birthdate: createBirthdate(15) }
      )

      expect(status).toBe(201)
      await validateSchema(signupResponseSchema, body, {
        shape: {
          age: 15,
          accountStatus: 'pending_guardian_consent',
          guardianConsentRequired: true,
        },
      })
    }
  )

  test('[P0] returns active status for users sixteen and older @deployed-smoke', async ({
    validateSchema,
  }, testInfo) => {
    const identity = await verifiedIdentity(testInfo, 'signup-active')
    const { status, body } = await finishSignup(
      resolveApiBaseUrl(testInfo),
      identity.accessToken,
      { birthdate: createBirthdate(16) }
    )

    expect(status).toBe(201)
    await validateSchema(signupResponseSchema, body, {
      shape: {
        age: 16,
        accountStatus: 'active',
        guardianConsentRequired: false,
      },
    })
  })

  test('[P1] returns 400 for a finish body that is not the birthdate alone', async ({
    validateSchema,
  }, testInfo) => {
    const baseUrl = resolveApiBaseUrl(testInfo)
    const identity = await verifiedIdentity(testInfo, 'signup-invalid-payload')
    // Story 8.1: the address comes from the verified identity, so an email key is refused too.
    const invalidBodies = [
      {},
      { birthdate: 'not-a-date' },
      { birthdate: createBirthdate(30), email: identity.email },
    ]

    for (const body of invalidBodies) {
      const response = await finishSignup(baseUrl, identity.accessToken, body)
      expect(response.status, JSON.stringify(body)).toBe(400)
      await validateSchema(badRequestHttpErrorSchema, response.body, {
        shape: { statusCode: 400, error: 'Bad Request' },
      })
    }
    // A refused body stores nothing: the address still has no account.
    expect(await federatedStatus(baseUrl, identity.accessToken)).toBe('needs_birthdate')
  })

  test('[P1] returns 409 when the address already has an account', async ({
    validateSchema,
  }, testInfo) => {
    const baseUrl = resolveApiBaseUrl(testInfo)
    const identity = await verifiedIdentity(testInfo, 'signup-duplicate')
    const birthdate = createBirthdate(16)

    const firstResponse = await finishSignup(baseUrl, identity.accessToken, { birthdate })
    expect(firstResponse.status).toBe(201)
    await validateSchema(signupResponseSchema, firstResponse.body, {
      shape: {
        age: 16,
        accountStatus: 'active',
        guardianConsentRequired: false,
      },
    })

    const duplicateResponse = await finishSignup(baseUrl, identity.accessToken, {
      birthdate,
    })

    expect(duplicateResponse.status).toBe(409)
    await validateSchema(conflictHttpErrorSchema, duplicateResponse.body, {
      shape: { statusCode: 409, error: 'Conflict' },
    })
    expect(extractErrorMessage(duplicateResponse.body)).toContain(
      'already has a CoutureCast account'
    )
  })

  test('[P0] the removed unauthenticated signup route answers 404 and stores no account', async ({
    apiRequest,
  }, testInfo) => {
    const baseUrl = resolveApiBaseUrl(testInfo)
    const email = `${buildUniqueId('signup-removed-route', testInfo)}@synthetic.test`

    // Story 8.1: an address nobody proved can no longer create an account.
    const { status } = await apiRequest({
      method: 'POST',
      path: '/api/v1/auth/signup',
      baseUrl,
      body: { email, birthdate: createBirthdate(30) },
    })
    expect(status).toBe(404)

    // The owner of that address, once verified, still finds no account to sign in to.
    const identity = await createVerifiedIdentity(email)
    createdAuthUserIds.push(identity.authUserId)
    expect(await federatedStatus(baseUrl, identity.accessToken)).toBe('needs_birthdate')
  })
})
