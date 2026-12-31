// Creates a full accepted guardian-consent state through public API contracts so browser
// specs can start from realistic data without repeating signup/invite/accept setup.
import type { TestInfo } from '@playwright/test'
import { PrismaClient, type Prisma } from '@prisma/client'
import {
  guardianInvitationAcceptResponseSchema,
  guardianInvitationResponseSchema,
} from '@couture/api-client/contracts/http'
import { deploymentCookie } from '../../global-setup-vercel-bypass'
import {
  createGuardianEmail,
  createTeenSignupPayload,
  extractInvitationToken,
  resolveApiBaseUrl,
  type ApiRequestFixture,
} from './api-test'
import {
  createVerifiedIdentity,
  deleteVerifiedIdentities,
  signUpVerifiedMember,
} from './verified-signup'

export type GuardianInvitationPayload = {
  teenId: string
  guardianEmail: string
  consentLevel: 'read_only' | 'full_access'
}

type GuardianAcceptPayload = {
  token: string
}

export type AcceptedGuardianConsent = {
  teenEmail: string
  guardianEmail: string
  teenId: string
  guardianId: string
}

export type GuardianConsentCleanupTarget = {
  guardianEmail?: string
  guardianId?: string
  teenEmail?: string
  teenId?: string
  /**
   * Story 8.1 AC7: a verified Auth identity the spec created that may never be bound to a row
   * (a refused acceptance, a setup that failed before the binding). Deleted even with no rows.
   */
  authUserId?: string
}

export type GuardianCallResult = { status: number; body: unknown }

/**
 * Story 8.1 AC7: the invitation and acceptance calls carry a real verified Supabase bearer.
 * playwright-utils deviation: plain fetch, as the verified-signup finish step does, because a
 * failed Playwright API fixture request prints its outgoing headers (the bearer) into the error.
 * Without `accessToken` the call goes out with no authorization header at all.
 */
