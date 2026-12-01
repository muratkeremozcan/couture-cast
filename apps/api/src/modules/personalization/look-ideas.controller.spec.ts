// Learning path Step 80: AI-written look ideas.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-80-ai-written-look-ideas
// Learning path Step 105: AI look ideas on a direct OpenAI provider.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-105-ai-look-ideas-on-a-direct-openai-provider
import 'reflect-metadata'
import { SAMPLE_CATALOG } from '@couture/utils'
import {
  ForbiddenException,
  type ExecutionContext,
  type INestApplication,
} from '@nestjs/common'
import { Test } from '@nestjs/testing'
import request from 'supertest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LookIdeasInput } from '../../contracts/http.js'
import { httpTestUrl, listenHttpApp } from '../../testing/loopback-http-app.js'
import { AccessTokenIdentityService } from '../auth/access-token-identity.service.js'
import { GuardianConsentStateService } from '../auth/guardian-consent-state.service.js'
import { RequestAuthGuard } from '../auth/security.guards.js'
import {
  LOOK_IDEA_BUDGET,
  LOOK_IDEA_DEADLINE_MS,
  type LookIdeaBudget,
} from './look-ideas.budget.js'
import { LookIdeasController } from './look-ideas.controller.js'
import {
  LOOK_IDEA_PROVIDER,
  OpenAILookIdeaProvider,
  type LookIdeaProvider,
} from './look-ideas.provider.js'
import { LookIdeasService } from './look-ideas.service.js'
import { PersonalizationModule } from './personalization.module.js'

const PATH = '/api/v1/personalization/look-ideas'
const OWNER = 'synthetic-lookbook-member'
const HEADERS = { authorization: 'Bearer fixture-token' }
const PROFILE = {
  mood: 'classic',
  palette: 'neutral',
  texture: 'smooth',
  fit: 'fitted',
  avoid: ['leggings'],
} as const
const INPUT = {
  weather: 'warm-dry',
  profile: { ...PROFILE, avoid: [...PROFILE.avoid] },
} satisfies LookIdeasInput

const logs = vi.hoisted(() => ({
  create: vi.fn<(options?: { includeRequestMetadata?: boolean }) => void>(),
  info: vi.fn<(fields: Record<string, unknown>, event: string) => void>(),
  warn: vi.fn(),
  error: vi.fn(),
}))

vi.mock('../../logger/pino.config.js', () => ({
  createBaseLogger: (options?: { includeRequestMetadata?: boolean }) => {
    logs.create(options)
    return { ...logs, child: () => logs }
  },
}))

function ranking(input: Parameters<LookIdeaProvider['generate']>[0]) {
  return [...input.candidates].reverse().map(({ lookId }, index) => ({
    lookId,
    description: [
      'A polished mix for the day.',
      'A simple mix for the day.',
      'A cozy mix for the day.',
    ][index]!,
  }))
}

