// Learning path Step 90: Trips.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-90-trips
import 'reflect-metadata'
import {
  Module,
  type INestApplication,
  type MiddlewareConsumer,
  type NestModule,
} from '@nestjs/common'
import { Test } from '@nestjs/testing'
import { PrismaClient } from '@prisma/client'
import request, { type Test as HttpRequest } from 'supertest'
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import {
  createPremiumEntitlement,
  createSavedLocation,
  persistPremiumEntitlement,
} from '@couture/testing'
import {
  PREMIUM_PLANNER_DISABLED_MESSAGE,
  PREMIUM_REQUIRED_MESSAGE,
  TRIPS_PATH,
  tripListResponseSchema,
  tripResponseSchema,
} from '@couture/api-client/contracts/http'
import { bindRequestContext } from '../src/logger/request-context.js'
import { AccessTokenIdentityService } from '../src/modules/auth/access-token-identity.service.js'
import { GuardianConsentStateService } from '../src/modules/auth/guardian-consent-state.service.js'
import { CommerceModule } from '../src/modules/commerce/commerce.module.js'
import { PremiumEntitlementService } from '../src/modules/commerce/premium-entitlement.service.js'
import { RevenueCatClient } from '../src/modules/commerce/revenuecat-client.js'
import { StripeBillingClient } from '../src/modules/commerce/stripe-client.js'
import { ComplimentaryAccessService } from '../src/modules/feature-flags/complimentary-access.service.js'
import { FeatureFlagsService } from '../src/modules/feature-flags/feature-flags.service.js'
import { TripsController } from '../src/modules/personalization/trips.controller.js'
import { TripsService } from '../src/modules/personalization/trips.service.js'
import { WeatherQueryService } from '../src/modules/weather/weather-query.service.js'
import { WeatherRepository } from '../src/modules/weather/weather.repository.js'
import { birthdateForAge } from '../src/testing/birthdate.js'
import { listenHttpApp } from '../src/testing/loopback-http-app.js'
import { useGuardianConsentPolicy } from './helpers/guardian-consent-policy.js'
import { isolatedCommunityDatabase } from './helpers/isolated-community-database.js'

const ROUTE = TRIPS_PATH
const START = '2027-03-13'
const FORECAST_DATE = '2027-03-14'
const END = '2027-03-15'
const NOW = new Date('2027-03-13T02:00:00.000Z')
const TIME_ZONE = 'America/Los_Angeles'

const database = isolatedCommunityDatabase()
const prisma = new PrismaClient({ datasourceUrl: database.url })
const flags = { getFeatureFlag: vi.fn() }
const weather = new WeatherQueryService(new WeatherRepository(prisma))
let app: INestApplication | undefined
let api: ReturnType<typeof request>

@Module({})
class TripsHttpModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    CommerceModule.prototype.configure(consumer)
  }
}

useGuardianConsentPolicy('required_13_15')

beforeAll(async () => {
  await database.migrate()
  const module = await Test.createTestingModule({
    imports: [
      {
        module: TripsHttpModule,
        controllers: [TripsController],
        providers: [
          { provide: PrismaClient, useValue: prisma },
          { provide: FeatureFlagsService, useValue: flags },
          {
            provide: ComplimentaryAccessService,
            useValue: { isActive: () => Promise.resolve(false) },
          },
          { provide: RevenueCatClient, useValue: {} },
          { provide: StripeBillingClient, useValue: {} },
          PremiumEntitlementService,
          {
            provide: WeatherQueryService,
            useValue: weather,
          },
          AccessTokenIdentityService,
          GuardianConsentStateService,
          TripsService,
        ],
      },
    ],
  }).compile()
  app = module.createNestApplication()
  app.useLogger(false)
  app.use(bindRequestContext)
  api = request(await listenHttpApp(app))
}, 60_000)

