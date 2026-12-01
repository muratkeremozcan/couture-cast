import {
  forbiddenHttpErrorSchema,
  guardianConsentRevokeResponseSchema,
  guardianInvitationAcceptResponseSchema,
  guardianInvitationResponseSchema,
  signupResponseSchema,
  unauthorizedHttpErrorSchema,
  userProfileResponseSchema,
} from '@couture/api-client/contracts/http'
import type { TestInfo } from '@playwright/test'
import { PrismaClient } from '@prisma/client'
import { log } from '@seontechnologies/playwright-utils/log'
import { test, expect } from '../../support/fixtures/merged-fixtures'
import {
  authHeaders,
  createGuardianEmail,
  createTeenSignupPayload,
  extractErrorMessage,
  extractInvitationToken,
  isNonLocalEnvironment,
  isProdEnvironment,
  resolveApiBaseUrl,
} from '../../support/helpers/api-test'
import {
  acceptGuardianInvitationAs,
  cleanupGuardianConsentTestData,
  inviteGuardianAsTeen,
  type GuardianConsentCleanupTarget,
  type GuardianInvitationPayload,
} from '../../support/helpers/guardian-consent'
import {
  CONSENT_LANE_ONLY,
  CONSENT_OFF_ONLY,
  CONSENT_REQUIRED_TAG,
  e2eConsentPolicy,
} from '../../support/helpers/guardian-consent-policy'
import {
  createVerifiedIdentity,
  signUpVerifiedMember,
} from '../../support/helpers/verified-signup'

type GuardianRevokePayload = {
  guardianId: string
  teenId: string
}

