import { CommunityUnavailableException } from '../community/community-availability.js'
import { UnauthorizedException } from '@nestjs/common'
import { Prisma, type PrismaClient } from '@prisma/client'
import type { Request } from 'express'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { birthdateForAge } from '../../testing/birthdate.js'
import {
  AccessTokenIdentityService,
  emailCodeEnteredAt,
} from './access-token-identity.service.js'

const requestWithHeaders = (headers: Record<string, string>) =>
  ({ headers }) as unknown as Request

/**
 * Must match `MOBILE_E2E_TOKEN_MARKER` in the service and the same literal in
 * `scripts/run-maestro.mjs`. Written out here rather than imported so that a
 * rename in the service surfaces as a failing test instead of silently
 * following along.
 */
const MARKER = 'couturecast-mobile-e2e'

function mockSupabaseUser(body: unknown, status = 200) {
  const fetchMock = vi.fn().mockImplementation(() =>
    Promise.resolve(
      new Response(status === 204 ? null : JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
      })
    )
  )
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

/** Story 8.1: the Auth identity the email-mapped rows below are bound to by default. */
const AUTH_ID = 'auth-identity-1'

function createService(user: { id: string; auth_user_id?: string | null } | null = null) {
  const findFirst = vi
    .fn()
    .mockResolvedValue(user ? [{ auth_user_id: AUTH_ID, ...user }] : [])
  const profileLookup = vi.fn().mockResolvedValue(null)
  const claim = vi.fn().mockResolvedValue({ count: 1 })
  const boundLookup = vi.fn().mockResolvedValue(null)
  const openDeletion = vi.fn().mockResolvedValue(null)
  const prisma = {
    accountDeletionRequest: { findUnique: openDeletion },
    user: { findMany: findFirst, updateMany: claim, findUnique: boundLookup },
    userProfile: { findUnique: profileLookup },
  }
  const authAdmin = {
    replacePassword: vi.fn().mockResolvedValue(undefined),
    signOutOtherSessions: vi.fn().mockResolvedValue(undefined),
  }

  return {
    openDeletion,
    findFirst,
    profileLookup,
    claim,
    boundLookup,
    authAdmin,
    service: new AccessTokenIdentityService(prisma as unknown as PrismaClient, authAdmin),
  }
}

