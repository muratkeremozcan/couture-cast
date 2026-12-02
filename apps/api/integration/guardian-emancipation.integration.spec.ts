import { listenHttpApp, httpTestUrl } from '../src/testing/loopback-http-app.js'
import 'reflect-metadata'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type TestingModule, Test } from '@nestjs/testing'
import { type INestApplication } from '@nestjs/common'
import { PrismaClient } from '@prisma/client'
import request from 'supertest'
import {
  forbiddenHttpErrorSchema,
  userProfileResponseSchema,
} from '@couture/api-client/contracts/http'
import {
  createGuardianProfileFixture,
  createTeenProfileFixture,
  resetCleanupRegistry,
} from '../test/factories.js'
import type { AccessTokenIdentityService } from '../src/modules/auth/access-token-identity.service'
import { GuardianConsentStateService } from '../src/modules/auth/guardian-consent-state.service'
import { RequestAuthGuard } from '../src/modules/auth/security.guards'
import { UserController } from '../src/modules/user/user.controller'
import { UserService } from '../src/modules/user/user.service'
import { useGuardianConsentPolicy } from './helpers/guardian-consent-policy.js'
import { GuardianService } from '../src/modules/guardian/guardian.service'

type RequestRole = 'guardian' | 'teen' | 'moderator' | 'admin'

type StoredUser = {
  id: string
  email: string
  profile: {
    user_id: string
    birthdate: Date
    display_name?: string | null
    preferences: Record<string, unknown> | null
  } | null
}

type StoredConsent = {
  guardian_id: string
  teen_id: string
  consent_level: 'read_only' | 'full_access'
  consent_granted_at: Date
  revoked_at: Date | null
  ip_address: string | null
  revoked_ip_address: string | null
  status: 'granted' | 'revoked'
}

type StoredAuditLog = {
  user_id: string
  event_type: string
  event_data: Record<string, unknown> | null
  timestamp: Date
  ip_address: string | null
}

class InMemoryGuardianIntegrationPrisma {
  users = new Map<string, StoredUser>()
  consents = new Map<string, StoredConsent>()
  auditLogs: StoredAuditLog[] = []
  eventEnvelopes: { channel: string; user_id?: string | null; payload: unknown }[] = []

  private buildTeenRoles(teenId: string) {
    return [...this.consents.values()]
      .filter((consent) => consent.teen_id === teenId)
      .map((consent) => ({ ...consent }))
  }

  private buildGuardianRoles(guardianId: string) {
    return [...this.consents.values()]
      .filter((consent) => consent.guardian_id === guardianId)
      .map((consent) => ({ ...consent }))
  }

  private hydrateUserForIncludes(user: StoredUser) {
    return {
      ...user,
      profile: user.profile ? { ...user.profile } : null,
      teen_roles: this.buildTeenRoles(user.id),
      guardian_roles: this.buildGuardianRoles(user.id),
    }
  }

  user = {
    findUnique: vi.fn(({ where }: { where: { id?: string; email?: string } }) => {
      if (where.id) {
        const user = this.users.get(where.id)
        return Promise.resolve(user ? this.hydrateUserForIncludes(user) : null)
      }

      if (where.email) {
        const user = [...this.users.values()].find(
          (candidate) => candidate.email.toLowerCase() === where.email?.toLowerCase()
        )
        return Promise.resolve(user ? this.hydrateUserForIncludes(user) : null)
      }

      return Promise.resolve(null)
    }),
    findMany: vi.fn(
      ({
        where,
      }: {
        where?: {
          profile?: {
            is?: {
              birthdate?: {
                lte?: Date
              }
            }
          }
        }
      }) => {
        const birthdateLte = where?.profile?.is?.birthdate?.lte
        const users = [...this.users.values()].filter((user) => {
          if (!(birthdateLte instanceof Date)) {
            return true
          }

          return (
            user.profile?.birthdate instanceof Date &&
            user.profile.birthdate.getTime() <= birthdateLte.getTime()
          )
        })

        return Promise.resolve(users.map((user) => this.hydrateUserForIncludes(user)))
      }
    ),
  }

  guardianConsent = {
    updateMany: vi.fn(
      ({
        where,
        data,
      }: {
        where: {
          teen_id: string
          status: 'granted'
          revoked_at: null
        }
        data: {
          revoked_at: Date
          revoked_ip_address: string | null
          status: 'revoked'
        }
      }) => {
        let count = 0

        for (const [key, consent] of this.consents.entries()) {
          if (
            consent.teen_id === where.teen_id &&
            consent.status === where.status &&
            consent.revoked_at === where.revoked_at
          ) {
            this.consents.set(key, {
              ...consent,
              revoked_at: data.revoked_at,
              revoked_ip_address: data.revoked_ip_address,
              status: data.status,
            })
            count += 1
          }
        }

        return Promise.resolve({ count })
      }
    ),
  }