beforeEach(() => {
  vi.stubEnv('TEST_ENV', 'local')
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  flags.getFeatureFlag.mockImplementation((flag: string) =>
    Promise.resolve(flag === 'premium_planner_enabled')
  )
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

afterAll(async () => {
  try {
    await app?.close()
    await prisma.$disconnect()
  } finally {
    await database.drop()
  }
})

async function member(
  name: string,
  {
    entitled = true,
    pending = false,
    teen = pending,
    grace = false,
  }: {
    entitled?: boolean
    pending?: boolean
    teen?: boolean
    grace?: boolean
  } = {}
) {
  const { id } = await prisma.user.create({
    data: {
      email: `trips-${name}@synthetic.test`,
      profile: {
        create: {
          birthdate: birthdateForAge(teen ? 14 : 30),
          preferences: {
            compliance: {
              accountStatus: pending ? 'pending_guardian_consent' : 'active',
              guardianConsentRequired: pending,
            },
          },
        },
      },
    },
  })
  if (entitled) {
    await persistPremiumEntitlement(
      prisma,
      createPremiumEntitlement({
        userId: id,
        status: grace ? 'grace_period' : 'active',
        currentPeriodEnd: new Date(NOW.getTime() + 30 * 86_400_000),
      })
    )
  }
  const location = await createSavedLocation(
    {
      userId: id,
      label: `Destination ${name}`,
      locationKey: `trips-${name}`,
      timezone: TIME_ZONE,
      latitude: 34.05,
      longitude: -118.24,
    },
    { persist: true, prisma }
  )
  return {
    id,
    bearer: `Bearer test-token:${teen ? 'teen' : 'guardian'}:${id}`,
    location,
  }
}

type Member = Awaited<ReturnType<typeof member>>

async function savedLook(owner: Member, lookId: string, deletedAt: Date | null = null) {
  const { id } = await prisma.savedLook.create({
    data: {
      user_id: owner.id,
      source: 'home_sample',
      look_id: lookId,
      title: `Title for ${lookId}`,
      weather: 'mild-dry',
      composition: [
        { slotIndex: 0, kind: 'catalog', category: 'shoes', itemId: 'loafers' },
      ],
      swaps: {},
      deleted_at: deletedAt,
    },
  })
  return id
}

function privateRequest(test: HttpRequest, owner?: Member) {
  if (owner) test.set('Authorization', owner.bearer)
  return test.expect('Cache-Control', 'private, no-store')
}

function createTrip(
  owner: Member,
  startDate = START,
  endDate = END,
  locationId = owner.location.id
) {
  return privateRequest(api.post(ROUTE), owner).send({ locationId, startDate, endDate })
}

function readTrip(owner: Member, tripId: string) {
  return privateRequest(api.get(`${ROUTE}/${tripId}`), owner)
}

function chooseLook(owner: Member, tripId: string, date: string, savedLookId: string) {
  return privateRequest(api.put(`${ROUTE}/${tripId}/days`), owner).send({
    date,
    savedLookId,
  })
}

it('[P0] [7.33-DATES] counts inclusive destination dates across daylight saving', async () => {
  const owner = await member('dates')
  const single = await createTrip(owner, FORECAST_DATE, FORECAST_DATE).expect(201)
  expect(tripResponseSchema.parse(single.body).data.days).toEqual([
    { date: FORECAST_DATE, forecast: null, savedLookId: null },
  ])

  const maximum = await createTrip(owner, START, '2027-03-26').expect(201)
  const { data: trip } = tripResponseSchema.parse(maximum.body)
  expect(trip).toMatchObject({
    destination: { label: owner.location.label, timeZone: TIME_ZONE },
    startDate: START,
    endDate: '2027-03-26',
  })
  expect(trip.days.map(({ date }) => date)).toEqual([
    '2027-03-13',
    '2027-03-14',
    '2027-03-15',
    '2027-03-16',
    '2027-03-17',
    '2027-03-18',
    '2027-03-19',
    '2027-03-20',
    '2027-03-21',
    '2027-03-22',
    '2027-03-23',
    '2027-03-24',
    '2027-03-25',
    '2027-03-26',
  ])
  await createTrip(owner, START, '2027-03-27').expect(400)
  await createTrip(owner, END, START).expect(400)
  await createTrip(owner, '2027-02-29', START).expect(400)
  await createTrip(owner, `${START}T00:00:00Z`, END).expect(400)
})

it('[P0] [7.33-WEATHER] attaches only the exact date from the destination snapshot', async () => {
  const owner = await member('weather')
  await prisma.weatherSnapshot.create({
    data: {
      location: owner.location.label,
      location_key: owner.location.location_key,
      latitude: owner.location.latitude,
      longitude: owner.location.longitude,
      timezone: TIME_ZONE,
      provider: 'openweather',
      provider_updated_at: NOW,
      fetched_at: NOW,
      temperature: 19,
      condition: 'clear',
      daily_summaries: [
        {
          localDate: FORECAST_DATE,
          condition: 'rain',
          temperatureMin: 9,
          temperatureMax: 17,
          precipitationProbability: 0.9,
          precipitationAmount: 5,
          windSpeed: 4,
        },
      ],
    },
  })
  const created = await createTrip(owner).expect(201)
  const { id } = tripResponseSchema.parse(created.body).data
  const response = await readTrip(owner, id).expect(200)
  expect(tripResponseSchema.parse(response.body).data.days).toEqual([
    { date: START, forecast: null, savedLookId: null },
    {
      date: FORECAST_DATE,
      forecast: { condition: 'rain', highC: 17, lowC: 9 },
      savedLookId: null,
    },
    { date: END, forecast: null, savedLookId: null },
  ])

  vi.spyOn(weather, 'getLatestWeather').mockRejectedValueOnce(
    new Error('Weather cache unavailable')
  )
  const fallback = await readTrip(owner, id).expect(200)
  expect(tripResponseSchema.parse(fallback.body).data.days).toEqual([
    { date: START, forecast: null, savedLookId: null },
    { date: FORECAST_DATE, forecast: null, savedLookId: null },
    { date: END, forecast: null, savedLookId: null },
  ])
})

it('[P0] [7.33-SAVE] replaces a day choice and preserves the adjacent choice on reopen', async () => {
  const owner = await member('save')
  const first = await savedLook(owner, 'first-look')
  const second = await savedLook(owner, 'second-look')
  const removed = await savedLook(owner, 'removed-look', NOW)
  const created = await createTrip(owner).expect(201)
  const { id } = tripResponseSchema.parse(created.body).data
  await chooseLook(owner, id, START, first).expect(200)
  await chooseLook(owner, id, FORECAST_DATE, first).expect(200)
  await chooseLook(owner, id, START, second).expect(200)
  await chooseLook(owner, id, '2027-03-16', second).expect(400)
  await chooseLook(owner, id, START, removed).expect(404)
  await chooseLook(owner, id, '2027-02-29', second).expect(400)
  await privateRequest(api.put(`${ROUTE}/${id}/days`), owner)
    .send({ date: START, savedLookId: second, userId: owner.id })
    .expect(400)
  await readTrip(owner, 'x'.repeat(129)).expect(400)
  const reopened = await readTrip(owner, id).expect(200)
  const replayed = await createTrip(owner).expect(201)
  expect(replayed.body).toEqual(reopened.body)
  expect(tripResponseSchema.parse(reopened.body).data.days).toEqual([
    {
      date: START,
      forecast: null,
      savedLookId: second,
      savedLook: { title: 'Title for second-look', lookId: 'second-look' },
    },
    {
      date: FORECAST_DATE,
      forecast: null,
      savedLookId: first,
      savedLook: { title: 'Title for first-look', lookId: 'first-look' },
    },
    { date: END, forecast: null, savedLookId: null },
  ])
  expect(await prisma.tripDaySelection.count({ where: { trip_id: id } })).toBe(2)

  await prisma.savedLook.update({ where: { id: second }, data: { deleted_at: NOW } })
  await prisma.savedLocation.delete({ where: { id: owner.location.id } })
  const { data: afterRemoval } = tripResponseSchema.parse(
    (await readTrip(owner, id).expect(200)).body
  )
  expect(afterRemoval.destination).toEqual({
    label: owner.location.label,
    timeZone: TIME_ZONE,
  })
  expect(afterRemoval.days[0]).toEqual({ date: START, forecast: null, savedLookId: null })
  expect(afterRemoval.days[1]?.savedLookId).toBe(first)
})

it('[P0] [7.33-PRIVATE] lists only the owner trip and refuses foreign locations, trips, and looks', async () => {
  const owner = await member('private-owner')
  const other = await member('private-other')
  const ownerLook = await savedLook(owner, 'owner-look')
  const otherLook = await savedLook(other, 'other-look')
  const created = await createTrip(owner).expect(201)
  const { id } = tripResponseSchema.parse(created.body).data
  const otherTrip = await createTrip(other, END, END).expect(201)
  const list = await privateRequest(api.get(ROUTE), other).expect(200)
  expect(list.body).toEqual({
    data: [
      {
        id: tripResponseSchema.parse(otherTrip.body).data.id,
        destination: { label: other.location.label, timeZone: TIME_ZONE },
        startDate: END,
        endDate: END,
      },
    ],
  })
  const missing = await readTrip(other, 'missing-trip').expect(404)
  const foreign = await readTrip(other, id).expect(404)
  expect(foreign.body).toEqual(missing.body)
  await createTrip(other, START, END, owner.location.id).expect(404)
  await chooseLook(other, id, START, otherLook).expect(404)
  await chooseLook(owner, id, START, otherLook).expect(404)
  await chooseLook(owner, id, START, ownerLook).expect(200)
  const { data: trip } = tripResponseSchema.parse(
    (await readTrip(owner, id).expect(200)).body
  )
  expect(trip.days[0]?.savedLookId).toBe(ownerLook)
})

it('[P0] [7.33-PRIVATE] keeps both trip tables behind the API role', async () => {
  const access = await prisma.$queryRaw<
    {
      name: string
      row_security: boolean
      anon_access: boolean
      member_access: boolean
    }[]
  >`
    SELECT cls.relname AS name, cls.relrowsecurity AS row_security,
      has_table_privilege('anon', cls.oid, 'SELECT, INSERT, UPDATE, DELETE') AS anon_access,
      has_table_privilege('authenticated', cls.oid, 'SELECT, INSERT, UPDATE, DELETE') AS member_access
    FROM pg_class AS cls
    JOIN pg_namespace AS ns ON ns.oid = cls.relnamespace
    WHERE ns.nspname = 'public' AND cls.relname IN ('Trip', 'TripDaySelection')
    ORDER BY cls.relname
  `
  expect(access).toEqual([
    { name: 'Trip', row_security: true, anon_access: false, member_access: false },
    {
      name: 'TripDaySelection',
      row_security: true,
      anon_access: false,
      member_access: false,
    },
  ])
})

it('[7.33-PRIVATE] returns two owner-scoped cursor pages in descending start-date order', async () => {
  const owner = await member('page-owner')
  const other = await member('page-other')
  const ids = Array.from({ length: 27 }, (_, index) => `cursor-trip-${index + 1}`)
  await prisma.trip.createMany({
    data: ids.map((id, index) => {
      const date = new Date(Date.UTC(2027, 3, index + 1))
      return {
        id,
        user_id: owner.id,
        location_key: owner.location.location_key,
        destination_label: owner.location.label,
        time_zone: TIME_ZONE,
        start_date: date,
        end_date: date,
      }
    }),
  })
  await createTrip(other).expect(201)
  const list = () => privateRequest(api.get(ROUTE), owner)
  const first = tripListResponseSchema.parse((await list().expect(200)).body)
  const ordered = ids.toReversed()
  expect(first.data.map(({ id }) => id)).toEqual(ordered.slice(0, 25))
  expect(first.nextCursor).toBe(ordered[24])

  const second = tripListResponseSchema.parse(
    (await list().query({ cursor: first.nextCursor }).expect(200)).body
  )
  expect(second.data.map(({ id }) => id)).toEqual(ordered.slice(25))
  expect(second).not.toHaveProperty('nextCursor')
})

it('[P0] [7.33-GATE] applies session, entitlement, and consent checks to every route', async () => {
  const owner = await member('gate-owner')
  const free = await member('free', { entitled: false })
  const pending = await member('pending', { pending: true })
  const selection = await savedLook(owner, 'gate-owner-look')
  const created = await createTrip(owner).expect(201)
  const { id } = tripResponseSchema.parse(created.body).data
  const cases = [
    { owner: undefined, status: 401, message: 'Missing or invalid bearer token' },
    { owner: free, status: 403, message: PREMIUM_REQUIRED_MESSAGE },
    {
      owner: pending,
      status: 403,
      message: 'Guardian consent required before continuing',
    },
  ]
  for (const access of cases) {
    const requests = [
      api.get(ROUTE),
      api.post(ROUTE).send({
        locationId: access.owner?.location.id ?? owner.location.id,
        startDate: START,
        endDate: END,
      }),
      api.get(`${ROUTE}/${id}`),
      api.put(`${ROUTE}/${id}/days`).send({ date: START, savedLookId: selection }),
    ]
    for (const test of requests) {
      const response = await privateRequest(test, access.owner).expect(access.status)
      expect(response.body).toMatchObject({ message: access.message })
    }
  }
  flags.getFeatureFlag.mockResolvedValue(false)
  for (const test of [
    privateRequest(api.get(ROUTE), owner),
    createTrip(owner),
    readTrip(owner, id),
    chooseLook(owner, id, START, selection),
  ]) {
    const response = await test.expect(503)
    expect(response.body).toMatchObject({ message: PREMIUM_PLANNER_DISABLED_MESSAGE })
  }
})

it('[P0] [7.33-GATE] grants a consented teen in grace period access and revokes it for the same session', async () => {
  const teen = await member('consented-teen', { teen: true, grace: true })
  const look = await savedLook(teen, 'teen-look')
  const created = await createTrip(teen).expect(201)
  const { id } = tripResponseSchema.parse(created.body).data
  await readTrip(teen, id).expect(200)
  await chooseLook(teen, id, START, look).expect(200)

  await prisma.userProfile.update({
    where: { user_id: teen.id },
    data: {
      preferences: {
        compliance: {
          accountStatus: 'pending_guardian_consent',
          guardianConsentRequired: true,
        },
      },
    },
  })
  await privateRequest(api.get(ROUTE), teen).expect(403)
  await readTrip(teen, id).expect(403)
  await chooseLook(teen, id, END, look).expect(403)
  expect(await prisma.tripDaySelection.count({ where: { trip_id: id } })).toBe(1)
})