describe('CC-7.23 look ideas acceptance', () => {
  let app: INestApplication
  let service: LookIdeasService
  const generate = vi.fn<LookIdeaProvider['generate']>()
  const provider = { enabled: true, generate }
  const reserve = vi.fn<LookIdeaBudget['reserve']>()
  const canTeenAccessActiveSurface = vi.fn()

  beforeEach(async () => {
    vi.clearAllMocks()
    provider.enabled = true
    generate
      .mockReset()
      .mockImplementation((input) => Promise.resolve({ ideas: ranking(input) }))
    reserve.mockReset().mockResolvedValue('allowed')
    canTeenAccessActiveSurface.mockReset().mockResolvedValue(true)
    const module = await Test.createTestingModule({
      controllers: [LookIdeasController],
      providers: [
        LookIdeasService,
        { provide: LOOK_IDEA_PROVIDER, useValue: provider },
        { provide: LOOK_IDEA_BUDGET, useValue: { reserve } },
        {
          provide: AccessTokenIdentityService,
          useValue: {
            resolveIdentity: () => Promise.resolve({ userId: OWNER, role: 'teen' }),
          },
        },
        {
          provide: GuardianConsentStateService,
          useValue: {
            canTeenAccess: () => true,
            canTeenAccessNonUploadSurface: () => true,
            canTeenAccessActiveSurface,
          },
        },
      ],
    }).compile()
    service = module.get(LookIdeasService)
    app = module.createNestApplication()
    await listenHttpApp(app)
  })

  afterEach(async () => {
    vi.useRealTimers()
    await app?.close()
  })

  it('returns the provider ranking with private caching and an allowlisted provider input', async () => {
    const response = await request(httpTestUrl(app))
      .post(PATH)
      .set(HEADERS)
      .send(INPUT)
      .expect(200)
      .expect('cache-control', 'private, no-store')

    expect(reserve).toHaveBeenCalledTimes(1)
    const [reservedOwner, deadline] = reserve.mock.calls[0]!
    expect(reservedOwner).toBe(OWNER)
    expect(deadline.at).toBeGreaterThan(0)
    expect(generate).toHaveBeenCalledTimes(1)
    const [providerInput, signal] = generate.mock.calls[0]!
    expect(signal).toBe(deadline.signal)
    expect(signal.aborted).toBe(false)
    const { candidates, ...preferencesAndWeather } = providerInput
    expect(preferencesAndWeather).toStrictEqual(INPUT)
    expect(candidates).toHaveLength(3)
    for (const { lookId, pieces, ...otherFields } of candidates) {
      expect(otherFields).toStrictEqual({})
      expect(SAMPLE_CATALOG.looks.map(({ id }) => id)).toContain(lookId)
      expect(pieces.shoes).toMatch(/^sample:g:/)
      for (const [category, itemId] of Object.entries(pieces)) {
        expect(SAMPLE_CATALOG.garments.find(({ id }) => id === itemId)?.category).toBe(
          category
        )
      }
    }
    expect(response.body).toEqual({ data: ranking(providerInput) })
    expect(logs.create).toHaveBeenCalledWith({
      includeRequestMetadata: false,
      productionLevel: 'info',
    })
    expect(logs.info).toHaveBeenCalledTimes(1)
    const [fields, event] = logs.info.mock.calls[0]!
    expect(event).toBe('look_ideas_generation')
    expect(fields).toStrictEqual({ outcome: 'generated', durationMs: fields.durationMs })
    expect(Number.isFinite(fields.durationMs)).toBe(true)
  })

  it('blocks missing authentication and guardian-pending access before reserving spend', async () => {
    const api = request(httpTestUrl(app))
    await api.post(PATH).send(INPUT).expect(401)
    canTeenAccessActiveSurface.mockResolvedValue(false)
    await api.post(PATH).set(HEADERS).send(INPUT).expect(403)

    expect(canTeenAccessActiveSurface).toHaveBeenCalledExactlyOnceWith(OWNER)
    expect(reserve).not.toHaveBeenCalled()
    expect(generate).not.toHaveBeenCalled()
  })

  it.each([
    { form: 'no URL', url: undefined },
    { form: 'absolute URL', url: new URL(PATH, 'https://fixture.invalid').href },
  ])(
    'requires an active teen account using handler metadata with $form',
    async ({ url }) => {
      canTeenAccessActiveSurface.mockResolvedValue(false)
      const guard = new RequestAuthGuard(
        app.get(GuardianConsentStateService),
        app.get(AccessTokenIdentityService)
      )
      const handler: unknown = Object.getOwnPropertyDescriptor(
        LookIdeasController.prototype,
        'generate'
      )?.value
      const context = {
        getHandler: () => handler,
        getClass: () => LookIdeasController,
        switchToHttp: () => ({
          getRequest: () => ({ url, method: 'POST', headers: HEADERS }),
        }),
      } as unknown as ExecutionContext

      await expect(guard.canActivate(context)).rejects.toBeInstanceOf(ForbiddenException)
      expect(canTeenAccessActiveSurface).toHaveBeenCalledExactlyOnceWith(OWNER)
      expect(reserve).not.toHaveBeenCalled()
    }
  )

  it('returns an unavailable response when active-teen verification fails', async () => {
    canTeenAccessActiveSurface.mockRejectedValueOnce(
      new Error('Synthetic database failure')
    )
    const response = await request(httpTestUrl(app))
      .post(PATH)
      .set(HEADERS)
      .send(INPUT)
      .expect(503)
    expect(response.body).toMatchObject({
      statusCode: 503,
      message: 'Account verification is temporarily unavailable',
    })
    expect(reserve).not.toHaveBeenCalled()
    expect(generate).not.toHaveBeenCalled()
  })

  it.each([
    { ...INPUT, latitude: 10, longitude: 20 },
    { ...INPUT, profile: { ...INPUT.profile, note: 'Free text' } },
    { ...INPUT, profile: { ...INPUT.profile, mood: 'favorite' } },
  ])('rejects out-of-contract input before any provider call (%j)', async (body) => {
    await request(httpTestUrl(app)).post(PATH).set(HEADERS).send(body).expect(400)
    expect(reserve).not.toHaveBeenCalled()
    expect(generate).not.toHaveBeenCalled()
  })

  it.each([
    ['unknown look ID', { lookId: 'sample:l:unknown' }],
    ['unbounded text', { description: 'a'.repeat(500) }],
    ['markup', { description: '<b>A simple mix for the day.</b>' }],
    ['body inference', { description: 'A slimming outfit for your body.' }],
    ['age inference', { description: 'A look for a 14-year-old.' }],
    ['identity inference', { description: 'This outfit reveals your identity.' }],
    [
      'attractiveness inference',
      { description: 'This outfit makes you more attractive.' },
    ],
    ['unsafe suggestion', { description: 'Set your clothes on fire.' }],
    ['unknown field', { itemId: 'sample:g:unknown' }],
  ])('keeps the fallback for %s', async (_case, override) => {
    generate.mockImplementationOnce((input) => {
      const [first, ...rest] = ranking(input)
      return Promise.resolve({ ideas: [{ ...first, ...override }, ...rest] })
    })
    await expect(service.generate(OWNER, INPUT)).resolves.toBeNull()
    expect(generate).toHaveBeenCalledTimes(1)
  })

  it('rejects incomplete and duplicate rankings', async () => {
    generate
      .mockImplementationOnce((input) =>
        Promise.resolve({ ideas: ranking(input).slice(0, 2) })
      )
      .mockImplementationOnce((input) => {
        const [first, second] = ranking(input)
        return Promise.resolve({ ideas: [first, second, first] })
      })
    await expect(service.generate(OWNER, INPUT)).resolves.toBeNull()
    await expect(service.generate(OWNER, INPUT)).resolves.toBeNull()
  })

  it.each(['account_limit', 'spend_limit', 'unavailable'] as const)(
    'keeps the fallback without generation when the budget reports %s',
    async (outcome) => {
      reserve.mockResolvedValueOnce(outcome)
      await expect(service.generate(OWNER, INPUT)).resolves.toBeNull()
      expect(reserve).toHaveBeenCalledTimes(1)
      expect(reserve.mock.calls[0]?.[0]).toBe(OWNER)
      expect(generate).not.toHaveBeenCalled()
    }
  )

  it('leaves the rule-based fallback and reserves no spend when dispatch is disabled', async () => {
    provider.enabled = false

    await expect(service.generate(OWNER, INPUT)).resolves.toBeNull()
    expect(reserve).not.toHaveBeenCalled()
    expect(generate).not.toHaveBeenCalled()
    expect(logs.info.mock.calls[0]?.[0].outcome).toBe('disabled')
  })

  it('aborts a hanging provider at the deadline and answers with a fallback', async () => {
    vi.useFakeTimers()
    generate.mockImplementationOnce(() => new Promise(() => undefined))
    const pending = service.generate(OWNER, INPUT)
    await vi.advanceTimersByTimeAsync(0)
    expect(generate).toHaveBeenCalledTimes(1)
    const [, signal] = generate.mock.calls[0]!
    expect(signal.aborted).toBe(false)

    await vi.advanceTimersByTimeAsync(LOOK_IDEA_DEADLINE_MS)

    await expect(pending).resolves.toBeNull()
    expect(signal.aborted).toBe(true)
  })

  it('keeps the fallback when reserving spend consumes the generation deadline', async () => {
    vi.useFakeTimers()
    const started = performance.now()
    reserve.mockReturnValueOnce(new Promise(() => undefined))
    const pending = service.generate(OWNER, INPUT)
    const deadline = reserve.mock.calls[0]?.[1]
    expect(deadline?.at).toBe(started + LOOK_IDEA_DEADLINE_MS)
    expect(deadline?.signal.aborted).toBe(false)

    await vi.advanceTimersByTimeAsync(LOOK_IDEA_DEADLINE_MS)

    await expect(pending).resolves.toBeNull()
    expect(reserve).toHaveBeenCalledTimes(1)
    expect(deadline?.signal.aborted).toBe(true)
    expect(generate).not.toHaveBeenCalled()
  })

  it('keeps provider error content out of outcome telemetry', async () => {
    generate.mockRejectedValueOnce(new Error('fixture detail for privacy assertion'))
    const response = await request(httpTestUrl(app))
      .post(PATH)
      .set(HEADERS)
      .send(INPUT)
      .expect(200)
    expect(response.body).toEqual({ data: null })
    expect(logs.info).toHaveBeenCalledTimes(1)
    const [fields, event] = logs.info.mock.calls[0]!
    expect(event).toBe('look_ideas_generation')
    expect(fields).toStrictEqual({
      outcome: 'provider_error',
      durationMs: fields.durationMs,
    })
    expect(Number.isFinite(fields.durationMs)).toBe(true)
    expect(logs.warn).not.toHaveBeenCalled()
    expect(logs.error).not.toHaveBeenCalled()
  })

  it('[P0] CC-8.2 keeps a credential inside a provider failure out of logs and the response', async () => {
    const secret = 'fixture-openai-credential-in-error'
    generate.mockRejectedValueOnce(
      Object.assign(new Error(`Incorrect API key provided: ${secret}`), {
        cause: { authorization: `Bearer ${secret}` },
      })
    )

    const response = await request(httpTestUrl(app))
      .post(PATH)
      .set(HEADERS)
      .send(INPUT)
      .expect(200)

    expect(response.text).not.toContain(secret)
    expect(JSON.stringify(response.headers)).not.toContain(secret)
    expect(response.body).toEqual({ data: null })
    const logged = JSON.stringify([
      logs.info.mock.calls,
      logs.warn.mock.calls,
      logs.error.mock.calls,
    ])
    expect(logged).not.toContain(secret)
    expect(logs.info).toHaveBeenCalledWith(
      { outcome: 'provider_error', durationMs: expect.any(Number) as number },
      'look_ideas_generation'
    )
  })

  it('delivers 20 valid fixture generations at a p95 of five seconds or less', async () => {
    const durations: number[] = []
    for (let index = 0; index < 20; index += 1) {
      const started = performance.now()
      const result = await service.generate(OWNER, INPUT)
      durations.push(performance.now() - started)
      expect(result).toHaveLength(3)
    }

    expect(generate).toHaveBeenCalledTimes(20)
    const p95 = durations.sort((a, b) => a - b)[Math.ceil(0.95 * durations.length) - 1]!
    expect(p95).toBeLessThanOrEqual(5_000)
  })
})

describe('CC-8.2 look ideas provider wiring', () => {
  it('[P0] binds LOOK_IDEA_PROVIDER to the direct OpenAI provider', () => {
    const providers = (Reflect.getMetadata('providers', PersonalizationModule) ??
      []) as unknown[]
    const bindings = providers.filter(
      (provider): provider is { provide: unknown; useClass: unknown } =>
        typeof provider === 'object' &&
        provider !== null &&
        (provider as { provide?: unknown }).provide === LOOK_IDEA_PROVIDER
    )

    expect(bindings).toHaveLength(1)
    expect(bindings[0]!.useClass).toBe(OpenAILookIdeaProvider)
  })
})