  userProfile = {
    update: vi.fn(
      ({
        where,
        data,
      }: {
        where: { user_id: string }
        data: { preferences: Record<string, unknown> }
      }) => {
        const user = this.users.get(where.user_id)
        if (!user || !user.profile) {
          throw new Error('User profile not found')
        }

        const updated = {
          ...user,
          profile: {
            ...user.profile,
            preferences: data.preferences,
          },
        }
        this.users.set(user.id, updated)

        return Promise.resolve(updated.profile)
      }
    ),
  }

  eventEnvelope = {
    create: vi.fn(
      ({ data }: { data: { channel: string; user_id?: string; payload: unknown } }) => {
        this.eventEnvelopes.push(data)
        return Promise.resolve(data)
      }
    ),
  }

  auditLog = {
    create: vi.fn(
      ({
        data,
      }: {
        data: {
          user_id: string
          event_type: string
          event_data: Record<string, unknown> | null
          timestamp: Date
          ip_address: string | null
        }
      }) => {
        this.auditLogs.push(data)
        return Promise.resolve(data)
      }
    ),
  }

  $executeRaw = vi.fn((sql: TemplateStringsArray) => {
    if (!sql.join('').includes('community_prepare_subject_privacy'))
      throw new Error('Unexpected privacy SQL')
    return Promise.resolve(0)
  })

  $transaction = vi.fn(
    async <T>(
      callback: (tx: InMemoryGuardianIntegrationPrisma) => Promise<T>,
      options?: unknown
    ) => {
      void options
      return callback(this)
    }
  )
}

