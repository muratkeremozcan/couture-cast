import {
  BadRequestException,
  ForbiddenException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common'
import type { PrismaClient } from '@prisma/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createGuardianProfileFixture,
  createTeenProfileFixture,
  resetCleanupRegistry,
} from '../../../test/factories.js'
import type { AnalyticsClient } from '../../analytics/analytics.service'
import type {
  AccessTokenIdentityService,
  VerifiedSupabaseIdentity,
} from './access-token-identity.service'
import { AuthService } from './auth.service'
import { PROVISIONED_BY_OPERATORS } from './pre-registered-password'
import type { SupabaseAuthAdmin } from './supabase-auth-admin'
import type { TelemetryService } from '../telemetry/telemetry.service'

const FIXED_TODAY = new Date('2026-04-16T12:00:00.000Z')
const TOKEN = 'verified-email-session'
const IDENTITY: VerifiedSupabaseIdentity = {
  authUserId: 'auth-a',
  email: 'Person@Example.com',
  appMetadata: {},
}

type AddressRow = {
  id: string
  auth_user_id: string | null
  profile: { id: string; birthdate: Date | null; preferences: unknown } | null
}

/**
 * Story 8.1: signup runs only for a verified bearer identity. The transaction double holds the
 * address rows and the row (if any) already bound to the identity.
 */
