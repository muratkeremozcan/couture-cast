// Learning path Step 19: Scenario outfit generator.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-19-scenario-outfit-generator
// Learning path Step 22: Localization infrastructure and quality gates.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-22-localization-infrastructure-and-quality-gates
// Learning path Step 33: Affiliate "Shop this look" CTA.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-33-affiliate-shop-this-look-cta
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-98-keep-weather-in-looks-ideas-without-the-full-ritual
// Story 2.1 Task 5 step 2 owner: integration-test the controller, Redis lifecycle, and DB persistence in `apps/api/src/modules/personalization/ritual.controller.spec.ts`
import 'reflect-metadata'
import { type INestApplication } from '@nestjs/common'
import { Test, type TestingModule } from '@nestjs/testing'
import request from 'supertest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { listenHttpApp, httpTestUrl } from '../../testing/loopback-http-app.js'
import { ritualResponseSchema, type RitualResponse } from '../../contracts/http.js'
import type { AccessTokenIdentityService } from '../auth/access-token-identity.service.js'
import { GuardianConsentStateService } from '../auth/guardian-consent-state.service.js'
import { RequestAuthGuard } from '../auth/security.guards.js'
import { RitualController } from './ritual.controller.js'
import { RitualGarmentPhotoService } from './ritual-garment-photo.service.js'
import { RitualService, RITUAL_REDIS_CLIENT } from './ritual.service.js'
import { AffiliateOfferService } from '../commerce/affiliate-offer.service.js'
import { CommerceRepository } from '../commerce/commerce.repository.js'
import { FeatureFlagsService } from '../feature-flags/feature-flags.service.js'
import { PrismaClient, type OutfitRecommendation, type Prisma } from '@prisma/client'
import {
  WEATHER_CACHED_MESSAGE,
  WEATHER_STALE_MESSAGE,
  WEATHER_UNAVAILABLE_MESSAGE,
  WeatherQueryService,
} from '../weather/weather-query.service.js'
import { LocationPreferencesService } from '../location-preferences/location-preferences.service.js'
import { ANALYTICS_CLIENT } from '../../analytics/analytics.service.js'
import Redis from 'ioredis'

// In-memory store to simulate Redis in testing
const redisStore: Record<string, { val: string; ttl: number; setAt: number }> = {}

vi.mock('ioredis', () => {
  return {
    default: class MockRedis {
      get(key: string) {
        const item = redisStore[key]
        if (!item) return Promise.resolve(null)
        const elapsed = (Date.now() - item.setAt) / 1000
        if (elapsed > item.ttl) {
          delete redisStore[key]
          return Promise.resolve(null)
        }
        return Promise.resolve(item.val)
      }
      set(key: string, value: string, mode?: string, ttl?: number) {
        if (mode !== 'EX' || typeof ttl !== 'number') {
          return Promise.reject(
            new Error('MockRedis.set: mode must be EX and TTL must be specified')
          )
        }
        redisStore[key] = {
          val: value,
          ttl: ttl,
          setAt: Date.now(),
        }
        return Promise.resolve('OK')
      }
      quit() {
        return Promise.resolve('OK')
      }
    },
  }
})