test.describe(
  'Guardian consent lifecycle API contracts',
  { tag: CONSENT_REQUIRED_TAG },
  () => {
    let cleanupTargets: GuardianConsentCleanupTarget[] = []

    test.beforeEach(({}, testInfo) => {
      // This journey creates users, invitations, consent links, queue records,
      // and audit rows. Keep production blocked unless a dedicated seeded write
      // path exists.
      test.skip(
        isProdEnvironment(testInfo),
        'Skipping guardian consent lifecycle write-path contract tests in production.'
      )
      test.skip(e2eConsentPolicy() !== 'required_13_15', CONSENT_LANE_ONLY)
    })

    test.afterEach(async () => {
      await cleanupGuardianConsentTestData(cleanupTargets)
      cleanupTargets = []
    })

    test('[P0] grants consent, restores teen access, and blocks the teen again after revoke', async ({
      apiRequest,
      validateSchema,
    }, testInfo) => {
      const baseUrl = resolveApiBaseUrl(testInfo)
      const teenSignupPayload = createTeenSignupPayload(
        testInfo,
        'guardian-lifecycle-teen'
      )

      await log.step('Arrange: create a teen account that requires guardian consent.')
      // Story 8.1: the account is created from a verified identity through the finish step;
      // the helper fails unless it answers 201. Cleanup removes the bound Auth user too.
      const { signup: signupBody, accessToken: teenAccessToken } =
        await signUpVerifiedMember({
          apiBaseUrl: baseUrl,
          email: teenSignupPayload.email,
          birthdate: teenSignupPayload.birthdate,
        })
      cleanupTargets.push({
        teenEmail: teenSignupPayload.email,
        teenId: signupBody.userId,
      })
      await validateSchema(signupResponseSchema, signupBody, {
        shape: {
          age: 15,
          accountStatus: 'pending_guardian_consent',
          guardianConsentRequired: true,
        },
      })

      const invitationPayload: GuardianInvitationPayload = {
        teenId: signupBody.userId,
        guardianEmail: createGuardianEmail(testInfo, 'guardian-lifecycle-guardian'),
        consentLevel: 'full_access',
      }
      cleanupTargets.push({ guardianEmail: invitationPayload.guardianEmail })

      await log.step('Act: the teen creates a guardian invitation with their own bearer.')
      // Story 8.1 AC7: the invitation needs the teen's verified bearer.
      const invitationResponse = await inviteGuardianAsTeen(
        baseUrl,
        teenAccessToken,
        invitationPayload
      )

      expect(invitationResponse.status).toBe(201)
      await validateSchema(guardianInvitationResponseSchema, invitationResponse.body, {
        shape: {
          teenId: signupBody.userId,
          guardianEmail: invitationPayload.guardianEmail,
          consentLevel: 'full_access',
          deliveryQueued: true,
        },
      })
      const invitationBody = guardianInvitationResponseSchema.parse(
        invitationResponse.body
      )

      await log.step('Act: the invited guardian proves the address and accepts.')
      // Story 8.1 AC7: acceptance needs a verified identity for the invited address; the API
      // binds the guardian row to it, so cleanup removes this Auth user with the row.
      const guardian = await createVerifiedIdentity(invitationPayload.guardianEmail)
      cleanupTargets.push({ authUserId: guardian.authUserId })
      const acceptResponse = await acceptGuardianInvitationAs(
        baseUrl,
        guardian.accessToken,
        extractInvitationToken(invitationBody.invitationLink)
      )

      expect(acceptResponse.status).toBe(200)
      await validateSchema(guardianInvitationAcceptResponseSchema, acceptResponse.body, {
        shape: {
          teenId: signupBody.userId,
          guardianEmail: invitationPayload.guardianEmail,
          consentLevel: 'full_access',
        },
      })
      const acceptBody = guardianInvitationAcceptResponseSchema.parse(acceptResponse.body)
      cleanupTargets.push({ guardianId: acceptBody.guardianId })

      await log.step(
        'Assert: teen profile access is restored once guardian consent has been granted.'
      )
      const grantedTeenProfileResponse = await apiRequest({
        method: 'GET',
        path: '/api/v1/user/profile',
        baseUrl,
        headers: authHeaders(signupBody.userId, 'teen'),
      })

      expect(grantedTeenProfileResponse.status).toBe(200)
      await validateSchema(userProfileResponseSchema, grantedTeenProfileResponse.body, {
        shape: {
          user: {
            id: signupBody.userId,
            email: teenSignupPayload.email,
            role: 'teen',
          },
        },
      })
      const grantedTeenProfile = userProfileResponseSchema.parse(
        grantedTeenProfileResponse.body
      )
      expect(grantedTeenProfile.linkedGuardians).toContainEqual(
        expect.objectContaining({
          guardianId: acceptBody.guardianId,
          status: 'granted',
        })
      )

      const revokePayload: GuardianRevokePayload = {
        guardianId: acceptBody.guardianId,
        teenId: signupBody.userId,
      }

      await log.step('Act: revoke guardian consent as the linked guardian.')
      const revokeResponse = await apiRequest({
        method: 'POST',
        path: '/api/v1/guardian/revoke',
        baseUrl,
        body: revokePayload,
        headers: authHeaders(acceptBody.guardianId, 'guardian'),
      })

      expect(revokeResponse.status).toBe(200)
      await validateSchema(guardianConsentRevokeResponseSchema, revokeResponse.body, {
        shape: {
          guardianId: acceptBody.guardianId,
          teenId: signupBody.userId,
          remainingActiveGuardians: 0,
          sessionInvalidated: true,
          notificationQueued: true,
        },
      })
      const revokeBody = guardianConsentRevokeResponseSchema.parse(revokeResponse.body)
      expect(revokeBody.guardianId).toBe(acceptBody.guardianId)

      await log.step(
        'Assert: account preference changes are blocked after the last guardian revokes.'
      )
      const revokedTeenResponse = await apiRequest({
        method: 'PUT',
        path: '/api/v1/user/preferences',
        baseUrl,
        headers: authHeaders(signupBody.userId, 'teen'),
        body: { locale: 'en-US' },
      })

      expect(revokedTeenResponse.status).toBe(403)
      await validateSchema(forbiddenHttpErrorSchema, revokedTeenResponse.body, {
        shape: {
          statusCode: 403,
          error: 'Forbidden',
        },
      })
      expect(extractErrorMessage(revokedTeenResponse.body)).toContain(
        'Guardian consent required before continuing'
      )
    })
  }
)

