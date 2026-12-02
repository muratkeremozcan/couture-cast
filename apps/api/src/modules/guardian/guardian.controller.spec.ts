import {
  BadRequestException,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common'
import { describe, expect, it, vi } from 'vitest'
import type {
  GuardianConsentRevokeResponse,
  ConsentLevel,
  GuardianInvitationAcceptResponse,
  GuardianInvitationResponse,
} from '../../contracts/http'
import { GuardianController } from './guardian.controller'
import type { GuardianService } from './guardian.service'
import type { RequestAuthContext } from '../auth/security.types'
import type { AccessTokenIdentityService } from '../auth/access-token-identity.service'

const createController = () => {
  const inviteGuardian =
    vi.fn<
      (
        teenId: string,
        guardianEmail: string,
        consentLevel: ConsentLevel
      ) => Promise<GuardianInvitationResponse>
    >()
  const acceptInvitation =
    vi.fn<
      (
        token: string,
        guardian: { identity: unknown; accessToken: string },
        ipAddress?: string
      ) => Promise<GuardianInvitationAcceptResponse>
    >()
  const revokeConsent =
    vi.fn<
      (
        guardianId: string,
        teenId: string,
        ipAddress?: string
      ) => Promise<GuardianConsentRevokeResponse>
    >()
  const guardianService = {
    inviteGuardian,
    acceptInvitation,
    revokeConsent,
  } as unknown as GuardianService

  // Story 8.1 AC7: the teen bearer resolves to teen-1; the guardian bearer is verified for
  // guardian2@example.com.
  const resolveIdentity = vi.fn().mockResolvedValue({ userId: 'teen-1', role: 'teen' })
  const guardianIdentity = {
    authUserId: 'auth-guardian-2',
    email: 'guardian2@example.com',
    appMetadata: {},
  }
  const readVerifiedSupabaseIdentity = vi.fn().mockResolvedValue(guardianIdentity)
  const identityService = {
    resolveIdentity,
    readVerifiedSupabaseIdentity,
  } as unknown as AccessTokenIdentityService

  return {
    inviteGuardian,
    acceptInvitation,
    revokeConsent,
    guardianService,
    resolveIdentity,
    readVerifiedSupabaseIdentity,
    guardianIdentity,
    controller: new GuardianController(guardianService, identityService),
  }
}

const TEEN_BEARER = 'Bearer teen-session'
const GUARDIAN_BEARER = 'Bearer guardian-session'

describe('GuardianController', () => {
  const guardianAuthContext: RequestAuthContext = {
    token: 'guardian-token',
    userId: 'guardian-1',
    role: 'guardian',
  }

  it('creates guardian invitations for valid payloads', async () => {
    const { controller, inviteGuardian } = createController()
    inviteGuardian.mockResolvedValue({
      invitationId: 'invitation-1',
      teenId: 'teen-1',
      guardianEmail: 'guardian@example.com',
      consentLevel: 'read_only',
      expiresAt: '2026-04-24T00:00:00.000Z',
      invitationLink: 'https://app.couturecast.test/guardian/accept?token=abc',
      deliveryQueued: true,
    })

    const result = await controller.inviteGuardian(TEEN_BEARER, {
      teenId: 'teen-1',
      guardianEmail: 'guardian@example.com',
      consentLevel: 'read_only',
    })

    expect(inviteGuardian).toHaveBeenCalledWith(
      'teen-1',
      'guardian@example.com',
      'read_only'
    )
    expect(result.deliveryQueued).toBe(true)
  })

  it('rejects invalid invitation payloads', async () => {
    const { controller } = createController()

    await expect(
      controller.inviteGuardian(TEEN_BEARER, {
        teenId: '',
        guardianEmail: 'not-an-email',
      })
    ).rejects.toThrow(BadRequestException)
  })

  // Story 8.1 AC7: the accept token goes back only to the teen the invitation belongs to.
  it('refuses an invitation without a bearer and returns no link', async () => {
    const { controller, inviteGuardian } = createController()

    await expect(
      controller.inviteGuardian(undefined, {
        teenId: 'teen-1',
        guardianEmail: 'guardian@example.com',
      })
    ).rejects.toThrow(UnauthorizedException)
    expect(inviteGuardian).not.toHaveBeenCalled()
  })

  it('refuses an invitation for a teen the bearer is not', async () => {
    const { controller, inviteGuardian, resolveIdentity } = createController()
    resolveIdentity.mockResolvedValue({ userId: 'someone-else', role: 'teen' })

    await expect(
      controller.inviteGuardian(TEEN_BEARER, {
        teenId: 'teen-1',
        guardianEmail: 'guardian@example.com',
      })
    ).rejects.toThrow(ForbiddenException)
    expect(inviteGuardian).not.toHaveBeenCalled()
  })

  it('refuses an accept without a bearer before reading the token', async () => {
    const { controller, acceptInvitation, readVerifiedSupabaseIdentity } =
      createController()

    await expect(
      controller.acceptInvitation(undefined, { token: 'signed-token' }, {
        headers: {},
        ip: '127.0.0.1',
      } as never)
    ).rejects.toThrow(UnauthorizedException)
    expect(readVerifiedSupabaseIdentity).not.toHaveBeenCalled()
    expect(acceptInvitation).not.toHaveBeenCalled()
  })

  it('accepts invitations with the caller IP address', async () => {
    const { controller, acceptInvitation, guardianIdentity } = createController()
    acceptInvitation.mockResolvedValue({
      teenId: 'teen-2',
      teenEmail: 'teen2@example.com',
      guardianId: 'guardian-2',
      guardianEmail: 'guardian2@example.com',
      consentLevel: 'full_access',
      grantedAt: '2026-04-17T06:00:00.000Z',
    })

    const result = await controller.acceptInvitation(
      GUARDIAN_BEARER,
      { token: 'signed-token' },
      { headers: {}, ip: '203.0.113.44' } as never
    )

    expect(acceptInvitation).toHaveBeenCalledWith(
      'signed-token',
      { identity: guardianIdentity, accessToken: 'guardian-session' },
      '203.0.113.44'
    )
    expect(result.guardianId).toBe('guardian-2')
  })

  it('prefers the leftmost forwarded IP when present', async () => {
    const { controller, acceptInvitation } = createController()
    acceptInvitation.mockResolvedValue({
      teenId: 'teen-2',
      teenEmail: 'teen2@example.com',
      guardianId: 'guardian-2',
      guardianEmail: 'guardian2@example.com',
      consentLevel: 'full_access',
      grantedAt: '2026-04-17T06:00:00.000Z',
    })

    await controller.acceptInvitation(GUARDIAN_BEARER, { token: 'signed-token' }, {
      headers: {
        'x-forwarded-for': '198.51.100.10, 203.0.113.44',
      },
      ip: '10.0.0.1',
    } as never)

    expect(acceptInvitation).toHaveBeenCalledWith(
      'signed-token',
      expect.anything(),
      '198.51.100.10'
    )
  })

  it('rejects invalid accept payloads', async () => {
    const { controller } = createController()

    await expect(
      controller.acceptInvitation(GUARDIAN_BEARER, { token: '' }, {
        headers: {},
        ip: '127.0.0.1',
      } as never)
    ).rejects.toThrow(BadRequestException)
  })

  it('revokes guardian consent for matching authenticated guardians', async () => {
    const { controller, revokeConsent } = createController()
    revokeConsent.mockResolvedValue({
      guardianId: 'guardian-1',
      teenId: 'teen-9',
      revokedAt: '2026-04-21T13:00:00.000Z',
      remainingActiveGuardians: 0,
      sessionInvalidated: true,
      notificationQueued: true,
    })

    const result = await controller.revokeConsent(
      guardianAuthContext,
      {
        guardianId: 'guardian-1',
        teenId: 'teen-9',
      },
      {
        headers: {},
        ip: '203.0.113.88',
      } as never
    )

    expect(revokeConsent).toHaveBeenCalledWith('guardian-1', 'teen-9', '203.0.113.88')
    expect(result.sessionInvalidated).toBe(true)
  })

  it('rejects invalid revoke payloads', () => {
    const { controller, revokeConsent } = createController()

    expect(() =>
      controller.revokeConsent(
        guardianAuthContext,
        {
          guardianId: '',
          teenId: 'teen-9',
        },
        {
          headers: {},
          ip: '203.0.113.88',
        } as never
      )
    ).toThrow(BadRequestException)
    expect(revokeConsent).not.toHaveBeenCalled()
  })

  it('rejects revoke requests when guardian identity does not match', () => {
    const { controller, revokeConsent } = createController()

    expect(() =>
      controller.revokeConsent(
        guardianAuthContext,
        {
          guardianId: 'guardian-2',
          teenId: 'teen-9',
        },
        {
          headers: {},
          ip: '203.0.113.88',
        } as never
      )
    ).toThrow(ForbiddenException)
    expect(revokeConsent).not.toHaveBeenCalled()
  })

  it('allows admins to revoke consent for a different guardian id', async () => {
    const { controller, revokeConsent } = createController()
    revokeConsent.mockResolvedValue({
      guardianId: 'guardian-2',
      teenId: 'teen-9',
      revokedAt: '2026-04-21T13:00:00.000Z',
      remainingActiveGuardians: 0,
      sessionInvalidated: true,
      notificationQueued: true,
    })

    const result = await controller.revokeConsent(
      {
        token: 'admin-token',
        userId: 'admin-1',
        role: 'admin',
      },
      {
        guardianId: 'guardian-2',
        teenId: 'teen-9',
      },
      {
        headers: {},
        ip: '203.0.113.88',
      } as never
    )

    expect(revokeConsent).toHaveBeenCalledWith('guardian-2', 'teen-9', '203.0.113.88')
    expect(result.sessionInvalidated).toBe(true)
  })
})