const createService = ({
  rows = [] as AddressRow[],
  boundElsewhere = null as { id: string } | null,
} = {}) => {
  const capture = vi.fn()
  const analyticsClient = { capture } as unknown as AnalyticsClient
  const tx = {
    $executeRaw: vi.fn(),
    user: {
      findMany: vi.fn().mockResolvedValue(rows),
      findUnique: vi.fn().mockResolvedValue(boundElsewhere),
      create: vi.fn().mockResolvedValue({ id: 'user-new' }),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    guardianConsent: { findFirst: vi.fn().mockResolvedValue(null) },
    userProfile: { upsert: vi.fn() },
    comfortPreferences: { upsert: vi.fn() },
  }
  const prisma = {
    ...tx,
    $transaction: vi.fn((work: (client: typeof tx) => Promise<unknown>) => work(tx)),
  } as unknown as PrismaClient
  const captureEvent = vi.fn()
  const telemetryService = { captureEvent } as unknown as TelemetryService
  const readVerifiedSupabaseIdentity = vi.fn().mockResolvedValue(IDENTITY)
  const identityService = {
    readVerifiedSupabaseIdentity,
  } as unknown as AccessTokenIdentityService
  const deleteUser = vi.fn()
  const replacePassword = vi.fn().mockResolvedValue(undefined)
  const signOutOtherSessions = vi.fn().mockResolvedValue(undefined)
  const authAdmin = {
    deleteUser,
    replacePassword,
    signOutOtherSessions,
  } as unknown as SupabaseAuthAdmin

  return {
    service: new AuthService(
      analyticsClient,
      prisma,
      telemetryService,
      identityService,
      authAdmin
    ),
    capture,
    captureEvent,
    deleteUser,
    readVerifiedSupabaseIdentity,
    replacePassword,
    signOutOtherSessions,
    tx,
  }
}

const finish = (service: AuthService, birthdate: string) =>
  service.signUpFederated(TOKEN, { birthdate }, { today: FIXED_TODAY })

describe('AuthService', () => {
  afterEach(() => {
    resetCleanupRegistry()
    vi.unstubAllEnvs()
  })

  it('refuses under thirteen, deletes the Auth identity and writes no row', async () => {
    const { service, tx, deleteUser } = createService()

    await expect(finish(service, '2016-04-16')).rejects.toThrow(ForbiddenException)

    expect(deleteUser).toHaveBeenCalledWith('auth-a')
    expect(tx.user.create).not.toHaveBeenCalled()
  })

  it('creates an active adult account bound to the verified identity', async () => {
    const { service, tx, captureEvent } = createService()

    await expect(finish(service, '2010-04-15')).resolves.toEqual({
      userId: 'user-new',
      age: 16,
      accountStatus: 'active',
      guardianConsentRequired: false,
    })

    expect(tx.$executeRaw).toHaveBeenCalledTimes(1)
    expect(tx.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { email: { equals: 'person@example.com', mode: 'insensitive' } },
      })
    )
    expect(tx.user.create).toHaveBeenCalledWith({
      data: {
        email: 'Person@Example.com',
        auth_user_id: 'auth-a',
        profile: {
          create: {
            birthdate: new Date('2010-04-15T12:00:00.000Z'),
            preferences: {
              compliance: { accountStatus: 'active', guardianConsentRequired: false },
            },
          },
        },
        comfort_profile: { create: {} },
      },
      select: { id: true },
    })
    expect(captureEvent).toHaveBeenCalledWith('user-new', 'profile_completed', {
      userId: 'user-new',
      age: 16,
      guardianConsentRequired: false,
    })
  })

  it('under policy required_13_15 creates a pending consent account for a fourteen year old', async () => {
    vi.stubEnv('GUARDIAN_CONSENT_POLICY', 'required_13_15')
    const { service, tx, captureEvent } = createService()

    await expect(finish(service, '2012-04-15')).resolves.toEqual({
      userId: 'user-new',
      age: 14,
      accountStatus: 'pending_guardian_consent',
      guardianConsentRequired: true,
    })
    const created = tx.user.create.mock.calls[0]?.[0] as {
      data: { auth_user_id: string; profile: unknown }
    }
    expect(created.data.auth_user_id).toBe('auth-a')
    expect(created.data.profile).toEqual({
      create: {
        birthdate: new Date('2012-04-15T12:00:00.000Z'),
        preferences: {
          compliance: {
            accountStatus: 'pending_guardian_consent',
            guardianConsentRequired: true,
          },
        },
      },
    })
    // The guardian lock reads these: the stored compliance above and this telemetry payload.
    expect(captureEvent).toHaveBeenCalledWith('user-new', 'profile_completed', {
      userId: 'user-new',
      age: 14,
      guardianConsentRequired: true,
    })
  })

  it('under policy off (the default) creates an active account for a fourteen year old', async () => {
    const { service, tx } = createService()

    await expect(finish(service, '2012-04-15')).resolves.toMatchObject({
      age: 14,
      accountStatus: 'active',
      guardianConsentRequired: false,
    })
    const created = tx.user.create.mock.calls[0]?.[0] as { data: { profile: unknown } }
    expect(created.data.profile).toEqual({
      create: {
        birthdate: new Date('2012-04-15T12:00:00.000Z'),
        preferences: {
          compliance: { accountStatus: 'active', guardianConsentRequired: false },
        },
      },
    })
  })

  it('rejects an impossible birthdate before reading the identity', async () => {
    const { service, tx, readVerifiedSupabaseIdentity } = createService()

    await expect(finish(service, '2010-02-31')).rejects.toThrow(BadRequestException)
    expect(readVerifiedSupabaseIdentity).not.toHaveBeenCalled()
    expect(tx.user.findMany).not.toHaveBeenCalled()
  })

  it('refuses a row bound to a different identity and leaves it unchanged', async () => {
    const { service, tx, deleteUser } = createService({
      rows: [{ id: 'user-b', auth_user_id: 'auth-b', profile: null }],
    })

    await expect(finish(service, '1990-01-01')).rejects.toThrow(UnauthorizedException)

    expect(tx.user.create).not.toHaveBeenCalled()
    expect(tx.user.updateMany).not.toHaveBeenCalled()
    expect(tx.userProfile.upsert).not.toHaveBeenCalled()
    expect(deleteUser).not.toHaveBeenCalled()
  })

  it('finishes when a concurrent sign-in bound the same row to the same identity', async () => {
    const { service, tx, replacePassword } = createService({
      rows: [{ id: 'guardian-row', auth_user_id: null, profile: null }],
      boundElsewhere: { id: 'guardian-row' },
    })

    await expect(finish(service, '1990-01-01')).resolves.toMatchObject({
      userId: 'guardian-row',
    })
    // The sign-in claim already retired the password; the finish does not repeat it.
    expect(replacePassword).not.toHaveBeenCalled()
    expect(tx.userProfile.upsert).toHaveBeenCalledTimes(1)
  })

  it('refuses an identity that already owns a different row', async () => {
    const { service, tx } = createService({ boundElsewhere: { id: 'user-other' } })

    await expect(finish(service, '1990-01-01')).rejects.toThrow(UnauthorizedException)
    expect(tx.user.create).not.toHaveBeenCalled()
  })

  it('binds an unbound row without a birthdate when its verified owner finishes', async () => {
    const { service, tx } = createService({
      rows: [{ id: 'guardian-row', auth_user_id: null, profile: null }],
    })

    await expect(finish(service, '1990-01-01')).resolves.toMatchObject({
      userId: 'guardian-row',
      accountStatus: 'active',
    })
    expect(tx.user.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'guardian-row',
        OR: [{ auth_user_id: null }, { auth_user_id: 'auth-a' }],
      },
      data: { auth_user_id: 'auth-a' },
    })
    expect(tx.userProfile.upsert).toHaveBeenCalledTimes(1)
  })

  it('refuses the finish when a sign-in claim bound the row to another identity first', async () => {
    const { service, tx } = createService({
      rows: [{ id: 'guardian-row', auth_user_id: null, profile: null }],
    })
    tx.user.updateMany.mockResolvedValue({ count: 0 })

    await expect(finish(service, '1990-01-01')).rejects.toThrow(UnauthorizedException)
    expect(tx.userProfile.upsert).not.toHaveBeenCalled()
  })

  it('Cancel keeps an identity that owns a row under another address', async () => {
    const { service, deleteUser } = createService({
      boundElsewhere: { id: 'user-other' },
    })

    await service.abandonFederatedSignup(TOKEN)

    expect(deleteUser).not.toHaveBeenCalled()
  })

  it('Cancel deletes an identity that owns nothing', async () => {
    const { service, deleteUser } = createService()

    await service.abandonFederatedSignup(TOKEN)

    expect(deleteUser).toHaveBeenCalledWith('auth-a')
  })

  describe('Story 8.1 AC8: a password set before the owner confirmed the address', () => {
    it('is replaced and other sessions end before the new account is bound', async () => {
      const { service, tx, replacePassword, signOutOtherSessions } = createService()

      await expect(finish(service, '1990-01-01')).resolves.toMatchObject({
        accountStatus: 'active',
      })

      expect(replacePassword).toHaveBeenCalledWith('auth-a')
      expect(signOutOtherSessions).toHaveBeenCalledWith(TOKEN)
      expect(replacePassword.mock.invocationCallOrder[0]).toBeLessThan(
        tx.user.create.mock.invocationCallOrder[0]!
      )
    })

    it('is replaced when an unbound row is claimed by the finish step', async () => {
      const { service, replacePassword } = createService({
        rows: [{ id: 'guardian-row', auth_user_id: null, profile: null }],
      })

      await finish(service, '1990-01-01')

      expect(replacePassword).toHaveBeenCalledWith('auth-a')
    })

    it('binds nothing when the Admin API cannot replace it (fails closed)', async () => {
      const { service, tx, replacePassword } = createService()
      replacePassword.mockRejectedValue(new ServiceUnavailableException())

      await expect(finish(service, '1990-01-01')).rejects.toThrow(
        ServiceUnavailableException
      )
      expect(tx.user.create).not.toHaveBeenCalled()
    })

    it('is left alone for an operator-provisioned identity', async () => {
      const {
        service,
        replacePassword,
        signOutOtherSessions,
        readVerifiedSupabaseIdentity,
      } = createService()
      readVerifiedSupabaseIdentity.mockResolvedValue({
        ...IDENTITY,
        appMetadata: { provisioned_by: PROVISIONED_BY_OPERATORS },
      })

      await finish(service, '1990-01-01')

      expect(replacePassword).not.toHaveBeenCalled()
      expect(signOutOtherSessions).not.toHaveBeenCalled()
    })

    it('is not replaced when the under-13 refusal binds nothing', async () => {
      const { service, replacePassword } = createService()

      await expect(finish(service, '2016-04-16')).rejects.toThrow(ForbiddenException)
      expect(replacePassword).not.toHaveBeenCalled()
    })

    it('is not touched again for a row already bound to the identity', async () => {
      const { service, replacePassword } = createService({
        rows: [{ id: 'mine', auth_user_id: 'auth-a', profile: null }],
      })

      await finish(service, '1990-01-01')

      expect(replacePassword).not.toHaveBeenCalled()
    })
  })

  it('answers needs_birthdate for a verified identity with no account', async () => {
    const { service } = createService()

    await expect(service.getFederatedSignupStatus(TOKEN)).resolves.toEqual({
      status: 'needs_birthdate',
    })
  })

  it('answers 401 on the status check for a row bound to a different identity', async () => {
    const { service } = createService({
      rows: [
        {
          id: 'user-b',
          auth_user_id: 'auth-b',
          profile: { id: 'p', birthdate: new Date('1990-01-01'), preferences: {} },
        },
      ],
    })

    await expect(service.getFederatedSignupStatus(TOKEN)).rejects.toThrow(
      UnauthorizedException
    )
  })

  it('tracks guardian_consent_granted with normalized properties', () => {
    const guardian = createGuardianProfileFixture()
    const teen = createTeenProfileFixture()
    const { service, capture } = createService()

    const result = service.grantGuardianConsent({
      guardianId: guardian.id,
      teenId: teen.id,
      consentLevel: 'full',
      timestamp: '2026-03-04T10:00:00.000Z',
    })

    expect(capture).toHaveBeenCalledWith({
      distinctId: guardian.id,
      event: 'guardian_consent_granted',
      properties: {
        guardian_id: guardian.id,
        teen_id: teen.id,
        consent_level: 'full',
        timestamp: '2026-03-04T10:00:00.000Z',
        consent_timestamp: '2026-03-04T10:00:00.000Z',
      },
    })
    expect(result).toEqual({ tracked: true })
  })

  it('stamps guardian consent with the current time when the caller sends none', () => {
    const guardian = createGuardianProfileFixture()
    const teen = createTeenProfileFixture()
    const { service, capture } = createService()
    const before = Date.now()

    service.grantGuardianConsent({
      guardianId: guardian.id,
      teenId: teen.id,
      consentLevel: 'full',
    })

    const properties = (
      capture.mock.calls[0]![0] as { properties: Record<string, string> }
    ).properties
    expect(properties.timestamp).toBe(properties.consent_timestamp)
    const stamped = Date.parse(properties.timestamp!)
    expect(stamped).toBeGreaterThanOrEqual(before)
    expect(stamped).toBeLessThanOrEqual(Date.now())
  })
})