// Story 8.1 AC7: the invitation answers only to the teen it belongs to, and the acceptance only to
// a verified identity for the invited address. A refused call writes nothing: no link reaches
// the caller and the invitation stays pending. These read the local database to prove that, so
// they run only in the local lane (local Supabase verifies the bearers there).
test.describe(
  'Guardian consent caller checks (Story 8.1 AC7)',
  { tag: CONSENT_REQUIRED_TAG },
  () => {
    const prisma = new PrismaClient()
    let cleanupTargets: GuardianConsentCleanupTarget[] = []

    test.beforeEach(({}, testInfo) => {
      test.skip(
        isNonLocalEnvironment(testInfo),
        'Reads the local database to prove refused calls wrote nothing.'
      )
      test.skip(e2eConsentPolicy() !== 'required_13_15', CONSENT_LANE_ONLY)
    })

    test.afterEach(async () => {
      await cleanupGuardianConsentTestData(cleanupTargets)
      cleanupTargets = []
    })

    test.afterAll(() => prisma.$disconnect())

    /** A 15-year-old waiting on guardian consent, with the bearer of their verified identity. */
    async function pendingTeen(testInfo: TestInfo, prefix: string) {
      const payload = createTeenSignupPayload(testInfo, prefix)
      const teen = await signUpVerifiedMember({
        apiBaseUrl: resolveApiBaseUrl(testInfo),
        email: payload.email,
        birthdate: payload.birthdate,
      })
      cleanupTargets.push({ teenEmail: payload.email, teenId: teen.userId })
      expect(teen.signup.accountStatus).toBe('pending_guardian_consent')
      return teen
    }

    const invitationsTo = (guardianEmail: string) =>
      prisma.guardianInvitation.findMany({
        where: { guardian_email: { equals: guardianEmail, mode: 'insensitive' } },
        select: { accepted_at: true, accepted_guardian_id: true },
      })

    const teenCompliance = async (teenId: string) =>
      (
        (await prisma.userProfile.findUnique({ where: { user_id: teenId } }))
          ?.preferences as { compliance?: { accountStatus?: string } } | null
      )?.compliance?.accountStatus

    test("[P0] an invitation needs the teen's own bearer and hands no link to anyone else", async ({
      apiRequest,
    }, testInfo) => {
      const baseUrl = resolveApiBaseUrl(testInfo)
      const teen = await pendingTeen(testInfo, 'guardian-ac7-invite-teen')
      const guardianEmail = createGuardianEmail(testInfo, 'guardian-ac7-invite')
      cleanupTargets.push({ guardianEmail })
      const payload: GuardianInvitationPayload = {
        teenId: teen.userId,
        guardianEmail,
        consentLevel: 'full_access',
      }

      await log.step('Without a bearer the invitation is refused with 401.')
      const anonymous = await apiRequest({
        method: 'POST',
        path: '/api/v1/guardian/invitations',
        baseUrl,
        body: payload,
      })
      expect(anonymous.status).toBe(401)
      unauthorizedHttpErrorSchema.parse(anonymous.body)
      expect(JSON.stringify(anonymous.body)).not.toContain('token=')

      await log.step("Another teen's verified bearer is refused with 403.")
      const otherTeen = await pendingTeen(testInfo, 'guardian-ac7-other-teen')
      const impostor = await inviteGuardianAsTeen(baseUrl, otherTeen.accessToken, payload)
      expect(impostor.status).toBe(403)
      forbiddenHttpErrorSchema.parse(impostor.body)
      expect(JSON.stringify(impostor.body)).not.toContain('token=')

      await log.step('Neither refusal wrote an invitation.')
      expect(await invitationsTo(guardianEmail)).toEqual([])
      expect(await teenCompliance(teen.userId)).toBe('pending_guardian_consent')
    })

    test('[P0] acceptance needs a verified bearer for the invited address and a refusal leaves the invitation pending', async ({
      apiRequest,
    }, testInfo) => {
      const baseUrl = resolveApiBaseUrl(testInfo)
      const teen = await pendingTeen(testInfo, 'guardian-ac7-accept-teen')
      const guardianEmail = createGuardianEmail(testInfo, 'guardian-ac7-accept')
      const strangerEmail = createGuardianEmail(testInfo, 'guardian-ac7-stranger')
      cleanupTargets.push({ guardianEmail }, { guardianEmail: strangerEmail })

      const invitation = await inviteGuardianAsTeen(baseUrl, teen.accessToken, {
        teenId: teen.userId,
        guardianEmail,
        consentLevel: 'full_access',
      })
      expect(invitation.status).toBe(201)
      const token = extractInvitationToken(
        guardianInvitationResponseSchema.parse(invitation.body).invitationLink
      )

      await log.step('Without a bearer the acceptance is refused with 401.')
      const anonymous = await apiRequest({
        method: 'POST',
        path: '/api/v1/guardian/accept',
        baseUrl,
        body: { token },
      })
      expect(anonymous.status).toBe(401)
      unauthorizedHttpErrorSchema.parse(anonymous.body)

      await log.step('A verified identity for a different address is refused with 403.')
      const stranger = await createVerifiedIdentity(strangerEmail)
      cleanupTargets.push({ authUserId: stranger.authUserId })
      const refused = await acceptGuardianInvitationAs(
        baseUrl,
        stranger.accessToken,
        token
      )
      expect(refused.status).toBe(403)
      expect(forbiddenHttpErrorSchema.parse(refused.body).message).toBe(
        'Sign in with the invited guardian address to accept.'
      )

      await log.step(
        'Nothing was granted: the invitation is pending and no row was bound.'
      )
      expect(await invitationsTo(guardianEmail)).toEqual([
        { accepted_at: null, accepted_guardian_id: null },
      ])
      expect(
        await prisma.guardianConsent.count({ where: { teen_id: teen.userId } })
      ).toBe(0)
      expect(
        await prisma.user.count({
          where: { email: { equals: strangerEmail, mode: 'insensitive' } },
        })
      ).toBe(0)
      expect(await teenCompliance(teen.userId)).toBe('pending_guardian_consent')

      await log.step('The invited guardian still accepts, bound to their own identity.')
      const guardian = await createVerifiedIdentity(guardianEmail)
      cleanupTargets.push({ authUserId: guardian.authUserId })
      const accepted = await acceptGuardianInvitationAs(
        baseUrl,
        guardian.accessToken,
        token
      )
      expect(accepted.status).toBe(200)
      const acceptBody = guardianInvitationAcceptResponseSchema.parse(accepted.body)
      cleanupTargets.push({ guardianId: acceptBody.guardianId })
      expect(
        await prisma.user.findUnique({
          where: { id: acceptBody.guardianId },
          select: { auth_user_id: true },
        })
      ).toEqual({ auth_user_id: guardian.authUserId })
      expect(await teenCompliance(teen.userId)).toBe('active')
    })
  }
)