describe('AccessTokenIdentityService', () => {
  beforeEach(() => {
    vi.stubEnv('SUPABASE_URL', 'https://project.supabase.co')
    vi.stubEnv('SUPABASE_ANON_KEY', 'anon-key')
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  /**
   * Regression: the k6 role segment used a generic character class that also
   * matched hyphens, so a greedy match swallowed the leading segments of any
   * hyphenated user id. Every seeded fixture owner (`teen-1`, and the capsule
   * performance owner) authenticated as an unknown role and got a 401.
   */
  describe('k6 load-test bypass', () => {
    beforeEach(() => {
      vi.stubEnv('TEST_ENV', 'local')
    })

    it.each([
      ['k6-admin-teen-1', 'admin', 'teen-1'],
      ['k6-teen-teen-1', 'teen', 'teen-1'],
      ['k6-admin-perf-capsule-owner', 'admin', 'perf-capsule-owner'],
      ['k6-guardian-guardian-2', 'guardian', 'guardian-2'],
      ['k6-admin-cmsk6t86h0000jp6mwows8lo7', 'admin', 'cmsk6t86h0000jp6mwows8lo7'],
      ['k6-moderator-mod_1', 'moderator', 'mod_1'],
    ])('resolves %s to a hyphen-safe identity', async (token, role, userId) => {
      const { service } = createService()

      await expect(service.resolveIdentity(token)).resolves.toEqual({
        userId,
        role,
      })
    })

    it('still rejects a token whose role is outside the allowlist', async () => {
      const { service } = createService()
      mockSupabaseUser(null, 401)

      await expect(service.resolveIdentity('k6-superuser-teen-1')).rejects.toBeInstanceOf(
        UnauthorizedException
      )
    })
  })

  it('prefers trusted app metadata and ignores client-controlled user metadata', async () => {
    const fetchMock = mockSupabaseUser({
      app_metadata: {
        app_role: 'ADMIN',
        app_user_id: 'app-user-1',
      },
      email: 'attacker@example.com',
      user_metadata: {
        app_role: 'teen',
        app_user_id: 'spoofed-user',
      },
    })
    const { findFirst, service } = createService()

    await expect(service.resolveIdentity('verified-access-token')).resolves.toEqual({
      userId: 'app-user-1',
      role: 'admin',
    })
    expect(fetchMock).toHaveBeenCalledWith(
      'https://project.supabase.co/auth/v1/user',
      expect.objectContaining({
        headers: {
          apikey: 'anon-key',
          authorization: 'Bearer verified-access-token',
        },
      })
    )
    expect(findFirst).not.toHaveBeenCalled()
  })

  it('maps a confirmed verified email when trusted app user metadata is absent', async () => {
    mockSupabaseUser({
      id: AUTH_ID,
      app_metadata: { app_role: 'guardian' },
      email: 'USER@Example.com',
      email_confirmed_at: '2026-07-13T12:00:00.000Z',
    })
    const { findFirst, service } = createService({ id: 'app-user-1' })

    await expect(service.resolveIdentity('verified-access-token')).resolves.toEqual({
      userId: 'app-user-1',
      role: 'guardian',
    })
    await expect(service.resolveUserId('verified-access-token')).resolves.toBe(
      'app-user-1'
    )
    expect(findFirst).toHaveBeenLastCalledWith({
      where: {
        email: {
          equals: 'user@example.com',
          mode: 'insensitive',
        },
      },
      select: { id: true, auth_user_id: true },
      take: 2,
    })
  })

  describe('Story 8.1 ownership invariant', () => {
    const verified = {
      id: AUTH_ID,
      app_metadata: { app_role: 'guardian' },
      email: 'member@example.com',
      email_confirmed_at: '2026-07-13T12:00:00.000Z',
    }

    it('claims an unbound row for its verified owner on first sign-in', async () => {
      mockSupabaseUser(verified)
      const { service, claim } = createService({ id: 'legacy-row', auth_user_id: null })

      await expect(service.resolveIdentity('token')).resolves.toEqual({
        userId: 'legacy-row',
        role: 'guardian',
      })
      expect(claim).toHaveBeenCalledWith({
        where: { id: 'legacy-row', auth_user_id: null },
        data: { auth_user_id: AUTH_ID },
      })
    })

    it('AC8 retires a pre-registered password before claiming the row', async () => {
      mockSupabaseUser(verified)
      const { service, claim, authAdmin } = createService({
        id: 'legacy-row',
        auth_user_id: null,
      })

      await expect(service.resolveIdentity('token')).resolves.toMatchObject({
        userId: 'legacy-row',
      })
      expect(authAdmin.replacePassword).toHaveBeenCalledWith('token')
      expect(authAdmin.signOutOtherSessions).toHaveBeenCalledWith('token')
      expect(authAdmin.replacePassword.mock.invocationCallOrder[0]).toBeLessThan(
        claim.mock.invocationCallOrder[0]!
      )
    })

    it('AC8 leaves the row unclaimed when the password cannot be retired', async () => {
      mockSupabaseUser(verified)
      const { service, claim, authAdmin } = createService({
        id: 'legacy-row',
        auth_user_id: null,
      })
      authAdmin.replacePassword.mockRejectedValue(new Error('admin down'))

      await expect(service.resolveIdentity('token')).rejects.toBeInstanceOf(
        CommunityUnavailableException
      )
      expect(claim).not.toHaveBeenCalled()
    })

    it('refuses a row bound to a different identity and writes nothing', async () => {
      mockSupabaseUser(verified)
      const { service, claim } = createService({
        id: 'owned-row',
        auth_user_id: 'auth-identity-other',
      })

      await expect(service.resolveIdentity('token')).rejects.toBeInstanceOf(
        UnauthorizedException
      )
      expect(claim).not.toHaveBeenCalled()
    })

    it('refuses when a concurrent claim bound the row to another identity first', async () => {
      mockSupabaseUser(verified)
      const { service, claim, boundLookup } = createService({
        id: 'legacy-row',
        auth_user_id: null,
      })
      claim.mockResolvedValue({ count: 0 })
      boundLookup.mockResolvedValue({ auth_user_id: 'auth-identity-other' })

      await expect(service.resolveIdentity('token')).rejects.toBeInstanceOf(
        UnauthorizedException
      )
    })

    it('accepts a concurrent claim by the same identity', async () => {
      mockSupabaseUser(verified)
      const { service, claim, boundLookup } = createService({
        id: 'legacy-row',
        auth_user_id: null,
      })
      claim.mockResolvedValue({ count: 0 })
      boundLookup.mockResolvedValue({ auth_user_id: AUTH_ID })

      await expect(service.resolveIdentity('token')).resolves.toMatchObject({
        userId: 'legacy-row',
      })
    })

    it('refuses an identity that already owns a different row (unique binding)', async () => {
      mockSupabaseUser(verified)
      const { service, claim } = createService({ id: 'legacy-row', auth_user_id: null })
      claim.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
          code: 'P2002',
          clientVersion: 'test',
        })
      )

      await expect(service.resolveIdentity('token')).rejects.toBeInstanceOf(
        UnauthorizedException
      )
    })

    it('refuses a verified email identity that carries no Auth id', async () => {
      mockSupabaseUser({ ...verified, id: undefined })
      const { service, findFirst } = createService({ id: 'legacy-row' })

      await expect(service.resolveIdentity('token')).rejects.toBeInstanceOf(
        UnauthorizedException
      )
      expect(findFirst).not.toHaveBeenCalled()
    })
  })

  // Story 8.1 AC8 (Codex review): a session whose only proof is a password never acts for a
  // member, so a password someone set before the owner confirmed the address opens nothing.
  describe('password-only sessions', () => {
    const tokenWith = (amr: unknown) =>
      `header.${Buffer.from(JSON.stringify({ sub: AUTH_ID, amr })).toString('base64url')}.sig`
    const verified = {
      id: AUTH_ID,
      email: 'member@example.com',
      email_confirmed_at: '2026-07-13T12:00:00.000Z',
    }

    it('refuses a password-only session on the member path and the signup path', async () => {
      mockSupabaseUser(verified)
      const { service, findFirst } = createService({ id: 'member-row' })
      const token = tokenWith([{ method: 'password', timestamp: 1 }])

      await expect(service.resolveIdentity(token)).rejects.toBeInstanceOf(
        UnauthorizedException
      )
      await expect(service.readVerifiedSupabaseIdentity(token)).rejects.toBeInstanceOf(
        UnauthorizedException
      )
      expect(findFirst).not.toHaveBeenCalled()
    })

    it.each([
      ['an email code', [{ method: 'otp', timestamp: 1 }]],
      ['Google', [{ method: 'oauth', timestamp: 1 }]],
      ['a code after a password', [{ method: 'password' }, { method: 'otp' }]],
    ])('accepts a session proved by %s', async (_label, amr) => {
      mockSupabaseUser({ ...verified, app_metadata: { app_role: 'guardian' } })
      const { service } = createService({ id: 'member-row' })

      await expect(service.resolveIdentity(tokenWith(amr))).resolves.toMatchObject({
        userId: 'member-row',
      })
    })

    it('refuses a role-only identity, as the RLS identity function does', async () => {
      mockSupabaseUser({ ...verified, app_metadata: { app_role: 'moderator' } })
      const { service } = createService({ id: 'member-row' })

      await expect(
        service.resolveIdentity(tokenWith([{ method: 'password' }]))
      ).rejects.toBeInstanceOf(UnauthorizedException)
    })

    it.each([
      [
        'operator-provisioned',
        { provisioned_by: 'couturecast-ops', app_role: 'guardian' },
      ],
      ['staff with an app user id', { app_role: 'admin', app_user_id: 'staff-1' }],
    ])('exempts a %s identity', async (_label, appMetadata) => {
      mockSupabaseUser({ ...verified, app_metadata: appMetadata })
      const { service } = createService({ id: 'member-row' })

      await expect(
        service.resolveIdentity(tokenWith([{ method: 'password' }]))
      ).resolves.toBeDefined()
    })
  })

  it('R13 rejects ambiguous case-variant email mappings', async () => {
    mockSupabaseUser({
      email: 'MEMBER@example.com',
      email_confirmed_at: '2026-01-01T00:00:00Z',
    })
    const { service, findFirst } = createService()
    findFirst.mockResolvedValue([{ id: 'account-a' }, { id: 'account-b' }])
    await expect(service.resolveIdentity('verified-token')).rejects.toBeInstanceOf(
      UnauthorizedException
    )
  })

  it('R13 preserves a trusted app binding independently of missing role metadata', async () => {
    mockSupabaseUser({
      app_metadata: { app_user_id: 'bound-account' },
      email: 'other@example.com',
      email_confirmed_at: '2026-01-01T00:00:00Z',
    })
    const { service, profileLookup, findFirst } = createService({ id: 'email-account' })
    profileLookup.mockResolvedValue({ birthdate: new Date('1990-01-01') })
    await expect(service.resolveIdentity('verified-token')).resolves.toEqual({
      userId: 'bound-account',
      role: 'guardian',
    })
    expect(findFirst).not.toHaveBeenCalled()
    expect(profileLookup).toHaveBeenCalledWith({ where: { user_id: 'bound-account' } })
  })

  it('rejects email fallback without server confirmation evidence', async () => {
    mockSupabaseUser({
      app_metadata: { app_role: 'guardian' },
      email: 'user@example.com',
      user_metadata: { email_verified: true },
    })
    const { findFirst, service } = createService({ id: 'app-user-1' })

    await expect(service.resolveIdentity('unconfirmed-email')).rejects.toThrow(
      UnauthorizedException
    )
    expect(findFirst).not.toHaveBeenCalled()
  })

  it('rejects roles outside the API authorization allowlist', async () => {
    mockSupabaseUser({
      app_metadata: {
        app_role: 'service_role',
        app_user_id: 'app-user-1',
      },
    })
    const { service } = createService()

    await expect(service.resolveIdentity('unsafe-role')).rejects.toThrow(
      UnauthorizedException
    )
  })

  it('rejects a token Supabase Auth does not accept', async () => {
    mockSupabaseUser({}, 401)
    const { findFirst, service } = createService()

    await expect(service.resolveIdentity('invalid-token')).rejects.toThrow(
      UnauthorizedException
    )
    expect(findFirst).not.toHaveBeenCalled()
  })

  it('rejects confirmed identities that have no matching app user', async () => {
    mockSupabaseUser({
      app_metadata: { app_role: 'guardian' },
      confirmed_at: '2026-07-13T12:00:00.000Z',
      email: 'missing@example.com',
    })
    const { service } = createService()

    await expect(service.resolveIdentity('valid-but-unmapped')).rejects.toThrow(
      UnauthorizedException
    )
  })

  describe('local test bypasses', () => {
    beforeEach(() => {
      vi.stubEnv('TEST_ENV', 'local')
    })

    it.each([
      ['test-token:teen:teen-9', 'teen', 'teen-9'],
      ['test-token:guardian:guardian-2', 'guardian', 'guardian-2'],
      ['test-token:moderator:mod-user-1', 'moderator', 'mod-user-1'],
      ['test-token:admin:cms-1', 'admin', 'cms-1'],
    ])('resolves the integration bypass token %s', async (token, role, userId) => {
      const { service } = createService()

      await expect(service.resolveIdentity(token)).resolves.toEqual({ userId, role })
    })

    // The mobile Maestro harness's token has to be JWT-shaped, because the app
    // under test decodes `sub` out of it to learn its own user id. These cases
    // pin both halves of that contract: the shape the harness mints is accepted,
    // and nothing that merely looks JWT-ish is.
    describe('mobile Maestro bypass', () => {
      const mintMobileToken = (claims: Record<string, unknown>, signature = MARKER) =>
        [
          Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url'),
          Buffer.from(JSON.stringify(claims)).toString('base64url'),
          signature,
        ].join('.')

      it('resolves the JWT-shaped mobile token from its sub and role claims', async () => {
        const { service } = createService()

        await expect(
          service.resolveIdentity(
            mintMobileToken({ sub: 'mobile-user-1', role: 'guardian', e2e: MARKER })
          )
        ).resolves.toEqual({ userId: 'mobile-user-1', role: 'guardian' })
      })

      it('exposes a payload the mobile client can decode back to the same sub', () => {
        // Mirrors `resolveOwnerUserId` in apps/mobile/src/lib/wardrobe.ts: the
        // regression this guards is a token the API accepts but the app cannot
        // read, which is what left six flows on an auth error screen.
        const token = mintMobileToken({
          sub: 'mobile-user-1',
          role: 'guardian',
          e2e: MARKER,
        })
        const payloadSegment = token.split('.')[1] ?? ''
        const normalized = payloadSegment.replace(/-/g, '+').replace(/_/g, '/')
        const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=')
        const claims = JSON.parse(Buffer.from(padded, 'base64').toString('utf8')) as {
          sub?: unknown
        }

        expect(claims.sub).toBe('mobile-user-1')
      })

      it.each([
        {
          name: 'the marker claim is absent',
          token: mintMobileToken({ sub: 'mobile-user-1', role: 'guardian' }),
        },
        {
          name: 'the marker signature segment is absent',
          token: mintMobileToken(
            { sub: 'mobile-user-1', role: 'guardian', e2e: MARKER },
            'not-the-marker'
          ),
        },
        {
          name: 'the role is outside the allowlist',
          token: mintMobileToken({ sub: 'mobile-user-1', role: 'root', e2e: MARKER }),
        },
        {
          name: 'the sub claim is blank',
          token: mintMobileToken({ sub: '   ', role: 'guardian', e2e: MARKER }),
        },
        {
          name: 'the payload is not JSON',
          token: ['header', Buffer.from('not json').toString('base64url'), MARKER].join(
            '.'
          ),
        },
      ])('falls through to Supabase when $name', async ({ token }) => {
        const { service } = createService()
        const fetchMock = mockSupabaseUser({}, 401)

        await expect(service.resolveIdentity(token)).rejects.toBeInstanceOf(
          UnauthorizedException
        )
        expect(fetchMock).toHaveBeenCalledOnce()
      })
    })

    it('resolves a Playwright bypass token using the x-user-id header', async () => {
      const { service } = createService()

      await expect(
        service.resolveIdentity(
          'test-token-teen',
          requestWithHeaders({ 'x-user-id': '  pw-teen-1  ' })
        )
      ).resolves.toEqual({ userId: 'pw-teen-1', role: 'teen' })
    })

    it('resolves the bare fallback token from the role and id headers', async () => {
      const { service } = createService()

      await expect(
        service.resolveIdentity(
          'test-token',
          requestWithHeaders({ 'x-user-role': 'MODERATOR', 'x-user-id': 'ops-1' })
        )
      ).resolves.toEqual({ userId: 'ops-1', role: 'moderator' })
    })

    it.each([
      {
        name: 'a Playwright token with no request attached',
        token: 'test-token-teen',
        request: undefined,
      },
      {
        name: 'a Playwright token whose role is outside the allowlist',
        token: 'test-token-superuser',
        request: requestWithHeaders({ 'x-user-id': 'pw-teen-1' }),
      },
      {
        name: 'a Playwright token with no x-user-id header',
        token: 'test-token-teen',
        request: requestWithHeaders({ 'x-forwarded-for': '203.0.113.1' }),
      },
      {
        name: 'the bare fallback token with no request attached',
        token: 'test-token',
        request: undefined,
      },
      {
        name: 'the bare fallback token with an unknown role header',
        token: 'test-token',
        request: requestWithHeaders({ 'x-user-role': 'root', 'x-user-id': 'ops-1' }),
      },
      {
        name: 'the bare fallback token with no id header',
        token: 'test-token',
        request: requestWithHeaders({ 'x-user-role': 'admin' }),
      },
    ])('refuses to grant a bypass identity for $name', async ({ token, request }) => {
      // An incomplete bypass must fall through to Supabase, never invent an identity.
      const { service } = createService()
      const fetchMock = mockSupabaseUser({}, 401)

      await expect(service.resolveIdentity(token, request)).rejects.toBeInstanceOf(
        UnauthorizedException
      )
      expect(fetchMock).toHaveBeenCalledOnce()
    })
  })

  it.each(['preview'])('enables the bypass when VERCEL_ENV is %s', async (vercelEnv) => {
    vi.stubEnv('TEST_ENV', undefined)
    vi.stubEnv('VERCEL_ENV', vercelEnv)
    const { service } = createService()

    await expect(service.resolveIdentity('k6-teen-teen-3')).resolves.toEqual({
      userId: 'teen-3',
      role: 'teen',
    })
  })

  it('never honours a bypass token outside a test environment', async () => {
    // The bypass is the single most dangerous path in auth; it must be env-gated.
    vi.stubEnv('TEST_ENV', undefined)
    vi.stubEnv('VERCEL_ENV', undefined)
    const fetchMock = mockSupabaseUser({}, 401)
    const { service } = createService()

    await expect(
      service.resolveIdentity(
        'test-token',
        requestWithHeaders({ 'x-user-role': 'admin', 'x-user-id': 'ops-1' })
      )
    ).rejects.toBeInstanceOf(UnauthorizedException)
    expect(fetchMock).toHaveBeenCalledOnce()
  })

  it('never honours the JWT-shaped mobile token outside a test environment', async () => {
    // Asserted separately from the case above because this token is the one
    // that *looks* like a real credential. A reader skimming the bypass list
    // could plausibly believe it takes the Supabase verification path on its
    // own merits; it does not, and must not.
    vi.stubEnv('TEST_ENV', undefined)
    vi.stubEnv('VERCEL_ENV', undefined)
    const fetchMock = mockSupabaseUser({}, 401)
    const { service } = createService()
    const token = [
      Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url'),
      Buffer.from(
        JSON.stringify({ sub: 'mobile-user-1', role: 'admin', e2e: MARKER })
      ).toString('base64url'),
      MARKER,
    ].join('.')

    await expect(service.resolveIdentity(token)).rejects.toBeInstanceOf(
      UnauthorizedException
    )
    expect(fetchMock).toHaveBeenCalledOnce()
  })

  describe('missing configuration and transport failures', () => {
    it.each([
      { name: 'the token is blank', token: '   ', env: {} },
      { name: 'SUPABASE_URL is unset', token: 'token', env: { SUPABASE_URL: undefined } },
      {
        name: 'SUPABASE_ANON_KEY is unset',
        token: 'token',
        env: { SUPABASE_ANON_KEY: undefined },
      },
    ])('fails closed without calling Supabase when $name', async ({ token, env }) => {
      for (const [key, value] of Object.entries(env)) {
        vi.stubEnv(key, value)
      }
      const fetchMock = mockSupabaseUser({}, 200)
      const { service } = createService()

      await expect(service.resolveIdentity(token)).rejects.toBeInstanceOf(
        token.trim() ? CommunityUnavailableException : UnauthorizedException
      )
      expect(fetchMock).not.toHaveBeenCalled()
    })

    it('rejects when the Supabase request itself fails', async () => {
      vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network unreachable')))
      const { findFirst, service } = createService({ id: 'app-user-1' })

      await expect(service.resolveIdentity('valid-token')).rejects.toBeInstanceOf(
        CommunityUnavailableException
      )
      expect(findFirst).not.toHaveBeenCalled()
    })

    it('rejects when Supabase returns a body that is not JSON', async () => {
      vi.stubGlobal(
        'fetch',
        vi
          .fn()
          .mockResolvedValue(new Response('<html>gateway error</html>', { status: 200 }))
      )
      const { service } = createService({ id: 'app-user-1' })

      await expect(service.resolveIdentity('valid-token')).rejects.toBeInstanceOf(
        CommunityUnavailableException
      )
    })

    it('rejects when Supabase returns a payload that is not an identity object', async () => {
      mockSupabaseUser(['not', 'an', 'identity'])
      const { service } = createService({ id: 'app-user-1' })

      await expect(service.resolveIdentity('valid-token')).rejects.toBeInstanceOf(
        CommunityUnavailableException
      )
    })

    it('normalises a Supabase URL that carries a trailing slash', async () => {
      vi.stubEnv('SUPABASE_URL', 'https://project.supabase.co/')
      const fetchMock = mockSupabaseUser({
        app_metadata: { app_role: 'admin', app_user_id: 'app-user-1' },
      })
      const { service } = createService()

      await service.resolveIdentity('valid-token')

      expect(fetchMock.mock.calls[0]?.[0]).toBe(
        'https://project.supabase.co/auth/v1/user'
      )
    })
  })

  it.each([
    [birthdateForAge(36).toISOString(), 'guardian'],
    [birthdateForAge(15).toISOString(), 'teen'],
  ])(
    'maps verified OTP email to the canonical app identity with profile birthdate %s',
    async (birthdate, role) => {
      mockSupabaseUser({
        id: AUTH_ID,
        email: 'existing@synthetic.test',
        email_confirmed_at: '2026-01-01T00:00:00Z',
        user_metadata: { app_role: 'admin', app_user_id: 'spoofed-identity' },
      })
      const { service, profileLookup } = createService({
        id: 'canonical-application-user',
      })
      profileLookup.mockResolvedValue({ birthdate: new Date(birthdate) })
      await expect(service.resolveIdentity('verified-otp-access-token')).resolves.toEqual(
        { userId: 'canonical-application-user', role }
      )
      expect(profileLookup).toHaveBeenCalledWith({
        where: { user_id: 'canonical-application-user' },
      })
    }
  )

  describe('role resolution from Supabase app metadata', () => {
    it('rejects a verified email identity whose application profile has no eligible age', async () => {
      mockSupabaseUser({
        id: AUTH_ID,
        email: 'user@example.com',
        confirmed_at: '2026-07-13T12:00:00Z',
      })
      const { findFirst, service } = createService({ id: 'app-user-1' })

      await expect(service.resolveIdentity('no-metadata')).rejects.toBeInstanceOf(
        UnauthorizedException
      )
      expect(findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ select: { id: true, auth_user_id: true } })
      )
    })

    it('falls back to the legacy role claim when app_role is blank', async () => {
      // Older tokens carry `role`; a whitespace-only `app_role` must not mask it.
      mockSupabaseUser({
        app_metadata: { app_role: '   ', role: 'Teen', app_user_id: 'app-user-2' },
      })
      const { service } = createService()

      await expect(service.resolveIdentity('legacy-role-claim')).resolves.toEqual({
        userId: 'app-user-2',
        role: 'teen',
      })
    })

    it('rejects a role claim that is not a string', async () => {
      mockSupabaseUser({ app_metadata: { app_role: 42, app_user_id: 'app-user-3' } })
      const { service } = createService()

      await expect(service.resolveIdentity('numeric-role')).rejects.toBeInstanceOf(
        UnauthorizedException
      )
    })

    it('ignores a blank trusted app_user_id and falls back to the confirmed email', async () => {
      mockSupabaseUser({
        id: AUTH_ID,
        app_metadata: { app_role: 'guardian', app_user_id: '   ' },
        email: 'guardian@example.com',
        email_verified: true,
      })
      const { findFirst, service } = createService({ id: 'db-user-1' })

      await expect(service.resolveIdentity('blank-app-user-id')).resolves.toEqual({
        userId: 'db-user-1',
        role: 'guardian',
      })
      expect(findFirst).toHaveBeenCalledOnce()
    })

    it('rejects an email fallback whose confirmation timestamp is unparseable', async () => {
      mockSupabaseUser({
        app_metadata: { app_role: 'guardian' },
        email: 'guardian@example.com',
        email_confirmed_at: 'sometime last tuesday',
        confirmed_at: '',
      })
      const { findFirst, service } = createService({ id: 'db-user-1' })

      await expect(service.resolveIdentity('bad-timestamp')).rejects.toBeInstanceOf(
        UnauthorizedException
      )
      expect(findFirst).not.toHaveBeenCalled()
    })

    it('rejects a confirmed identity whose email is not a valid address', async () => {
      mockSupabaseUser({
        app_metadata: { app_role: 'guardian' },
        email: 'not-an-email',
        email_verified: true,
      })
      const { findFirst, service } = createService({ id: 'db-user-1' })

      await expect(service.resolveIdentity('bad-email')).rejects.toBeInstanceOf(
        UnauthorizedException
      )
      expect(findFirst).not.toHaveBeenCalled()
    })
  })

  /*
   * Story CC-8.5 (CodeRabbit review): a realtime handshake passes its connection gate as
   * `database`. The app user lookup and the profile read each wait for a slot; the Supabase call
   * never holds one.
   */
  describe('8.5 database reads behind a handshake gate', () => {
    function heldGate() {
      let open!: () => void
      const slot = new Promise<void>((resolve) => {
        open = resolve
      })
      const entered: number[] = []
      const gate = <T>(read: () => Promise<T>): Promise<T> => {
        entered.push(entered.length + 1)
        return slot.then(read)
      }
      return { gate, open, entered }
    }

    it('8.5-UNIT-ID-01 an email OTP identity calls Supabase at once, and reads the app user and profile only through the gate', async () => {
      // Story 8.1: the email-mapped row is bound to this Auth identity (createService).
      const fetchMock = mockSupabaseUser({
        id: AUTH_ID,
        email: 'existing@synthetic.test',
        email_confirmed_at: '2026-01-01T00:00:00Z',
      })
      const { service, findFirst, profileLookup } = createService({
        id: 'canonical-application-user',
      })
      profileLookup.mockResolvedValue({ birthdate: birthdateForAge(36) })
      const { gate, open, entered } = heldGate()

      const resolved = service.resolveIdentity(
        'verified-otp-access-token',
        undefined,
        gate
      )
      await vi.waitFor(() => expect(entered).toHaveLength(1))
      // Every slot is taken: Supabase answered, and no database read has started.
      expect(fetchMock).toHaveBeenCalledOnce()
      expect(findFirst).not.toHaveBeenCalled()
      expect(profileLookup).not.toHaveBeenCalled()

      open()
      await expect(resolved).resolves.toEqual({
        userId: 'canonical-application-user',
        role: 'guardian',
      })
      // Both reads went through the gate, one slot request each.
      expect(entered).toEqual([1, 2])
      expect(findFirst).toHaveBeenCalledOnce()
      expect(profileLookup).toHaveBeenCalledOnce()
    })

    it('8.5-UNIT-ID-02 trusted app metadata with a role reads only its open deletion, inside the gate', async () => {
      mockSupabaseUser({
        id: AUTH_ID,
        app_metadata: { app_role: 'guardian', app_user_id: 'app-user-1' },
      })
      const { service, findFirst, profileLookup, openDeletion } = createService()
      const { gate, open, entered } = heldGate()

      const resolved = service.resolveIdentity('valid-token', undefined, gate)
      await vi.waitFor(() => expect(entered).toEqual([1]))
      expect(openDeletion).not.toHaveBeenCalled()
      open()
      await expect(resolved).resolves.toEqual({ userId: 'app-user-1', role: 'guardian' })
      expect(openDeletion).toHaveBeenCalledExactlyOnceWith({
        where: { auth_user_id: AUTH_ID },
      })
      expect(findFirst).not.toHaveBeenCalled()
      expect(profileLookup).not.toHaveBeenCalled()
    })
  })
})