async function postGuardianCall(
  apiBaseUrl: string,
  path: string,
  accessToken: string | undefined,
  body: unknown
): Promise<GuardianCallResult> {
  const response = await fetch(`${apiBaseUrl.replace(/\/$/, '')}${path}`, {
    method: 'POST',
    headers: {
      ...deploymentCookie(apiBaseUrl),
      ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  })
  const text = await response.text()
  let parsed: unknown = text
  try {
    parsed = text ? JSON.parse(text) : undefined
  } catch {
    // Non-JSON bodies are returned as text.
  }
  return { status: response.status, body: parsed }
}

/** Story 8.1 AC7: only the teen's own verified bearer may create the invitation. */
export function inviteGuardianAsTeen(
  apiBaseUrl: string,
  teenAccessToken: string | undefined,
  payload: GuardianInvitationPayload
): Promise<GuardianCallResult> {
  return postGuardianCall(
    apiBaseUrl,
    '/api/v1/guardian/invitations',
    teenAccessToken,
    payload
  )
}

/**
 * Story 8.1 AC7: acceptance needs a verified bearer whose address is the invited guardian
 * address; the API binds (or creates) the guardian row for that Auth identity.
 */
export function acceptGuardianInvitationAs(
  apiBaseUrl: string,
  guardianAccessToken: string | undefined,
  token: string
): Promise<GuardianCallResult> {
  return postGuardianCall(apiBaseUrl, '/api/v1/guardian/accept', guardianAccessToken, {
    token,
  } satisfies GuardianAcceptPayload)
}

function assertStatus(
  actualStatus: number,
  expectedStatus: number,
  context: string,
  body: unknown
) {
  if (actualStatus !== expectedStatus) {
    throw new Error(
      `${context} failed with status ${actualStatus}: ${JSON.stringify(body)}`
    )
  }
}

function uniqueDefined(values: (string | null | undefined)[]): string[] {
  return [...new Set(values.filter((value): value is string => Boolean(value)))]
}

function normalizeEmail(value: string): string {
  return value.trim().toLowerCase()
}

function createGuardianInvitationWhere(
  userIds: string[],
  emails: string[]
): Prisma.GuardianInvitationWhereInput | null {
  const or: Prisma.GuardianInvitationWhereInput[] = []

  if (userIds.length > 0) {
    or.push({ teen_id: { in: userIds } })
    or.push({ accepted_guardian_id: { in: userIds } })
  }

  if (emails.length > 0) {
    or.push({ guardian_email: { in: emails } })
  }

  return or.length > 0 ? { OR: or } : null
}

function createUserWhere(
  userIds: string[],
  emails: string[]
): Prisma.UserWhereInput | null {
  const or: Prisma.UserWhereInput[] = []

  if (userIds.length > 0) {
    or.push({ id: { in: userIds } })
  }

  if (emails.length > 0) {
    or.push({ email: { in: emails } })
  }

  return or.length > 0 ? { OR: or } : null
}

export async function cleanupGuardianConsentTestData(
  targets: GuardianConsentCleanupTarget[]
): Promise<void> {
  if (targets.length === 0) {
    return
  }
  // Story 8.1 AC7: identities named outright go even when no app row was ever bound to them.
  const explicitAuthUserIds = uniqueDefined(targets.map((target) => target.authUserId))
  if (!process.env.DATABASE_URL) {
    if (explicitAuthUserIds.length > 0)
      await deleteVerifiedIdentities(explicitAuthUserIds)
    return
  }

  const prisma = new PrismaClient()

  try {
    const targetEmails = uniqueDefined(
      targets.flatMap((target) => [target.teenEmail, target.guardianEmail])
    ).map(normalizeEmail)
    const explicitUserIds = uniqueDefined(
      targets.flatMap((target) => [target.teenId, target.guardianId])
    )
    const invitationWhere = createGuardianInvitationWhere(explicitUserIds, targetEmails)
    const invitations = invitationWhere
      ? await prisma.guardianInvitation.findMany({
          where: invitationWhere,
          select: {
            accepted_guardian_id: true,
            guardian_email: true,
            teen_id: true,
          },
        })
      : []
    const discoveredEmails = uniqueDefined([
      ...targetEmails,
      ...invitations.map((invitation) => invitation.guardian_email),
    ]).map(normalizeEmail)
    const discoveredUserIds = uniqueDefined([
      ...explicitUserIds,
      ...invitations.map((invitation) => invitation.teen_id),
      ...invitations.map((invitation) => invitation.accepted_guardian_id),
    ])
    const userWhere = createUserWhere(discoveredUserIds, discoveredEmails)
    const users = userWhere
      ? await prisma.user.findMany({
          where: userWhere,
          select: { id: true, auth_user_id: true },
        })
      : []
    const userIds = uniqueDefined([...discoveredUserIds, ...users.map((user) => user.id)])
    // Story 8.1: verified signups bind each row to an Auth user, which goes with the row.
    const authUserIds = uniqueDefined([
      ...explicitAuthUserIds,
      ...users.map((user) => user.auth_user_id),
    ])
    const finalInvitationWhere = createGuardianInvitationWhere(userIds, discoveredEmails)

    if (userIds.length === 0 && !finalInvitationWhere) {
      if (authUserIds.length > 0) await deleteVerifiedIdentities(authUserIds)
      return
    }

    // Interactive transaction so all operations share one connection.
    // session_replication_role='replica' disables user-defined triggers for this
    // session, which lets us delete AuditLog rows that are otherwise protected by
    // the block_audit_log_mutation trigger added in the harden_audit_log_immutability
    // migration. The postgres superuser (used by local DATABASE_URL) has this privilege.
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SET LOCAL session_replication_role = 'replica'`
      await tx.eventEnvelope.deleteMany({ where: { user_id: { in: userIds } } })
      await tx.auditLog.deleteMany({ where: { user_id: { in: userIds } } })
      await tx.guardianConsent.deleteMany({
        where: { OR: [{ guardian_id: { in: userIds } }, { teen_id: { in: userIds } }] },
      })
      await tx.guardianInvitation.deleteMany({
        where: finalInvitationWhere ?? { id: { in: [] } },
      })
      await tx.comfortPreferences.deleteMany({ where: { user_id: { in: userIds } } })
      await tx.userProfile.deleteMany({ where: { user_id: { in: userIds } } })
      await tx.user.deleteMany({ where: { id: { in: userIds } } })
    })
    if (authUserIds.length > 0) await deleteVerifiedIdentities(authUserIds)
  } finally {
    await prisma.$disconnect()
  }
}

/**
 * A teen with accepted guardian consent. `_apiRequest` stays for the existing call sites; the
 * bearer-carrying calls go through `postGuardianCall` (see its playwright-utils deviation).
 */
export async function createAcceptedGuardianConsent(
  _apiRequest: ApiRequestFixture,
  testInfo: TestInfo
): Promise<AcceptedGuardianConsent> {
  const baseUrl = resolveApiBaseUrl(testInfo)
  const teenSignupPayload = createTeenSignupPayload(
    testInfo,
    'guardian-ui-dashboard-teen'
  )
  const guardianEmail = createGuardianEmail(testInfo, 'guardian-ui-dashboard')

  // Story 8.1: the teen account is created from a verified identity through the finish step;
  // the helper fails unless it answers 201. Cleanup removes the bound Auth user with the row.
  const teen = await signUpVerifiedMember({
    apiBaseUrl: baseUrl,
    email: teenSignupPayload.email,
    birthdate: teenSignupPayload.birthdate,
  })
  // Story 8.1 AC7: the guardian proves the invited address with its own verified identity.
  let guardianAuthUserId: string | undefined

  try {
    // Story 8.1 AC7: the teen's own bearer creates the invitation.
    const invitationResponse = await inviteGuardianAsTeen(baseUrl, teen.accessToken, {
      teenId: teen.userId,
      guardianEmail,
      consentLevel: 'full_access',
    })
    assertStatus(
      invitationResponse.status,
      201,
      'Guardian consent invitation setup',
      invitationResponse.body
    )
    const invitationBody = guardianInvitationResponseSchema.parse(invitationResponse.body)

    const guardian = await createVerifiedIdentity(guardianEmail)
    guardianAuthUserId = guardian.authUserId
    const acceptResponse = await acceptGuardianInvitationAs(
      baseUrl,
      guardian.accessToken,
      extractInvitationToken(invitationBody.invitationLink)
    )
    assertStatus(
      acceptResponse.status,
      200,
      'Guardian consent acceptance setup',
      acceptResponse.body
    )
    const acceptBody = guardianInvitationAcceptResponseSchema.parse(acceptResponse.body)

    return {
      teenEmail: teenSignupPayload.email,
      guardianEmail,
      teenId: teen.userId,
      guardianId: acceptBody.guardianId,
    }
  } catch (failure) {
    // A setup that stops half way leaves nothing behind: rows, invitation and both identities.
    await cleanupGuardianConsentTestData([
      { teenEmail: teenSignupPayload.email, teenId: teen.userId, guardianEmail },
      { authUserId: teen.authUserId },
      { authUserId: guardianAuthUserId },
    ]).catch(() => undefined)
    throw failure
  }
}