// Owner ruling 2026-11-16: with guardian consent off a teen is active at signup, reads their own
// profile, and the invitation endpoint refuses with 409 before writing anything.
test.describe('Guardian consent off: a teen needs no guardian', () => {
  let cleanupTargets: GuardianConsentCleanupTarget[] = []

  test.beforeEach(({}, testInfo) => {
    test.skip(
      isProdEnvironment(testInfo),
      'Skipping signup write-path tests in production.'
    )
    test.skip(e2eConsentPolicy() === 'required_13_15', CONSENT_OFF_ONLY)
  })

  test.afterEach(async () => {
    await cleanupGuardianConsentTestData(cleanupTargets)
    cleanupTargets = []
  })

  test('[P0] a 14-year-old is active, reads their profile, and no invitation is minted', async ({
    apiRequest,
  }, testInfo) => {
    const baseUrl = resolveApiBaseUrl(testInfo)
    const payload = createTeenSignupPayload(testInfo, 'guardian-off-teen', 14)
    // Story 8.1: the account is created from a verified identity through the finish step.
    const { signup: teen, accessToken: teenAccessToken } = await signUpVerifiedMember({
      apiBaseUrl: baseUrl,
      email: payload.email,
      birthdate: payload.birthdate,
    })
    cleanupTargets.push({ teenEmail: payload.email, teenId: teen.userId })
    expect(teen).toMatchObject({
      accountStatus: 'active',
      guardianConsentRequired: false,
    })

    const profile = await apiRequest({
      method: 'GET',
      path: '/api/v1/user/profile',
      baseUrl,
      headers: authHeaders(teen.userId, 'teen'),
    })
    expect(profile.status).toBe(200)
    expect(userProfileResponseSchema.parse(profile.body).user.id).toBe(teen.userId)

    // Story 8.1 AC7: the teen's own bearer, so the 409 is the policy and not a missing caller.
    const invitation = await inviteGuardianAsTeen(baseUrl, teenAccessToken, {
      teenId: teen.userId,
      guardianEmail: createGuardianEmail(testInfo, 'guardian-off'),
      consentLevel: 'read_only',
    })
    expect(invitation.status).toBe(409)
    expect(invitation.body).toEqual({
      statusCode: 409,
      code: 'guardian_consent_off',
      message: 'Guardian consent is not used.',
    })
  })
})
