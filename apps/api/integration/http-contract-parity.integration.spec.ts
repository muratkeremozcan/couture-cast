import { listenHttpApp, httpTestUrl } from '../src/testing/loopback-http-app.js'
// Learning path Step 13: Serve one canonical OpenAPI contract from the API boundary.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-13-serve-one-canonical-openapi-contract-from-the-api-boundary
// Learning path Step 15: Validate, generate, and consume the canonical contract.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-15-validate-generate-and-consume-the-canonical-contract
import 'reflect-metadata'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type TestingModule, Test } from '@nestjs/testing'
import { type INestApplication } from '@nestjs/common'
import { PrismaClient } from '@prisma/client'
import request from 'supertest'
import {
  apiHealthResponseSchema,
  eventsPollInvalidSinceResponseSchema,
  eventsPollResponseSchema,
  notFoundHttpErrorSchema,
  queueHealthResponseSchema,
  unauthorizedHttpErrorSchema,
  userProfileResponseSchema,
} from '@couture/api-client/contracts/http'
import {
  DEFAULT_CONSENT_GRANTED_AT,
  buildLinkedGuardianResponse,
  buildLinkedGuardianRole,
  buildPrismaUserProfileFixture,
  createGuardianProfileFixture,
  createTeenProfileFixture,
  resetCleanupRegistry,
} from '../test/factories.js'
import { queueConfigs } from '../src/config/queues'
import { ApiHealthController } from '../src/controllers/api-health.controller'
import { HealthController } from '../src/controllers/health.controller'
import { QueueHealthService } from '../src/health/queue-health.service'
import { AccessTokenIdentityService } from '../src/modules/auth/access-token-identity.service'
import { GuardianConsentStateService } from '../src/modules/auth/guardian-consent-state.service'
import { RequestAuthGuard } from '../src/modules/auth/security.guards'
import { EventsController } from '../src/modules/events/events.controller'
import { EventsRepository } from '../src/modules/events/events.repository'
import { EventsService } from '../src/modules/events/events.service'
import { UserController } from '../src/modules/user/user.controller'
import { UserService } from '../src/modules/user/user.service'

const {
  guardianCanTeenAccessMock,
  identityResolveMock,
  prismaEventFindManyMock,
  prismaUserFindUniqueMock,
} = vi.hoisted(() => ({
  guardianCanTeenAccessMock: vi.fn(),
  identityResolveMock: vi.fn(),
  prismaEventFindManyMock: vi.fn(),
  prismaUserFindUniqueMock: vi.fn(),
}))

type RequestRole = 'guardian' | 'teen' | 'moderator' | 'admin'

