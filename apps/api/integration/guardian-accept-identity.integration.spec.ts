// Learning path Step 104: Email signup and database identity safety.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-104-email-signup-and-database-identity-safety
// Story 8.1 AC7 and AC8 over real HTTP and a real database, guardian consent policy on.
//
// AC7: only the teen an invitation belongs to creates it and receives its link, and accepting
// creates or binds the guardian row and grants consent only for the verified identity of the
// invited address. AC8: the first binding of a row to an identity retires any password someone
// set on that identity before the owner confirmed the address, and fails closed when the Auth
// Admin API cannot. Supabase `/auth/v1/user` is doubled at the fetch boundary; the Auth Admin
// API is the SUPABASE_AUTH_ADMIN double.
// Plan: _bmad-output/test-artifacts/test-design/cc81-email-signup-identity-safety-test-design.md
import 'reflect-metadata'
import { randomUUID } from 'node:crypto'
import { PrismaClient } from '@prisma/client'
import { Test } from '@nestjs/testing'
import { ServiceUnavailableException, type INestApplication } from '@nestjs/common'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { isolatedCommunityDatabase } from './helpers/isolated-community-database.js'
import { useGuardianConsentPolicy } from './helpers/guardian-consent-policy.js'
import { listenHttpApp } from '../src/testing/loopback-http-app.js'
import { birthdateForAge } from '../src/testing/birthdate.js'
import { bindRequestContext } from '../src/logger/request-context.js'
import {
  ANALYTICS_CLIENT,
  type AnalyticsClient,
} from '../src/analytics/analytics.service.js'
import { AccessTokenIdentityService } from '../src/modules/auth/access-token-identity.service.js'
import { GuardianConsentStateService } from '../src/modules/auth/guardian-consent-state.service.js'
import { type UserSessionService } from '../src/modules/auth/user-session.service.js'
import { PROVISIONED_BY_OPERATORS } from '../src/modules/auth/pre-registered-password.js'
import {
  SUPABASE_AUTH_ADMIN,
  type SupabaseAuthAdmin,
} from '../src/modules/auth/supabase-auth-admin.js'
import { RequestAuthGuard, RolesGuard } from '../src/modules/auth/security.guards.js'
import { GuardianController } from '../src/modules/guardian/guardian.controller.js'
import { GuardianService } from '../src/modules/guardian/guardian.service.js'

const IDENTITY_ORIGIN = 'https://story81.identity.invalid'
const database = isolatedCommunityDatabase()
const prisma = new PrismaClient({ datasources: { db: { url: database.url } } })

type AuthUser = {
  id: string
  email: string
  email_confirmed_at: string
  app_metadata: Record<string, unknown>
}
const authUsers = new Map<string, AuthUser>()

const admin = {
  deleteUser: vi.fn(),
  listUsers: vi.fn(),
  // The owner's bearer: Auth replaces the password and keeps that one session.
  replacePassword: vi.fn<(accessToken: string) => Promise<void>>(),
  signOutOtherSessions: vi.fn<(accessToken: string) => Promise<void>>(),
}
const identity = new AccessTokenIdentityService(
  prisma,
  admin as unknown as SupabaseAuthAdmin
)
const analytics = { capture: vi.fn() }
const sessions = { invalidateUserSessions: vi.fn().mockResolvedValue(undefined) }

let app: INestApplication
let url: string
let nativeFetch: typeof fetch

/** A verified Supabase identity for `email`, keyed by its bearer. */
function verified(email: string, appMetadata: Record<string, unknown> = {}) {
  const bearer = `g-bearer-${randomUUID()}`
  const user: AuthUser = {
    id: randomUUID(),
    email,
    email_confirmed_at: new Date().toISOString(),
    app_metadata: { provider: 'email', providers: ['email'], ...appMetadata },
  }
  authUsers.set(bearer, user)
  return { bearer, user }
}

const address = () => `g81-${randomUUID()}@synthetic.test`

/** A pending 14-year-old bound to their own verified identity. */
async function pendingTeen() {
  const teen = verified(address())
  const row = await prisma.user.create({
    data: {
      email: teen.user.email,
      auth_user_id: teen.user.id,
      profile: {
        create: {
          birthdate: birthdateForAge(14),
          preferences: {
            compliance: {
              accountStatus: 'pending_guardian_consent',
              guardianConsentRequired: true,
            },
          },
        },
      },
      comfort_profile: { create: {} },
    },
  })
  return { ...teen, userId: row.id }
}