describe('RitualController', () => {
  let app: INestApplication | undefined
  let outfitRecommendationCreateMock: ReturnType<typeof vi.fn>
  let prismaMock: PrismaClient
  const weatherQueryMock = {
    getLatestWeather: vi.fn<WeatherQueryService['getLatestWeather']>(),
  }
  const locationPrefsMock = {
    listLocations: vi.fn<LocationPreferencesService['listLocations']>(),
  }
  const guardianConsentMock = {
    canTeenAccess: vi.fn(),
    canTeenAccessNonUploadSurface: vi.fn(),
  }

  const mockTimezone = 'America/Chicago'
  const mockLocation = {
    id: 'loc-1',
    label: 'Home',
    locationKey: 'chicago-il',
    latitude: 41.878,
    longitude: -87.63,
    timezone: mockTimezone,
    city: 'Chicago',
    region: 'Illinois',
    country: 'US',
    isPrimary: true,
    sortOrder: 0,
    createdAt: '2026-07-16T12:00:00.000Z',
    updatedAt: '2026-07-16T12:00:00.000Z',
  }

  const weatherSnapshotId = 'weather-snap-1'
  const weatherSeededAt = new Date('2026-07-16T12:00:00.000Z')
  const segments = Array.from({ length: 48 }, (_, index) => {
    const date = new Date(weatherSeededAt.getTime() + index * 60 * 60 * 1000)
    const isSpecialEvening = index === 7

    return {
      id: `seg-${index}`,
      weather_snapshot_id: weatherSnapshotId,
      hour_offset: index,
      created_at: weatherSeededAt,
      forecast_at: date,
      temperature: isSpecialEvening ? 18 : 22,
      feels_like: isSpecialEvening ? 17 : 21,
      precipitation_probability: isSpecialEvening ? 0.5 : 0.1,
      precipitation_amount: isSpecialEvening ? 0.8 : 0.0,
      wind_speed: isSpecialEvening ? 6.0 : 2.0,
      wind_gust: null,
      condition: isSpecialEvening ? 'rain' : 'clear',
      provider_weather_code: '1000',
    }
  })

  const weatherSnapshot = {
    id: weatherSnapshotId,
    location: 'Chicago',
    location_key: 'chicago-il',
    latitude: 41.878,
    longitude: -87.63,
    timezone: mockTimezone,
    provider: 'weatherapi',
    provider_updated_at: weatherSeededAt,
    fetched_at: weatherSeededAt,
    created_at: weatherSeededAt,
    temperature: 16,
    condition: 'clear',
    alerts: [],
    daily_summaries: null,
    segments,
  }

  let persistedRecommendations: OutfitRecommendation[] = []

  /**
   * Story 5.1: the commerce dependencies are held here rather than inline in the
   * module so an individual test can switch the feature on. With the flag off,
   * `shopThisLook` is null on every card, which proves the default path but
   * cannot prove the thing decision 5 actually cares about: that a populated
   * block never reaches the Redis payload or the persisted recommendation rows.
   */
  const featureFlagsMock = { getFeatureFlag: vi.fn() }
  const garmentPhotos = { resolve: vi.fn() }
  const commerceRepositoryMock = {
    findAffiliateCtasEnabled: vi.fn(),
    findUserCommerceContext: vi.fn(),
    findGarmentSlots: vi.fn(),
    findBestOffer: vi.fn(),
  }

  beforeEach(async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-07-16T06:00:00.000Z'))

    // Reset explicitly: `vi.restoreAllMocks()` in `afterEach` only restores
    // spies created with `vi.spyOn`, so a bare `vi.fn()` would carry its call
    // history from the previous test into a "was never called" assertion.
    featureFlagsMock.getFeatureFlag.mockReset().mockResolvedValue(false)
    garmentPhotos.resolve.mockReset().mockResolvedValue(new Map())
    commerceRepositoryMock.findAffiliateCtasEnabled.mockReset().mockResolvedValue(null)
    commerceRepositoryMock.findUserCommerceContext
      .mockReset()
      .mockResolvedValue({ birthdate: null, locale: undefined })
    commerceRepositoryMock.findGarmentSlots.mockReset().mockResolvedValue([])
    commerceRepositoryMock.findBestOffer.mockReset().mockResolvedValue(null)

    persistedRecommendations = []
    for (const key of Object.keys(redisStore)) {
      delete redisStore[key]
    }

    outfitRecommendationCreateMock = vi
      .fn()
      .mockImplementation(
        ({
          data,
        }: {
          data:
            | Prisma.OutfitRecommendationCreateInput
            | Prisma.OutfitRecommendationUncheckedCreateInput
        }) => {
          const input = data as {
            scenario: string
            user_id?: string
            user?: { connect?: { id: string } }
            forecast_segment_id?: string | null
            forecast_segment?: { connect?: { id: string } }
            garment_ids?: Prisma.JsonValue
            reasoning_badges?: Prisma.JsonValue
          }
          const scenarioStr = input.scenario
          const newRec: OutfitRecommendation = {
            id: `rec-${scenarioStr}-${Math.random().toString(36).substring(2, 9)}`,
            user_id: input.user_id ?? input.user?.connect?.id ?? '',
            forecast_segment_id:
              input.forecast_segment_id ?? input.forecast_segment?.connect?.id ?? null,
            scenario: scenarioStr,
            garment_ids: input.garment_ids || null,
            reasoning_badges: input.reasoning_badges || null,
            capsule_id: null,
            capsule_revision: 1,
            created_at: new Date(),
            updated_at: new Date(),
          }
          persistedRecommendations.push(newRec)
          return Promise.resolve(newRec)
        }
      )

    prismaMock = {
      comfortPreferences: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'comfort-1',
          user_id: 'user-1',
          runs_cold_warm: 'neutral',
          wind_tolerance: 'medium',
          precip_preparedness: 'medium',
          updated_at: new Date('2026-07-15T12:00:00.000Z'),
        }),
      },
      userProfile: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'profile-1',
          user_id: 'user-1',
          preferences: { locale: 'en-US' },
        }),
      },
      garmentItem: {
        findMany: vi.fn().mockResolvedValue([]),
        findFirst: vi.fn().mockResolvedValue(null),
      },
      outfitRecommendation: {
        findFirst: vi
          .fn()
          .mockImplementation(
            ({ where }: { where: Prisma.OutfitRecommendationFindFirstArgs['where'] }) => {
              if (!where) return Promise.resolve(null)
              const filter = where as {
                user_id?: string
                forecast_segment_id?: string | null
                scenario?: string
              }
              return Promise.resolve(
                persistedRecommendations.find(
                  (r) =>
                    r.user_id === filter.user_id &&
                    r.forecast_segment_id === filter.forecast_segment_id &&
                    r.scenario === filter.scenario
                ) || null
              )
            }
          ),
        create: outfitRecommendationCreateMock,
      },
    } as unknown as PrismaClient

    weatherQueryMock.getLatestWeather.mockReset().mockResolvedValue({
      status: 'fresh',
      data: weatherSnapshot,
    })
    locationPrefsMock.listLocations.mockReset().mockResolvedValue([mockLocation])
    guardianConsentMock.canTeenAccess.mockReset().mockResolvedValue(false)
    guardianConsentMock.canTeenAccessNonUploadSurface.mockReset().mockResolvedValue(true)

    const accessTokenIdentityService = {
      resolveIdentity: vi.fn((token: string) => {
        if (token === 'ritual-token')
          return Promise.resolve({ userId: 'user-1', role: 'guardian' as const })
        if (token === 'pending-teen-token')
          return Promise.resolve({ userId: 'pending-teen', role: 'teen' as const })
        return Promise.reject(new Error('Unknown test access token'))
      }),
    } as unknown as AccessTokenIdentityService

    const moduleFixture: TestingModule = await Test.createTestingModule({
      controllers: [RitualController],
      providers: [
        RitualService,
        {
          provide: PrismaClient,
          useValue: prismaMock,
        },
        {
          provide: WeatherQueryService,
          useValue: weatherQueryMock,
        },
        {
          provide: LocationPreferencesService,
          useValue: locationPrefsMock,
        },
        {
          provide: GuardianConsentStateService,
          useValue: guardianConsentMock,
        },
        {
          provide: RITUAL_REDIS_CLIENT,
          useValue: new Redis(),
        },
        {
          provide: ANALYTICS_CLIENT,
          useValue: { capture: vi.fn() },
        },
        // Story 5.1: RitualController now assembles the commerce block, so this
        // module has to supply the service. The real one is registered rather
        // than a mock: it is the seam these tests should exercise, and its
        // behaviour with the flag off (null for every outfit) is exactly what
        // the eligibility chain produces in this environment, where
        // commerce_affiliate_enabled defaults to false.
        AffiliateOfferService,
        { provide: RitualGarmentPhotoService, useValue: garmentPhotos },
        { provide: CommerceRepository, useValue: commerceRepositoryMock },
        { provide: FeatureFlagsService, useValue: featureFlagsMock },
      ],
    })
      .overrideGuard(RequestAuthGuard)
      .useValue(
        new RequestAuthGuard(
          guardianConsentMock as unknown as GuardianConsentStateService,
          accessTokenIdentityService
        )
      )
      .compile()

    app = moduleFixture.createNestApplication()
    await listenHttpApp(app)
  })

  afterEach(async () => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    if (app) {
      await app.close()
      app = undefined
    }
  })

  const baseUrl = (): string => {
    if (!app) {
      throw new Error('App is not initialized')
    }
    return httpTestUrl(app)
  }

  it('requires authentication to access /api/v1/ritual', async () => {
    const unauthResponse = await request(baseUrl()).get('/api/v1/ritual')
    expect(unauthResponse.status).toBe(401)
  })

  describe('98-API-001 current Ideas forecast', () => {
    const fetchForecast = (token: string) =>
      request(baseUrl())
        .get('/api/v1/ritual/weather')
        .set('authorization', `Bearer ${token}`)

    it.each([
      { status: 'fresh', message: undefined },
      { status: 'cached', message: WEATHER_CACHED_MESSAGE },
      { status: 'stale', message: WEATHER_STALE_MESSAGE },
    ] as const)(
      'matches Ritual current weather for a $status saved-primary forecast',
      async (variant) => {
        locationPrefsMock.listLocations.mockResolvedValue([
          {
            ...mockLocation,
            id: 'not-primary',
            locationKey: 'other-city',
            isPrimary: false,
          },
          mockLocation,
        ])
        weatherQueryMock.getLatestWeather.mockResolvedValue({
          ...variant,
          data: { ...weatherSnapshot, temperature: 12, condition: 'rain' },
        })

        const forecast = await fetchForecast('ritual-token').expect(200)
        expect(forecast.headers['cache-control']).toBe('private, no-store')
        expect(forecast.body).toEqual({
          data: { current: { temperature: 12, condition: 'rain' } },
        })
        expect(locationPrefsMock.listLocations).toHaveBeenCalledExactlyOnceWith('user-1')
        expect(weatherQueryMock.getLatestWeather).toHaveBeenCalledExactlyOnceWith(
          mockLocation.locationKey
        )
        expect(outfitRecommendationCreateMock).not.toHaveBeenCalled()
        expect(garmentPhotos.resolve).not.toHaveBeenCalled()
        expect(Object.keys(redisStore)).toEqual([])

        const full = await request(baseUrl())
          .get('/api/v1/ritual')
          .set('authorization', 'Bearer ritual-token')
          .expect(200)
        expect(forecast.body).toEqual({
          data: { current: ritualResponseSchema.parse(full.body).data.weather.current },
        })
      }
    )

    it('keeps a pending teen on their own first saved location when no place is primary', async () => {
      locationPrefsMock.listLocations.mockImplementation((userId) =>
        Promise.resolve(
          userId === 'pending-teen'
            ? [
                {
                  ...mockLocation,
                  id: 'teen-first',
                  locationKey: 'teen-first-city',
                  isPrimary: false,
                },
                {
                  ...mockLocation,
                  id: 'teen-second',
                  locationKey: 'teen-second-city',
                  isPrimary: false,
                },
              ]
            : [mockLocation]
        )
      )
      await request(baseUrl()).get('/api/v1/ritual/weather').expect(401)
      await fetchForecast('invalid-token').expect(401)
      expect(locationPrefsMock.listLocations).not.toHaveBeenCalled()

      const forecast = await fetchForecast('pending-teen-token')
        .query({ userId: 'user-1', locationId: mockLocation.id })
        .expect(200)
      expect(forecast.body).toEqual({
        data: { current: { temperature: 16, condition: 'clear' } },
      })
      expect(
        guardianConsentMock.canTeenAccessNonUploadSurface
      ).toHaveBeenCalledExactlyOnceWith('pending-teen')
      expect(guardianConsentMock.canTeenAccess).not.toHaveBeenCalled()
      expect(locationPrefsMock.listLocations).toHaveBeenCalledExactlyOnceWith(
        'pending-teen'
      )
      expect(weatherQueryMock.getLatestWeather).toHaveBeenCalledExactlyOnceWith(
        'teen-first-city'
      )
    })

    it('returns no forecast for a member without saved places or without weather', async () => {
      locationPrefsMock.listLocations.mockResolvedValueOnce([])
      const noPlace = await fetchForecast('ritual-token').expect(200)
      expect(noPlace.body).toEqual({ data: { current: null } })
      expect(weatherQueryMock.getLatestWeather).not.toHaveBeenCalled()

      weatherQueryMock.getLatestWeather.mockResolvedValueOnce({
        status: 'unavailable',
        data: null,
        message: WEATHER_UNAVAILABLE_MESSAGE,
      })
      const noWeather = await fetchForecast('ritual-token').expect(200)
      expect(noWeather.body).toEqual({ data: { current: null } })
    })
  })

  it('generates outfit recommendations, persists to DB, and caches in Redis', async () => {
    const response = await request(baseUrl())
      .get('/api/v1/ritual')
      .set({ authorization: 'Bearer ritual-token' })

    expect(response.status).toBe(200)

    const parsed: RitualResponse = ritualResponseSchema.parse(response.body)
    expect(parsed.data.outfits).toHaveLength(3)

    // Explicitly assert on reasoningBadges structure
    for (const outfit of parsed.data.outfits) {
      for (const badge of outfit.reasoningBadges) {
        expect(badge.key).toBeDefined()
        expect(badge.label).toBeDefined()
        expect(Array.isArray(badge.bullets)).toBe(true)
        for (const bullet of badge.bullets) {
          expect(typeof bullet).toBe('string')
        }
      }
    }

    expect(persistedRecommendations).toHaveLength(3)
    expect(outfitRecommendationCreateMock).toHaveBeenCalledTimes(3)

    const cacheKey = 'ritual:user-1:chicago-il:07/16/2026:en-US:any'
    expect(redisStore[cacheKey]).toBeDefined()
    expect(redisStore[cacheKey]?.ttl).toBe(900)

    outfitRecommendationCreateMock.mockClear()
    const cachedResponse = await request(baseUrl())
      .get('/api/v1/ritual')
      .set({ authorization: 'Bearer ritual-token' })

    expect(cachedResponse.status).toBe(200)
    expect(outfitRecommendationCreateMock).not.toHaveBeenCalled()
  })

  it('[7.14-PIC-001/002] adds fresh image access on each cached read and redacts private slots when denied', async () => {
    const fetchRitual = () =>
      request(baseUrl())
        .get('/api/v1/ritual')
        .set({ authorization: 'Bearer ritual-token' })
        .expect(200)

    await fetchRitual()
    const entry = redisStore['ritual:user-1:chicago-il:07/16/2026:en-US:any']!
    const cached = JSON.parse(entry.val) as { data: RitualResponse['data'] }
    const garment = { id: 'member-top', category: 'top' as const }
    cached.data.outfits[0] = {
      ...cached.data.outfits[0]!,
      garmentIds: [garment.id, 'default-shoes'],
      displayGarments: [garment],
    }
    entry.val = JSON.stringify(cached)
    const originalCache = entry.val

    const sign = (version: string) => ({
      url: `https://storage.example.test/top.png?token=${version}`,
      expiresAt: '2026-07-16T06:15:00.000Z',
    })
    garmentPhotos.resolve
      .mockResolvedValueOnce(
        new Map([[garment.id, { ...garment, imageAccess: sign('one') }]])
      )
      .mockResolvedValueOnce(
        new Map([[garment.id, { ...garment, imageAccess: sign('two') }]])
      )
      .mockResolvedValueOnce(null)

    const first = await fetchRitual()
    expect(first.headers['cache-control']).toBe('private, no-store')
    expect(
      ritualResponseSchema.parse(first.body).data.outfits[0]?.displayGarments
    ).toEqual([{ ...garment, imageAccess: sign('one') }])
    const second = await fetchRitual()
    expect(
      ritualResponseSchema.parse(second.body).data.outfits[0]?.displayGarments
    ).toEqual([{ ...garment, imageAccess: sign('two') }])
    const denied = await fetchRitual()
    expect(ritualResponseSchema.parse(denied.body).data.outfits[0]).toMatchObject({
      garmentIds: ['default-top', 'default-shoes'],
      displayGarments: [],
      recommendationActionsAvailable: false,
      shopThisLook: null,
    })
    expect(entry.val).toBe(originalCache)
    expect(outfitRecommendationCreateMock).toHaveBeenCalledTimes(3)
  })

  it('serves shopThisLook without ever writing it into the ritual cache', async () => {
    featureFlagsMock.getFeatureFlag.mockResolvedValue(true)
    commerceRepositoryMock.findBestOffer.mockResolvedValue({
      offer_id: 'offer-1',
      offer_title: 'Merino base layer',
      garment_category: 'top',
      partner_slug: 'sample-partner',
      partner_display_name: 'Sample Partner',
    })

    const response = await request(baseUrl())
      .get('/api/v1/ritual')
      .set({ authorization: 'Bearer ritual-token' })

    expect(response.status).toBe(200)
    const parsed: RitualResponse = ritualResponseSchema.parse(response.body)
    expect(parsed.data.outfits.map((outfit) => outfit.shopThisLook?.offerId)).toEqual([
      'offer-1',
      'offer-1',
      'offer-1',
    ])

    /**
     * Decision 5's whole point. The block is assembled in the controller after
     * `RitualService` has already written its cache, so a later opt-out takes
     * effect on the very next request even while the cached recommendation is
     * still being served. If `shopThisLook` ever appears in either sink, that
     * property is gone and the opt-out silently lags by the cache TTL.
     */
    for (const entry of Object.values(redisStore)) {
      expect(entry.val).not.toContain('shopThisLook')
    }
    for (const call of outfitRecommendationCreateMock.mock.calls) {
      expect(JSON.stringify(call)).not.toContain('shopThisLook')
    }
  })

  it('returns shopThisLook null for every outfit once the user opts out', async () => {
    featureFlagsMock.getFeatureFlag.mockResolvedValue(true)
    commerceRepositoryMock.findAffiliateCtasEnabled.mockResolvedValue(false)
    commerceRepositoryMock.findBestOffer.mockResolvedValue({
      offer_id: 'offer-1',
      offer_title: 'Merino base layer',
      garment_category: 'top',
      partner_slug: 'sample-partner',
      partner_display_name: 'Sample Partner',
    })

    const response = await request(baseUrl())
      .get('/api/v1/ritual')
      .set({ authorization: 'Bearer ritual-token' })

    expect(response.status).toBe(200)
    const parsed: RitualResponse = ritualResponseSchema.parse(response.body)
    expect(parsed.data.outfits.map((outfit) => outfit.shopThisLook)).toEqual([
      null,
      null,
      null,
    ])
    expect(commerceRepositoryMock.findBestOffer).not.toHaveBeenCalled()
  })

  it('uses an explicit locale query and isolates the localized cache entry', async () => {
    const response = await request(baseUrl())
      .get('/api/v1/ritual')
      .query({ locale: 'tr-TR' })
      .set({
        authorization: 'Bearer ritual-token',
        'accept-language': 'fr-FR',
      })

    expect(response.status).toBe(200)
    const parsed = ritualResponseSchema.parse(response.body)
    expect(parsed.data.outfits[0]?.comfortNotes).toContain('Hissedilen sıcaklık')
    expect(redisStore['ritual:user-1:chicago-il:07/16/2026:tr-TR:any']).toBeDefined()
    expect(redisStore['ritual:user-1:chicago-il:07/16/2026:en-US:any']).toBeUndefined()
  })

  it('rejects unsupported explicit locales', async () => {
    const response = await request(baseUrl())
      .get('/api/v1/ritual')
      .query({ locale: 'ja-JP' })
      .set({ authorization: 'Bearer ritual-token' })

    expect(response.status).toBe(400)
  })
})
