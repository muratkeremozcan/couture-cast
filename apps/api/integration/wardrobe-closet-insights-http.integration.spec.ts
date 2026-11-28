// Learning path Step 89: Closet insights.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-89-closet-insights
// Test design: _bmad-output/test-artifacts/test-design-7-32-closet-insights.md.
import 'reflect-metadata'
import { type INestApplication } from '@nestjs/common'
import { Test } from '@nestjs/testing'
import { PrismaClient, type Prisma } from '@prisma/client'
import request from 'supertest'
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import {
  closetInsightsResponseSchema,
  wearLogResponseSchema,
} from '@couture/api-client/contracts/http'
import { bindRequestContext } from '../src/logger/request-context.js'
import { AccessTokenIdentityService } from '../src/modules/auth/access-token-identity.service.js'
import { GuardianConsentStateService } from '../src/modules/auth/guardian-consent-state.service.js'
import { WardrobeClosetInsightsController } from '../src/modules/wardrobe/wardrobe-closet-insights.controller.js'
import { WardrobeClosetInsightsService } from '../src/modules/wardrobe/wardrobe-closet-insights.service.js'
import { WardrobeSavedLookService } from '../src/modules/wardrobe/wardrobe-saved-look.service.js'
import { WardrobeWearLogController } from '../src/modules/wardrobe/wardrobe-wear-log.controller.js'
import { WardrobeWearLogService } from '../src/modules/wardrobe/wardrobe-wear-log.service.js'
import { birthdateForAge } from '../src/testing/birthdate.js'
import { listenHttpApp } from '../src/testing/loopback-http-app.js'
import { isolatedCommunityDatabase } from './helpers/isolated-community-database.js'
import { withPrivacyGuards } from './helpers/privacy-guards.js'

const INSIGHTS = '/api/v1/wardrobe/closet-insights'
const WEAR_LOG = '/api/v1/wardrobe/wear-log'
const BEFORE_MIDNIGHT = new Date('2026-11-28T05:59:59.000Z')
const AFTER_MIDNIGHT = new Date('2026-11-28T06:00:01.000Z')
const DEVICE_ZONE = 'Asia/Tokyo'

const database = isolatedCommunityDatabase()
const prisma = new PrismaClient({ datasourceUrl: database.url })
let app: INestApplication | undefined
let api: ReturnType<typeof request>