function post(path: string, body: unknown, bearer?: string) {
  return nativeFetch(`${url}${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
    },
    body: JSON.stringify(body),
  })
}

async function invite(
  teen: Awaited<ReturnType<typeof pendingTeen>>,
  guardianEmail: string
) {
  const response = await post(
    '/api/v1/guardian/invitations',
    { teenId: teen.userId, guardianEmail, consentLevel: 'read_only' },
    teen.bearer
  )
  expect(response.status).toBe(201)
  const body = (await response.json()) as { invitationLink: string }
  return new URL(body.invitationLink).searchParams.get('token')!
}

const rowsFor = (email: string) =>
  prisma.user.findMany({ where: { email: { equals: email, mode: 'insensitive' } } })
const consentsFor = (teenId: string) =>
  prisma.guardianConsent.findMany({ where: { teen_id: teenId, status: 'granted' } })
const invitationFor = (teenId: string) =>
  prisma.guardianInvitation.findFirstOrThrow({ where: { teen_id: teenId } })

beforeAll(async () => {
  await database.migrate()
  vi.stubEnv('TEST_ENV', '')
  vi.stubEnv('VERCEL_ENV', '')
  vi.stubEnv('SUPABASE_URL', IDENTITY_ORIGIN)
  vi.stubEnv('SUPABASE_ANON_KEY', 'story81-synthetic-anon-key')
  nativeFetch = globalThis.fetch
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const target =
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (!target.startsWith(IDENTITY_ORIGIN)) return nativeFetch(input, init)
    if (new URL(target).pathname !== '/auth/v1/user')
      throw new Error(`Unexpected Supabase call ${new URL(target).pathname}`)
    const bearer =
      new Headers(init?.headers).get('authorization')?.replace(/^Bearer /, '') ?? ''
    const user = authUsers.get(bearer)
    return user
      ? Response.json(user)
      : Response.json({ msg: 'invalid JWT' }, { status: 401 })
  })

  const module = await Test.createTestingModule({
    controllers: [GuardianController],
    providers: [
      {
        // Vitest's transform emits no decorator metadata, so the constructor is called directly.
        provide: GuardianService,
        useFactory: () =>
          new GuardianService(
            analytics as unknown as AnalyticsClient,
            prisma,
            new GuardianConsentStateService(prisma),
            sessions as unknown as UserSessionService,
            undefined,
            admin as unknown as SupabaseAuthAdmin
          ),
      },
      { provide: AccessTokenIdentityService, useValue: identity },
      // The revoke route's RequestAuthGuard resolves these, though no case here calls it.
      {
        provide: GuardianConsentStateService,
        useValue: new GuardianConsentStateService(prisma),
      },
      RequestAuthGuard,
      RolesGuard,
      { provide: PrismaClient, useValue: prisma },
      { provide: ANALYTICS_CLIENT, useValue: analytics },
      { provide: SUPABASE_AUTH_ADMIN, useValue: admin },
    ],
  }).compile()
  app = module.createNestApplication()
  app.useLogger(false)
  app.use(bindRequestContext)
  url = await listenHttpApp(app)
}, 60_000)

afterAll(async () => {
  await app?.close()
  await prisma.$disconnect()
  await database.drop()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

beforeEach(() => {
  admin.replacePassword.mockReset()
  admin.replacePassword.mockResolvedValue(undefined)
  admin.signOutOtherSessions.mockReset()
  admin.signOutOtherSessions.mockResolvedValue(undefined)
})

describe('Story 8.1 AC7: invitations go back only to their teen', () => {
  useGuardianConsentPolicy('required_13_15')

  it('8.1-G-01: an unauthenticated invitation is refused and issues no token', async () => {
    const teen = await pendingTeen()
    const response = await post('/api/v1/guardian/invitations', {
      teenId: teen.userId,
      guardianEmail: address(),
      consentLevel: 'read_only',
    })
    expect(response.status).toBe(401)
    expect(await response.text()).not.toMatch(/token=|invitationLink/)
    expect(
      await prisma.guardianInvitation.count({ where: { teen_id: teen.userId } })
    ).toBe(0)
  })

  it('8.1-G-02: another member cannot invite for a teen', async () => {
    const teen = await pendingTeen()
    const other = await pendingTeen()
    const response = await post(
      '/api/v1/guardian/invitations',
      { teenId: teen.userId, guardianEmail: address(), consentLevel: 'read_only' },
      other.bearer
    )
    expect(response.status).toBe(403)
    expect(await response.text()).not.toMatch(/token=|invitationLink/)
    expect(
      await prisma.guardianInvitation.count({ where: { teen_id: teen.userId } })
    ).toBe(0)
  })
})

describe('Story 8.1 AC7 and AC8: accepting needs the invited address, proved', () => {
  useGuardianConsentPolicy('required_13_15')

  it('8.1-G-03: accepting with no bearer is refused and stores nothing', async () => {
    const teen = await pendingTeen()
    const guardianEmail = address()
    const token = await invite(teen, guardianEmail)
    expect((await post('/api/v1/guardian/accept', { token })).status).toBe(401)
    expect(await rowsFor(guardianEmail)).toEqual([])
    expect(await consentsFor(teen.userId)).toEqual([])
    expect((await invitationFor(teen.userId)).accepted_at).toBeNull()
  })

  it('8.1-G-04: a verified identity of another address is refused and stores nothing', async () => {
    const teen = await pendingTeen()
    const guardianEmail = address()
    const token = await invite(teen, guardianEmail)
    // The link went back to the teen; the teen's own verified session cannot use it.
    for (const bearer of [verified(address()).bearer, teen.bearer]) {
      expect((await post('/api/v1/guardian/accept', { token }, bearer)).status).toBe(403)
    }
    expect(await rowsFor(guardianEmail)).toEqual([])
    expect(await consentsFor(teen.userId)).toEqual([])
    expect((await invitationFor(teen.userId)).accepted_at).toBeNull()
    expect(admin.replacePassword).not.toHaveBeenCalled()
  })

  it('8.1-G-05 and 8.1-P-01: the invited address creates its row bound to its identity, retires a pre-registered password, and grants', async () => {
    const teen = await pendingTeen()
    const guardianEmail = address()
    const token = await invite(teen, guardianEmail)
    const guardian = verified(guardianEmail.toUpperCase())
    const response = await post('/api/v1/guardian/accept', { token }, guardian.bearer)
    expect(response.status).toBe(200)
    const [row, ...extra] = await rowsFor(guardianEmail)
    expect(extra).toEqual([])
    expect(row!.auth_user_id).toBe(guardian.user.id)
    expect(
      (await consentsFor(teen.userId)).map((consent) => consent.guardian_id)
    ).toEqual([row!.id])
    expect(admin.replacePassword.mock.calls).toEqual([[guardian.bearer]])
    expect(admin.signOutOtherSessions.mock.calls).toEqual([[guardian.bearer]])
  })

  it('8.1-G-06: an unbound row for the address is claimed by its verified owner', async () => {
    const teen = await pendingTeen()
    const guardianEmail = address()
    const legacy = await prisma.user.create({ data: { email: guardianEmail } })
    const token = await invite(teen, guardianEmail)
    const guardian = verified(guardianEmail)
    expect(
      (await post('/api/v1/guardian/accept', { token }, guardian.bearer)).status
    ).toBe(200)
    expect(
      (await prisma.user.findUniqueOrThrow({ where: { id: legacy.id } })).auth_user_id
    ).toBe(guardian.user.id)
    expect(
      (await consentsFor(teen.userId)).map((consent) => consent.guardian_id)
    ).toEqual([legacy.id])
    expect(await rowsFor(guardianEmail)).toHaveLength(1)
  })

  it('8.1-G-10: an underscore in the invited address never binds another account', async () => {
    const tag = randomUUID().slice(0, 8)
    const teen = await pendingTeen()
    const lookalike = await prisma.user.create({
      data: { email: `annxlee-${tag}@synthetic.test` },
    })
    const guardianEmail = `ann_lee-${tag}@synthetic.test`
    const token = await invite(teen, guardianEmail)
    const guardian = verified(guardianEmail)
    expect(
      (await post('/api/v1/guardian/accept', { token }, guardian.bearer)).status
    ).toBe(200)
    expect(await prisma.user.findUniqueOrThrow({ where: { id: lookalike.id } })).toEqual(
      lookalike
    )
    const row = await prisma.user.findUniqueOrThrow({ where: { email: guardianEmail } })
    expect(row.auth_user_id).toBe(guardian.user.id)
    expect(
      (await consentsFor(teen.userId)).map((consent) => consent.guardian_id)
    ).toEqual([row.id])
  })

  it('8.1-G-07: a row bound to another identity refuses a second identity for the address', async () => {
    const teen = await pendingTeen()
    const guardianEmail = address()
    const owner = await prisma.user.create({
      data: { email: guardianEmail, auth_user_id: randomUUID() },
    })
    const token = await invite(teen, guardianEmail)
    const intruder = verified(guardianEmail)
    expect(
      (await post('/api/v1/guardian/accept', { token }, intruder.bearer)).status
    ).toBe(401)
    expect(await prisma.user.findUniqueOrThrow({ where: { id: owner.id } })).toEqual(
      owner
    )
    expect(await consentsFor(teen.userId)).toEqual([])
    expect((await invitationFor(teen.userId)).accepted_at).toBeNull()
    expect(admin.replacePassword).not.toHaveBeenCalled()
  })

  it('8.1-G-08: an identity bound to another row cannot bind the invited address', async () => {
    const teen = await pendingTeen()
    const guardianEmail = address()
    const token = await invite(teen, guardianEmail)
    const guardian = verified(guardianEmail)
    await prisma.user.create({
      data: { email: address(), auth_user_id: guardian.user.id },
    })
    expect(
      (await post('/api/v1/guardian/accept', { token }, guardian.bearer)).status
    ).toBe(401)
    expect(await rowsFor(guardianEmail)).toEqual([])
    expect(await consentsFor(teen.userId)).toEqual([])
  })

  it('8.1-G-09: a password-only session for the invited address cannot accept', async () => {
    const teen = await pendingTeen()
    const guardianEmail = address()
    const token = await invite(teen, guardianEmail)
    const segment = (value: object) =>
      Buffer.from(JSON.stringify(value)).toString('base64url')
    const bearer = `${segment({ alg: 'HS256' })}.${segment({ amr: [{ method: 'password' }] })}.sig`
    authUsers.set(bearer, {
      id: randomUUID(),
      email: guardianEmail,
      email_confirmed_at: new Date().toISOString(),
      app_metadata: { provider: 'email', providers: ['email'] },
    })
    expect((await post('/api/v1/guardian/accept', { token }, bearer)).status).toBe(401)
    expect(await rowsFor(guardianEmail)).toEqual([])
    expect(await consentsFor(teen.userId)).toEqual([])
    expect((await invitationFor(teen.userId)).accepted_at).toBeNull()
  })

  it.each([
    ['replacing the password', 'replacePassword'],
    ['ending other sessions', 'signOutOtherSessions'],
  ] as const)(
    '8.1-P-02: an Admin API failure while %s fails closed with 503 and binds nothing',
    async (_label, call) => {
      admin[call].mockRejectedValue(
        new ServiceUnavailableException('Account cleanup is unavailable.')
      )
      const teen = await pendingTeen()
      const guardianEmail = address()
      const token = await invite(teen, guardianEmail)
      const guardian = verified(guardianEmail)
      const response = await post('/api/v1/guardian/accept', { token }, guardian.bearer)
      expect(response.status).toBe(503)
      expect(await rowsFor(guardianEmail)).toEqual([])
      expect(await consentsFor(teen.userId)).toEqual([])
      expect((await invitationFor(teen.userId)).accepted_at).toBeNull()
    }
  )

  it('8.1-P-03: an operator-provisioned identity keeps its password', async () => {
    const teen = await pendingTeen()
    const guardianEmail = address()
    const token = await invite(teen, guardianEmail)
    const guardian = verified(guardianEmail, { provisioned_by: PROVISIONED_BY_OPERATORS })
    expect(
      (await post('/api/v1/guardian/accept', { token }, guardian.bearer)).status
    ).toBe(200)
    expect(admin.replacePassword).not.toHaveBeenCalled()
    expect(admin.signOutOtherSessions).not.toHaveBeenCalled()
    expect(await consentsFor(teen.userId)).toHaveLength(1)
  })

  it('8.1-P-04: an identity that is already bound signs in again with no Admin call', async () => {
    const teen = await pendingTeen()
    admin.replacePassword.mockClear()
    await expect(identity.resolveIdentity(teen.bearer)).resolves.toMatchObject({
      userId: teen.userId,
    })
    expect(admin.replacePassword).not.toHaveBeenCalled()
    expect(admin.signOutOtherSessions).not.toHaveBeenCalled()
  })

  it('8.1-P-01: a sign-in that claims an unbound row retires a pre-registered password first', async () => {
    const email = address()
    const legacy = await prisma.user.create({
      data: {
        email,
        profile: {
          create: {
            birthdate: birthdateForAge(30),
            preferences: {
              compliance: { accountStatus: 'active', guardianConsentRequired: false },
            },
          },
        },
      },
    })
    const owner = verified(email)
    await expect(identity.resolveIdentity(owner.bearer)).resolves.toMatchObject({
      userId: legacy.id,
    })
    expect(admin.replacePassword.mock.calls).toEqual([[owner.bearer]])
    expect(admin.signOutOtherSessions.mock.calls).toEqual([[owner.bearer]])

    // Fail closed: an Admin outage leaves a second unbound row unbound.
    const other = await prisma.user.create({ data: { email: address() } })
    const second = verified(other.email)
    admin.replacePassword.mockRejectedValue(
      new ServiceUnavailableException('Account cleanup is unavailable.')
    )
    await expect(identity.resolveIdentity(second.bearer)).rejects.toMatchObject({
      status: 503,
    })
    expect(
      (await prisma.user.findUniqueOrThrow({ where: { id: other.id } })).auth_user_id
    ).toBeNull()
  })
})
