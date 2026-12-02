import {
  BadRequestException,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createGuardianProfileFixture,
  createTeenProfileFixture,
  resetCleanupRegistry,
} from '../../../test/factories.js'
import type { AuthService } from './auth.service'
import { AuthController } from './auth.controller'
import type { RequestAuthContext } from './security.types'

const createController = () => {
  const signUpFederated = vi.fn()
  const grantGuardianConsent = vi.fn().mockReturnValue({ tracked: true })
  const service = {
    signUpFederated,
    grantGuardianConsent,
  } as unknown as AuthService

  return {
    controller: new AuthController(service),
    signUpFederated,
    grantGuardianConsent,
  }
}

describe('AuthController', () => {
  const guardian = createGuardianProfileFixture()
  const alternateGuardian = createGuardianProfileFixture({
    id: 'guardian-9',
    email: 'guardian9@example.com',
    displayName: 'Morgan Blake',
  })
  const teen = createTeenProfileFixture()
  const guardianAuthContext: RequestAuthContext = {
    token: 'token-123',
    userId: guardian.id,
    role: 'guardian',
  }

  afterEach(() => {
    resetCleanupRegistry()
  })

  // Story 8.1: the unauthenticated email signup route is gone; signup needs a verified bearer.
  it('exposes no unauthenticated signup handler', () => {
    const { controller } = createController()

    expect('signUp' in controller).toBe(false)
  })

  it('passes a verified bearer and its birthdate through to the auth service', () => {
    const { controller, signUpFederated } = createController()
    signUpFederated.mockResolvedValue({ userId: 'user-1' })

    void controller.signUpFederated('Bearer verified-token', { birthdate: '2010-04-15' })

    expect(signUpFederated).toHaveBeenCalledWith('verified-token', {
      birthdate: '2010-04-15',
    })
  })

  it('refuses signup without a bearer before reading the body', () => {
    const { controller, signUpFederated } = createController()

    expect(() =>
      controller.signUpFederated(undefined, { birthdate: '2010-04-15' })
    ).toThrow(UnauthorizedException)
    expect(signUpFederated).not.toHaveBeenCalled()
  })

  it('refuses an address in the signup body', () => {
    const { controller, signUpFederated } = createController()

    expect(() =>
      controller.signUpFederated('Bearer verified-token', {
        email: 'someone-else@example.com',
        birthdate: '2010-04-15',
      })
    ).toThrow(BadRequestException)
    expect(signUpFederated).not.toHaveBeenCalled()
  })

  it('records guardian consent for valid payloads', () => {
    const { controller, grantGuardianConsent } = createController()
    const payload = {
      guardianId: guardian.id,
      teenId: teen.id,
      consentLevel: 'full',
      timestamp: '2026-03-04T10:00:00.000Z',
    }

    const result = controller.grantGuardianConsent(guardianAuthContext, payload)

    expect(grantGuardianConsent).toHaveBeenCalledWith(payload)
    expect(result).toEqual({ tracked: true })
  })

  it('rejects invalid payloads', () => {
    const { controller, grantGuardianConsent } = createController()

    expect(() =>
      controller.grantGuardianConsent(guardianAuthContext, {
        guardianId: '',
        teenId: teen.id,
        consentLevel: 'full',
      })
    ).toThrow(BadRequestException)
    expect(grantGuardianConsent).not.toHaveBeenCalled()
  })

  it('rejects consent payloads when guardian identity does not match', () => {
    const { controller, grantGuardianConsent } = createController()

    expect(() =>
      controller.grantGuardianConsent(guardianAuthContext, {
        guardianId: alternateGuardian.id,
        teenId: teen.id,
        consentLevel: 'full',
      })
    ).toThrow(ForbiddenException)
    expect(grantGuardianConsent).not.toHaveBeenCalled()
  })

  it('allows admin to record consent on behalf of guardian', () => {
    const { controller, grantGuardianConsent } = createController()
    const payload = {
      guardianId: alternateGuardian.id,
      teenId: teen.id,
      consentLevel: 'full',
      timestamp: '2026-03-04T10:00:00.000Z',
    }

    const result = controller.grantGuardianConsent(
      {
        token: 'admin-token',
        userId: 'admin-1',
        role: 'admin',
      },
      payload
    )

    expect(grantGuardianConsent).toHaveBeenCalledWith(payload)
    expect(result).toEqual({ tracked: true })
  })
})