describe('Guardian emancipation sweep (integration)', () => {
  // The sweep lifts a guardian lock, which exists only under required_13_15 (consent is off by
  // default since 2026-11-16).
  useGuardianConsentPolicy('required_13_15')

  let app: INestApplication | undefined
  let prisma: InMemoryGuardianIntegrationPrisma
  let guardianService: GuardianService
  let guardianConsentStateService: GuardianConsentStateService

  const createHeaders = (userId: string, role: RequestRole) => ({
    authorization: `Bearer test-token:${role}:${userId}`,
  })

  const baseUrl = (): string => {
    if (!app) {
      throw new Error('App is not initialized')
    }

    return httpTestUrl(app)
  }

  beforeEach(async () => {
    prisma = new InMemoryGuardianIntegrationPrisma()
    guardianConsentStateService = new GuardianConsentStateService(
      prisma as unknown as PrismaClient
    )
    const accessTokenIdentityService = {
      resolveIdentity: vi.fn((token: string) => {
        const match = /^test-token:(guardian|teen|moderator|admin):(.+)$/.exec(token)
        const role = match?.[1] as RequestRole | undefined
        const userId = match?.[2]
        return role && userId
          ? Promise.resolve({ role, userId })
          : Promise.reject(new Error('Unknown test access token'))
      }),
    } as unknown as AccessTokenIdentityService

    const moduleFixture: TestingModule = await Test.createTestingModule({
      controllers: [UserController],
      providers: [
        UserService,
        {
          provide: GuardianConsentStateService,
          useValue: guardianConsentStateService,
        },
        {
          provide: PrismaClient,
          useValue: prisma,
        },
      ],
    })
      .overrideGuard(RequestAuthGuard)
      .useValue(
        new RequestAuthGuard(guardianConsentStateService, accessTokenIdentityService)
      )
      .compile()

    app = moduleFixture.createNestApplication()
    await listenHttpApp(app)

    guardianService = new GuardianService(
      { capture: vi.fn() } as never,
      prisma as unknown as PrismaClient,
      guardianConsentStateService,
      { invalidateUserSessions: vi.fn().mockResolvedValue(undefined) } as never
    )
  })

  afterEach(async () => {
    vi.restoreAllMocks()

    if (app) {
      await app.close()
      app = undefined
    }

    resetCleanupRegistry()
  })

  it('restores adult teen access and revokes guardian linkage through the Nest guard/controller boundary', async () => {
    const now = new Date('2026-04-22T03:00:00.000Z')
    const adultBirthdate = new Date('2008-04-22T12:00:00.000Z')

    const pendingTeen = createTeenProfileFixture({
      id: 'teen-pending-emancipation',
      email: 'teen.pending.emancipation@synthetic.test',
      age: 18,
      birthdate: adultBirthdate,
    })
    const consentedTeen = createTeenProfileFixture({
      id: 'teen-consented-emancipation',
      email: 'teen.consented.emancipation@synthetic.test',
      age: 18,
      birthdate: adultBirthdate,
    })
    const guardian = createGuardianProfileFixture({
      id: 'guardian-emancipation',
      email: 'guardian.emancipation@synthetic.test',
    })

    prisma.users.set(pendingTeen.id, {
      id: pendingTeen.id,
      email: pendingTeen.email,
      profile: {
        user_id: pendingTeen.id,
        birthdate: pendingTeen.birthdate,
        display_name: pendingTeen.displayName,
        preferences: {
          compliance: {
            accountStatus: 'pending_guardian_consent',
            guardianConsentRequired: true,
          },
        },
      },
    })
    prisma.users.set(consentedTeen.id, {
      id: consentedTeen.id,
      email: consentedTeen.email,
      profile: {
        user_id: consentedTeen.id,
        birthdate: consentedTeen.birthdate,
        display_name: consentedTeen.displayName,
        preferences: {
          compliance: {
            accountStatus: 'active',
            guardianConsentRequired: false,
            guardianConsentGrantedAt: '2026-04-15T03:00:00.000Z',
          },
        },
      },
    })
    prisma.users.set(guardian.id, {
      id: guardian.id,
      email: guardian.email,
      profile: {
        user_id: guardian.id,
        birthdate: guardian.birthdate,
        display_name: guardian.displayName,
        preferences: null,
      },
    })
    prisma.consents.set(`${guardian.id}:${consentedTeen.id}`, {
      guardian_id: guardian.id,
      teen_id: consentedTeen.id,
      consent_level: 'full_access',
      consent_granted_at: new Date('2026-04-15T03:00:00.000Z'),
      revoked_at: null,
      ip_address: '198.51.100.20',
      revoked_ip_address: null,
      status: 'granted',
    })

    const pendingTeenBeforeSweep = await request(baseUrl())
      .get('/api/v1/user/profile')
      .set(createHeaders(pendingTeen.id, 'teen'))

    expect(pendingTeenBeforeSweep.status).toBe(200)
    expect(userProfileResponseSchema.parse(pendingTeenBeforeSweep.body).user.id).toBe(
      pendingTeen.id
    )
    const preferencesBeforeSweep = await request(baseUrl())
      .put('/api/v1/user/preferences')
      .set(createHeaders(pendingTeen.id, 'teen'))
      .send({})
    expect(preferencesBeforeSweep.status).toBe(403)
    forbiddenHttpErrorSchema.parse(preferencesBeforeSweep.body)

    const sweepResult = await guardianService.emancipateEligibleTeens(now)
    expect(sweepResult).toEqual({
      processed: 2,
      teenIds: [pendingTeen.id, consentedTeen.id],
      revokedConsentCount: 1,
      notificationsQueued: 2,
    })

    const pendingTeenAfterSweep = await request(baseUrl())
      .get('/api/v1/user/profile')
      .set(createHeaders(pendingTeen.id, 'teen'))

    expect(pendingTeenAfterSweep.status).toBe(200)
    const pendingTeenBody = userProfileResponseSchema.parse(pendingTeenAfterSweep.body)
    expect(pendingTeenBody.user.id).toBe(pendingTeen.id)
    // The guard now lets the same request reach the controller's input validation.
    const preferencesAfterSweep = await request(baseUrl())
      .put('/api/v1/user/preferences')
      .set(createHeaders(pendingTeen.id, 'teen'))
      .send({})
    expect(preferencesAfterSweep.status).toBe(400)

    const consentedTeenAfterSweep = await request(baseUrl())
      .get('/api/v1/user/profile')
      .set(createHeaders(consentedTeen.id, 'teen'))

    expect(consentedTeenAfterSweep.status).toBe(200)
    const consentedTeenBody = userProfileResponseSchema.parse(
      consentedTeenAfterSweep.body
    )
    expect(consentedTeenBody.linkedGuardians).toContainEqual(
      expect.objectContaining({
        guardianId: guardian.id,
        status: 'revoked',
      })
    )

    expect(prisma.eventEnvelopes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          channel: 'email.guardian-consent-aged-out',
          user_id: pendingTeen.id,
        }),
        expect.objectContaining({
          channel: 'email.guardian-consent-aged-out',
          user_id: consentedTeen.id,
        }),
      ])
    )

    expect(prisma.auditLogs).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          user_id: pendingTeen.id,
          event_type: 'guardian_consent_aged_out',
        }),
        expect.objectContaining({
          user_id: consentedTeen.id,
          event_type: 'guardian_consent_aged_out',
        }),
        expect.objectContaining({
          user_id: consentedTeen.id,
          event_type: 'consent_revoked',
        }),
      ])
    )
  })
})