// Learning path Step 129: Delete my account.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-129-delete-my-account
describe('emailCodeEnteredAt (Story 8.17 AC3)', () => {
  const token = (amr: unknown) =>
    `h.${Buffer.from(JSON.stringify({ amr })).toString('base64url')}.s`
  const at = (seconds: number) => new Date(seconds * 1000)

  it.each([
    ['one code', [{ method: 'otp', timestamp: 100 }], at(100)],
    [
      'the newest of several codes',
      [
        { method: 'otp', timestamp: 100 },
        { method: 'otp', timestamp: 300 },
        { method: 'otp', timestamp: 200 },
      ],
      at(300),
    ],
    [
      // Auth adds nothing for a refresh and keeps the code's own time.
      'a code from before later refreshes',
      [
        { method: 'otp', timestamp: 100 },
        { method: 'token_refresh', timestamp: 900 },
      ],
      at(100),
    ],
    ['Google only', [{ method: 'oauth', timestamp: 100 }], null],
    ['a password only', [{ method: 'password', timestamp: 100 }], null],
    ['a code with no time', [{ method: 'otp' }], null],
    ['a code with a text time', [{ method: 'otp', timestamp: '100' }], null],
    ['the plain RFC 8176 form', ['otp'], null],
    ['no list', undefined, null],
  ])('[8.17-UNIT-01] reads %s', (_label, amr, expected) => {
    expect(emailCodeEnteredAt(token(amr))).toEqual(expected)
  })

  it('[8.17-UNIT-02] reads nothing from a token that is not a JWT', () => {
    expect(emailCodeEnteredAt('test-token')).toBeNull()
    expect(emailCodeEnteredAt('a.!!!.c')).toBeNull()
  })
})