beforeAll(async () => {
  await database.migrate()
  const consent = new GuardianConsentStateService(prisma)
  const savedLooks = new WardrobeSavedLookService(
    prisma,
    { signReadUrl: vi.fn() } as never,
    consent
  )
  const module = await Test.createTestingModule({
    controllers: [WardrobeClosetInsightsController, WardrobeWearLogController],
    providers: [
      { provide: PrismaClient, useValue: prisma },
      { provide: GuardianConsentStateService, useValue: consent },
      {
        provide: AccessTokenIdentityService,
        useValue: new AccessTokenIdentityService(prisma),
      },
      {
        provide: WardrobeWearLogService,
        useValue: new WardrobeWearLogService(prisma, savedLooks, consent),
      },
      WardrobeClosetInsightsService,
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
  vi.setSystemTime(BEFORE_MIDNIGHT)
})

afterEach(() => {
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

type Member = { id: string; bearer: string }

async function member(
  name: string,
  role: 'guardian' | 'teen' = 'guardian',
  accountStatus = role === 'teen' ? 'pending_guardian_consent' : 'active'
): Promise<Member> {
  const { id } = await prisma.user.create({
    data: {
      email: `closet-insights-${name}@synthetic.test`,
      profile: {
        create: {
          birthdate: birthdateForAge(role === 'teen' ? 14 : 30),
          preferences: {
            compliance: {
              accountStatus,
              guardianConsentRequired: accountStatus === 'pending_guardian_consent',
            },
          },
        },
      },
    },
  })
  return { id, bearer: `Bearer test-token:${role}:${id}` }
}

async function garment(
  owner: Member,
  id: string,
  state: Pick<
    Prisma.GarmentItemCreateManyInput,
    'category' | 'upload_status' | 'retention_status' | 'deletion_requested_at'
  > = {}
) {
  await prisma.garmentItem.create({
    data: {
      id,
      user_id: owner.id,
      category: 'top',
      material: 'cotton',
      comfort_range: 'mild',
      upload_status: 'ready',
      tags_confirmed_at: new Date(),
      committed_at: new Date(),
      ...state,
    },
  })
}

const read = (owner: Member, timeZone = DEVICE_ZONE) =>
  api.get(INSIGHTS).query({ timeZone }).set('Authorization', owner.bearer)

const wearRow = (owner: Member, garmentId: string, day: string) => ({
  user_id: owner.id,
  garment_id: garmentId,
  worn_on: new Date(`${day}T00:00:00.000Z`),
})

it('[P0] [7.32-WINDOW] counts distinct active garments on the 30 member-local dates', async () => {
  const owner = await member('window')
  await withPrivacyGuards(prisma, { members: [owner.id] }, (tx) =>
    tx.notificationPreference.create({
      data: { user_id: owner.id, timezone: 'America/Chicago', timezone_configured: true },
    })
  )
  const first = 'window-b-often'
  const second = 'window-a-worn-once'
  const future = 'window-c-future'
  const old = 'window-d-too-old'
  const never = 'window-e-never'
  const removed = 'window-requested-delete'
  const held = 'window-legal-hold'
  for (const id of [first, second, future, old, never]) await garment(owner, id)
  await garment(owner, removed, { deletion_requested_at: BEFORE_MIDNIGHT })
  await garment(owner, held, { retention_status: 'legal_hold' })
  await garment(owner, 'window-unready', { upload_status: 'awaiting_tags' })
  await prisma.wearLog.createMany({
    data: [
      wearRow(owner, first, '2026-10-29'),
      wearRow(owner, first, '2026-11-27'),
      wearRow(owner, second, '2026-11-27'),
      wearRow(owner, future, '2026-11-28'),
      wearRow(owner, old, '2026-10-28'),
      wearRow(owner, removed, '2026-11-27'),
      wearRow(owner, held, '2026-11-27'),
    ],
  })

  const before = await read(owner).expect(200)
  const original = closetInsightsResponseSchema.parse(before.body).data
  expect(original).toMatchObject({
    activeGarmentCount: 5,
    wornGarmentCount: 2,
    usagePercent: 40,
  })
  expect(
    original.mostWorn.map(({ garmentId, wearCount }) => [garmentId, wearCount])
  ).toEqual([
    [first, 2],
    [second, 1],
  ])
  expect(original.notWorn.map(({ garmentId }) => garmentId)).toEqual([future, old, never])
  expect(before.body).toEqual({ data: original })

  vi.setSystemTime(AFTER_MIDNIGHT)
  const after = await read(owner).expect(200)
  const updated = closetInsightsResponseSchema.parse(after.body).data
  expect(updated).toMatchObject({
    activeGarmentCount: 5,
    wornGarmentCount: 3,
    usagePercent: 60,
  })
  expect(
    updated.mostWorn.map(({ garmentId, wearCount }) => [garmentId, wearCount])
  ).toEqual([
    [second, 1],
    [first, 1],
    [future, 1],
  ])
  expect(updated.notWorn.map(({ garmentId }) => garmentId)).toEqual([old, never])
})

it('[P0] [7.32-PRIVATE] scopes history to the signed-in member and distinguishes an empty closet', async () => {
  const populated = await member('populated')
  const empty = await member('empty')
  const pending = await member('guardian-pending', 'teen')
  const privateGarment = 'owner-only-top'
  const otherWorn = 'other-owned-top'
  const untagged = 'untagged-legacy-item'
  await garment(populated, privateGarment)
  await garment(populated, otherWorn)
  await garment(populated, untagged, { category: null })
  await prisma.wearLog.createMany({
    data: [
      wearRow(populated, privateGarment, '2026-11-28'),
      wearRow(populated, otherWorn, '2026-11-28'),
    ],
  })

  const ownerResponse = await read(populated).expect(200)
  expect(closetInsightsResponseSchema.parse(ownerResponse.body).data).toEqual({
    activeGarmentCount: 3,
    wornGarmentCount: 2,
    usagePercent: 67,
    mostWorn: [
      { garmentId: otherWorn, label: 'Top · Cotton', wearCount: 1 },
      { garmentId: privateGarment, label: 'Top · Cotton', wearCount: 1 },
    ],
    notWorn: [{ garmentId: untagged, label: 'Untagged garment' }],
  })
  const localized = await read(populated).set('Accept-Language', 'de-DE').expect(200)
  expect(closetInsightsResponseSchema.parse(localized.body).data.mostWorn[0]?.label).toBe(
    'Oberteil · Baumwolle'
  )
  const emptyResponse = await read(empty).expect(200)
  expect(emptyResponse.body).toEqual({
    data: {
      activeGarmentCount: 0,
      wornGarmentCount: 0,
      usagePercent: null,
      mostWorn: [],
      notWorn: [],
    },
  })
  await read(pending).expect(403)
  await read(populated, 'Not/AZone').expect(400)
  await api.get(INSIGHTS).set('Authorization', populated.bearer).expect(400)
  await api.get(INSIGHTS).query({ timeZone: DEVICE_ZONE }).expect(401)
})

it('[P0] [7.32-UNDO] reads real wear changes and returns a populated closet to 0% after Undo', async () => {
  const owner = await member('undo')
  const garmentId = 'undo-top'
  await garment(owner, garmentId)
  const selection = {
    kind: 'today',
    outfitId: 'insights-test-outfit',
    weather: 'clear',
    title: 'Today look',
    composition: [{ slotIndex: 0, category: 'top', kind: 'garment', itemId: garmentId }],
  }
  const body = { selection, timeZone: DEVICE_ZONE, wornOn: '2026-11-28' }
  const logged = await api
    .put(WEAR_LOG)
    .set('Authorization', owner.bearer)
    .send(body)
    .expect(200)
  const receipt = wearLogResponseSchema.parse(logged.body).data
  expect(receipt.logged).toBe(true)
  expect(receipt.actionId).toBeTruthy()

  const used = await read(owner).expect(200)
  expect(closetInsightsResponseSchema.parse(used.body).data).toMatchObject({
    activeGarmentCount: 1,
    wornGarmentCount: 1,
    usagePercent: 100,
    mostWorn: [{ garmentId, wearCount: 1 }],
    notWorn: [],
  })

  await api
    .post(`${WEAR_LOG}/undo`)
    .set('Authorization', owner.bearer)
    .send({ ...body, actionId: receipt.actionId })
    .expect(200)
  const restored = await read(owner).expect(200)
  expect(closetInsightsResponseSchema.parse(restored.body).data).toEqual({
    activeGarmentCount: 1,
    wornGarmentCount: 0,
    usagePercent: 0,
    mostWorn: [],
    notWorn: [{ garmentId, label: 'Top · Cotton' }],
  })
})

it('[P0] [7.32-PRIVATE] reads a consented teen’s closet and denies the same bearer after revocation', async () => {
  const teen = await member('consented', 'teen', 'active')
  const garmentId = 'consented-teen-top'
  await garment(teen, garmentId)
  const granted = await read(teen)
    .expect(200)
    .expect('Cache-Control', 'private, no-store')
  expect(closetInsightsResponseSchema.parse(granted.body).data.notWorn).toEqual([
    { garmentId, label: 'Top · Cotton' },
  ])

  await withPrivacyGuards(prisma, { members: [teen.id] }, (tx) =>
    tx.userProfile.update({
      where: { user_id: teen.id },
      data: {
        preferences: {
          compliance: {
            accountStatus: 'pending_guardian_consent',
            guardianConsentRequired: true,
            guardianConsentGrantedAt: null,
          },
        },
      },
    })
  )
  const denied = await read(teen).expect(403).expect('Cache-Control', 'private, no-store')
  expect(denied.body).not.toHaveProperty('data')
})

it('[P1] [7.32-WINDOW] uses the primary location when the notification time zone is unconfigured', async () => {
  const owner = await member('primary-location')
  await withPrivacyGuards(prisma, { members: [owner.id] }, (tx) =>
    tx.notificationPreference.create({
      data: { user_id: owner.id, timezone: DEVICE_ZONE, timezone_configured: false },
    })
  )
  await prisma.savedLocation.create({
    data: {
      user_id: owner.id,
      label: 'Chicago',
      location_key: 'chicago',
      latitude: 41.88,
      longitude: -87.63,
      timezone: 'America/Chicago',
      is_primary: true,
    },
  })
  const garmentId = 'primary-location-top'
  await garment(owner, garmentId)
  await prisma.wearLog.create({ data: wearRow(owner, garmentId, '2026-10-29') })

  const response = await read(owner).expect(200)
  expect(closetInsightsResponseSchema.parse(response.body).data).toMatchObject({
    usagePercent: 100,
    mostWorn: [{ garmentId, wearCount: 1 }],
    notWorn: [],
  })
})