describe('HTTP contract parity (integration)', () => {
  let app: INestApplication | undefined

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
    guardianCanTeenAccessMock.mockReset()
    guardianCanTeenAccessMock.mockResolvedValue(true)
    identityResolveMock.mockReset()
    identityResolveMock.mockImplementation((token: string) => {
      const match = /^test-token:(guardian|teen|moderator|admin):(.+)$/.exec(token)
      if (!match) {
        return Promise.reject(new Error('Unknown test access token'))
      }

      return Promise.resolve({
        role: match[1] as RequestRole,
        userId: match[2],
      })
    })
    prismaEventFindManyMock.mockReset()
    prismaUserFindUniqueMock.mockReset()
    const prisma = {
      eventEnvelope: {
        create: vi.fn(),
        findMany: prismaEventFindManyMock,
      },
      user: {
        findUnique: prismaUserFindUniqueMock,
      },
    } as unknown as PrismaClient
    const guardianConsentStateService = {
      canTeenAccess: guardianCanTeenAccessMock,
      canTeenAccessNonUploadSurface: guardianCanTeenAccessMock,
    } as unknown as GuardianConsentStateService
    const accessTokenIdentityService = {
      resolveIdentity: identityResolveMock,
    } as unknown as AccessTokenIdentityService

    const moduleFixture: TestingModule = await Test.createTestingModule({
      controllers: [
        ApiHealthController,
        HealthController,
        EventsController,
        UserController,
      ],
      providers: [
        // Story 8.3: the real service, so the route is parsed as it answers against this run's
        // Redis (counts) or without one (unavailable after the deadline).
        QueueHealthService,
        EventsRepository,
        EventsService,
        UserService,
        {
          provide: PrismaClient,
          useValue: prisma,
        },
        {
          provide: GuardianConsentStateService,
          useValue: guardianConsentStateService,
        },
        {
          provide: AccessTokenIdentityService,
          useValue: accessTokenIdentityService,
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
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()

    if (app) {
      await app.close()
      app = undefined
    }

    resetCleanupRegistry()
  })

  it('validates the API health route against the shared health schema', async () => {
    const response = await request(baseUrl()).get('/api/health')

    expect(response.status).toBe(200)
    const body = apiHealthResponseSchema.parse(response.body)
    expect(body.service).toBe('couturecast-api')
    expect(body.status).toBe('ok')
  })

  it('validates the queue health route against the shared health schema', async () => {
    const response = await request(baseUrl()).get('/api/v1/health/queues')

    expect(response.status).toBe(200)
    const body = queueHealthResponseSchema.parse(response.body)
    expect(body.status).toBe('ok')
    expect(body.queues).toEqual(queueConfigs.map((queue) => queue.name))
    // Story 8.3 AC4: counts for every queue, or none at all with the stated unavailable result.
    if (body.countsStatus === 'available') {
      expect(Object.keys(body.queueCounts).sort()).toEqual([...body.queues].sort())
    } else {
      expect(body).not.toHaveProperty('queueCounts')
      expect(body.metrics).toEqual({})
    }
  })

  it('validates the poll route against the shared events schema', async () => {
    prismaEventFindManyMock.mockResolvedValue([
      {
        id: 'evt-1',
        channel: 'alerts',
        payload: { severity: 'warning' },
        user_id: 'guardian-1',
        created_at: new Date('2026-03-04T10:00:00.000Z'),
      },
    ])

    const unauthorizedResponse = await request(baseUrl()).get('/api/v1/events/poll')
    expect(unauthorizedResponse.status).toBe(401)
    unauthorizedHttpErrorSchema.parse(unauthorizedResponse.body)

    const response = await request(baseUrl())
      .get('/api/v1/events/poll')
      .set({
        ...createHeaders('guardian-1', 'guardian'),
        'x-user-id': 'spoofed-user',
        'x-user-role': 'admin',
      })

    expect(response.status).toBe(200)
    const body = eventsPollResponseSchema.parse(response.body)
    expect(body.events).toHaveLength(1)
    expect(body.nextSince).toBe('2026-03-04T10:00:00.000Z')
    expect(prismaEventFindManyMock).toHaveBeenCalledWith({
      where: {
        OR: [{ user_id: 'guardian-1' }, { user_id: null }],
      },
      orderBy: { created_at: 'asc' },
    })
  })

  it('validates invalid poll cursors against the shared graceful-error schema', async () => {
    const response = await request(baseUrl())
      .get('/api/v1/events/poll?since=not-a-date')
      .set(createHeaders('guardian-1', 'guardian'))

    expect(response.status).toBe(200)
    const body = eventsPollInvalidSinceResponseSchema.parse(response.body)
    expect(body.error).toBe('Invalid since timestamp')
    expect(prismaEventFindManyMock).not.toHaveBeenCalled()
  })

  it('validates unauthorized profile requests against the shared error schema', async () => {
    const response = await request(baseUrl()).get('/api/v1/user/profile')

    expect(response.status).toBe(401)
    unauthorizedHttpErrorSchema.parse(response.body)
  })

  it('validates the authenticated profile route against the shared user schema under policy required_13_15', async () => {
    vi.stubEnv('GUARDIAN_CONSENT_POLICY', 'required_13_15')
    const teen = createTeenProfileFixture()
    const guardian = createGuardianProfileFixture({
      id: 'guardian-2',
      email: 'guardian2@synthetic.test',
      displayName: 'Jordan Casey',
    })
    prismaUserFindUniqueMock.mockResolvedValue(
      buildPrismaUserProfileFixture(
        teen,
        [buildLinkedGuardianRole(guardian, DEFAULT_CONSENT_GRANTED_AT)],
        []
      )
    )

    const response = await request(baseUrl())
      .get('/api/v1/user/profile')
      .set(createHeaders(teen.id, 'teen'))

    expect(response.status).toBe(200)
    const body = userProfileResponseSchema.parse(response.body)
    expect(body.user.id).toBe(teen.id)
    expect(body.linkedGuardians).toHaveLength(1)
    expect(body.linkedGuardians[0]).toEqual(
      buildLinkedGuardianResponse(guardian, DEFAULT_CONSENT_GRANTED_AT)
    )
  })

  // TEA sign-off N-4: while guardian consent is off the profile lists no guardian links.
  it('validates the authenticated profile route with no guardian links under policy off', async () => {
    vi.stubEnv('GUARDIAN_CONSENT_POLICY', 'off')
    const teen = createTeenProfileFixture()
    prismaUserFindUniqueMock.mockResolvedValue(
      buildPrismaUserProfileFixture(teen, [], [])
    )

    const response = await request(baseUrl())
      .get('/api/v1/user/profile')
      .set(createHeaders(teen.id, 'teen'))

    expect(response.status).toBe(200)
    const body = userProfileResponseSchema.parse(response.body)
    expect(body.user.id).toBe(teen.id)
    expect(body.linkedGuardians).toEqual([])
    expect(body.linkedTeens).toEqual([])
  })

  it('validates missing profiles against the shared not-found schema', async () => {
    prismaUserFindUniqueMock.mockResolvedValue(null)

    const response = await request(baseUrl())
      .get('/api/v1/user/profile')
      .set(createHeaders('missing-user', 'guardian'))

    expect(response.status).toBe(404)
    notFoundHttpErrorSchema.parse(response.body)
  })
})
