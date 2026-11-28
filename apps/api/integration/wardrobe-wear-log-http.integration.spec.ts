// Learning path Step 88: Wear log.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-88-wear-log
// Test design: _bmad-output/test-artifacts/test-design-7-31-wear-log.md.
import 'reflect-metadata'
import { randomUUID } from 'node:crypto'
import { type INestApplication } from '@nestjs/common'
import { Test } from '@nestjs/testing'
import { PrismaClient } from '@prisma/client'
import request from 'supertest'
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { wearLogResponseSchema } from '@couture/api-client/contracts/http'
import { AccessTokenIdentityService } from '../src/modules/auth/access-token-identity.service.js'
import { GuardianConsentStateService } from '../src/modules/auth/guardian-consent-state.service.js'
import { WardrobeSavedLookService } from '../src/modules/wardrobe/wardrobe-saved-look.service.js'
import { WardrobeWearLogController } from '../src/modules/wardrobe/wardrobe-wear-log.controller.js'
import { WardrobeWearLogService } from '../src/modules/wardrobe/wardrobe-wear-log.service.js'
import { birthdateForAge } from '../src/testing/birthdate.js'
import { listenHttpApp } from '../src/testing/loopback-http-app.js'
import { isolatedCommunityDatabase } from './helpers/isolated-community-database.js'
import { withPrivacyGuards } from './helpers/privacy-guards.js'

const PATH = '/api/v1/wardrobe/wear-log'
const TIME_ZONE = 'America/Chicago'
const CATALOG_SHOES = {
  slotIndex: 2,
  category: 'shoes',
  kind: 'catalog',
  itemId: 'sample:g:loafers',
} as const

const database = isolatedCommunityDatabase()
const prisma = new PrismaClient({ datasourceUrl: database.url })
const BEFORE_MIDNIGHT = new Date('2026-11-21T05:59:59.000Z')
const AFTER_MIDNIGHT = new Date('2026-11-21T06:00:01.000Z')
let api: ReturnType<typeof request>
let app: INestApplication | undefined

beforeAll(async () => {
  await database.migrate()
  const consent = new GuardianConsentStateService(prisma)
  const savedLooks = new WardrobeSavedLookService(
    prisma,
    { signReadUrl: vi.fn() } as never,
    consent
  )
  const module = await Test.createTestingModule({
    controllers: [WardrobeWearLogController],
    providers: [
      { provide: GuardianConsentStateService, useValue: consent },
      {
        provide: AccessTokenIdentityService,
        useValue: new AccessTokenIdentityService(prisma),
      },
      {
        provide: WardrobeWearLogService,
        useValue: new WardrobeWearLogService(prisma, savedLooks, consent),
      },
    ],
  }).compile()
  app = module.createNestApplication()
  app.useLogger(false)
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

type Member = { userId: string; bearer: string }

async function createMember(role: 'guardian' | 'teen' = 'guardian'): Promise<Member> {
  const user = await prisma.user.create({
    data: {
      email: `wear-log-${randomUUID()}@synthetic.test`,
      profile: {
        create: {
          birthdate: birthdateForAge(role === 'teen' ? 14 : 30),
          preferences: {
            compliance:
              role === 'teen'
                ? {
                    accountStatus: 'pending_guardian_consent',
                    guardianConsentRequired: true,
                  }
                : { accountStatus: 'active' },
          },
        },
      },
    },
  })
  return { userId: user.id, bearer: `Bearer test-token:${role}:${user.id}` }
}

function wearRequest(
  member: Member,
  method: 'POST' | 'PUT',
  suffix: string,
  body: object
) {
  return (method === 'POST' ? api.post(`${PATH}${suffix}`) : api.put(PATH))
    .set('Authorization', member.bearer)
    .send(body)
}

async function seedReadyGarment(owner: Member, category: 'top' | 'bottom') {
  const { id } = await prisma.garmentItem.create({
    data: {
      id: randomUUID(),
      user_id: owner.userId,
      category,
      material: 'cotton',
      comfort_range: 'mild',
      upload_status: 'ready',
      tags_confirmed_at: new Date(),
      committed_at: new Date(),
    },
    select: { id: true },
  })
  return id
}

it('[P0] [7.31-DAY/PRIVATE] concurrent Today and saved writes dedupe each piece and undo only their own contribution', async () => {
  const owner = await createMember()
  const other = await createMember()
  await withPrivacyGuards(prisma, { members: [owner.userId] }, (tx) =>
    tx.notificationPreference.create({
      data: { user_id: owner.userId, timezone: TIME_ZONE, timezone_configured: true },
    })
  )
  const topId = await seedReadyGarment(owner, 'top')
  const bottomId = await seedReadyGarment(owner, 'bottom')
  const otherTopId = await seedReadyGarment(other, 'top')
  const top = { slotIndex: 0, kind: 'garment', category: 'top', itemId: topId }
  const bottom = { slotIndex: 1, kind: 'garment', category: 'bottom', itemId: bottomId }
  const savedLook = await prisma.savedLook.create({
    data: {
      user_id: owner.userId,
      source: 'style_piece',
      look_id: 'test-overlap',
      weather: 'mild-dry',
      anchor_garment_id: topId,
      anchor_snapshot: { garmentId: topId, category: 'top', comfortRange: 'mild' },
      composition: [top, { ...CATALOG_SHOES, slotIndex: 1 }],
      swaps: {},
    },
    select: { id: true },
  })
  const today = {
    kind: 'today',
    outfitId: 'wear-api-morning',
    weather: 'clear',
    title: 'Morning look',
    composition: [top, bottom, CATALOG_SHOES],
  } as const
  const saved = { kind: 'saved-look', savedLookId: savedLook.id } as const
  const timeZone = 'Asia/Tokyo'

  const status = async (selection: unknown) => {
    const response = await wearRequest(owner, 'POST', '/status', { selection, timeZone })
    expect(response.status).toBe(200)
    return wearLogResponseSchema.parse(response.body).data
  }
  const log = async (selection: unknown, wornOn: string) => {
    const response = await wearRequest(owner, 'PUT', '', { selection, timeZone, wornOn })
    expect(response.status).toBe(200)
    return wearLogResponseSchema.parse(response.body).data
  }
  const undo = (selection: unknown, wornOn: string, actionId: string | null) =>
    wearRequest(owner, 'POST', '/undo', { selection, timeZone, wornOn, actionId })
  const rows = () =>
    prisma.wearLog.findMany({
      where: { user_id: { in: [owner.userId, other.userId] } },
      orderBy: [{ worn_on: 'asc' }, { garment_id: 'asc' }],
      select: { user_id: true, garment_id: true, worn_on: true },
    })

  const initialToday = await status(today)
  const { wornOn } = initialToday
  expect(wornOn).toBe('2026-11-20')
  const date = new Date(`${wornOn}T00:00:00.000Z`)
  const yesterday = new Date(date.getTime() - 86_400_000)
  expect(initialToday).toEqual({
    wornOn,
    logged: false,
    savedLookId: null,
    actionId: null,
  })
  expect(await status(saved)).toMatchObject({ wornOn, logged: false })

  const foreignToday = {
    ...today,
    composition: [{ ...top, itemId: otherTopId }, bottom, CATALOG_SHOES],
  }
  expect(
    (
      await wearRequest(owner, 'PUT', '', {
        selection: foreignToday,
        timeZone: TIME_ZONE,
        wornOn,
      })
    ).status
  ).toBe(404)
  expect(
    (
      await wearRequest(other, 'POST', '/status', {
        selection: saved,
        timeZone: TIME_ZONE,
      })
    ).status
  ).toBe(404)
  expect(await rows()).toEqual([])

  const stale = await wearRequest(owner, 'PUT', '', {
    selection: today,
    timeZone: TIME_ZONE,
    wornOn: yesterday.toISOString().slice(0, 10),
  })
  expect(stale.status).toBe(409)

  const [todayAction, duplicateToday, savedAction] = await Promise.all([
    log(today, wornOn),
    log(today, wornOn),
    log(saved, wornOn),
  ])
  expect(duplicateToday).toEqual(todayAction)
  expect(todayAction).toMatchObject({
    wornOn,
    logged: true,
  })
  expect(todayAction.savedLookId).toBeTruthy()
  expect(todayAction.actionId).toBeTruthy()
  expect(savedAction).toMatchObject({
    wornOn,
    logged: true,
    savedLookId: savedLook.id,
  })
  expect(savedAction.actionId).toBeTruthy()
  expect(savedAction.actionId).not.toBe(todayAction.actionId)
  expect(await status(today)).toEqual(todayAction)
  expect(await status({ ...today, outfitId: 'wear-api-refreshed' })).toEqual(todayAction)
  await prisma.garmentItem.update({ where: { id: topId }, data: { category: 'shoes' } })
  expect(await status(today)).toEqual(todayAction)
  expect(await log(today, wornOn)).toEqual(todayAction)
  await prisma.garmentItem.update({ where: { id: topId }, data: { category: 'top' } })
  expect(await log(saved, wornOn)).toEqual(savedAction)
  expect(
    await status({ kind: 'saved-look', savedLookId: todayAction.savedLookId })
  ).toEqual(todayAction)
  expect(await rows()).toEqual(
    [topId, bottomId].sort().map((garmentId) => ({
      user_id: owner.userId,
      garment_id: garmentId,
      worn_on: date,
    }))
  )

  const catalogOnly = {
    ...today,
    outfitId: 'wear-api-catalog',
    composition: [{ ...CATALOG_SHOES, slotIndex: 0 }],
  }
  expect(await log(catalogOnly, wornOn)).toMatchObject({ logged: true })
  expect(await rows()).toHaveLength(2)

  const undoToday = await undo(
    { kind: 'saved-look', savedLookId: todayAction.savedLookId },
    wornOn,
    todayAction.actionId
  )
  expect(undoToday.status).toBe(200)
  const snapshot = await prisma.savedLook.findUniqueOrThrow({
    where: { id: todayAction.savedLookId! },
    select: { deleted_at: true },
  })
  expect(snapshot.deleted_at).toBeInstanceOf(Date)
  expect(wearLogResponseSchema.parse(undoToday.body).data).toEqual(initialToday)
  expect(await status(saved)).toEqual(savedAction)
  expect(await rows()).toEqual([
    { user_id: owner.userId, garment_id: topId, worn_on: date },
  ])

  const relog = await log(today, wornOn)
  expect(relog.actionId).not.toBe(todayAction.actionId)
  expect((await undo(today, wornOn, todayAction.actionId)).status).toBe(409)
  expect(await status(today)).toEqual(relog)

  expect((await undo(saved, wornOn, savedAction.actionId)).status).toBe(200)
  expect(await status(saved)).toMatchObject({ wornOn, logged: false })
  expect(await rows()).toHaveLength(2)
  expect(
    await prisma.savedLook.findUnique({
      where: { id: savedLook.id },
      select: { deleted_at: true },
    })
  ).toEqual({ deleted_at: null })

  vi.setSystemTime(AFTER_MIDNIGHT)
  const nextDay = await status(today)
  expect(nextDay).toEqual({
    wornOn: '2026-11-21',
    logged: false,
    actionId: null,
    savedLookId: null,
  })
  expect((await undo(today, wornOn, relog.actionId)).status).toBe(409)
  const newAction = await log(today, nextDay.wornOn)
  expect(newAction.actionId).not.toBe(relog.actionId)
  expect((await rows()).map(({ worn_on }) => worn_on.toISOString().slice(0, 10))).toEqual(
    ['2026-11-20', '2026-11-20', '2026-11-21', '2026-11-21']
  )
  expect((await undo(today, nextDay.wornOn, newAction.actionId)).status).toBe(200)
  expect((await rows()).map(({ worn_on }) => worn_on)).toEqual([date, date])
})

it('[P0] [7.31-PRIVATE] pending teens can log a catalog look with zero wear rows, and owned looks require consent', async () => {
  const teen = await createMember('teen')
  const garment = await seedReadyGarment(teen, 'top')
  const catalog = {
    selection: {
      kind: 'today',
      outfitId: 'teen-catalog',
      weather: 'clear',
      title: 'Catalog wear',
      composition: [{ ...CATALOG_SHOES, slotIndex: 0 }],
    },
    timeZone: TIME_ZONE,
  }
  const owned = {
    ...catalog,
    selection: {
      ...catalog.selection,
      outfitId: 'teen-owned',
      composition: [{ slotIndex: 0, category: 'top', kind: 'garment', itemId: garment }],
    },
  }
  expect((await api.post(`${PATH}/status`).send(catalog)).status).toBe(401)
  expect(
    (await wearRequest(teen, 'POST', '/status', { ...catalog, timeZone: 'Mars' })).status
  ).toBe(400)
  expect((await wearRequest(teen, 'POST', '/status', owned)).status).toBe(403)
  const status = await wearRequest(teen, 'POST', '/status', catalog)
  expect(status.status).toBe(200)
  const { wornOn } = wearLogResponseSchema.parse(status.body).data
  expect((await wearRequest(teen, 'PUT', '', { ...owned, wornOn })).status).toBe(403)
  const receipt = await wearRequest(teen, 'PUT', '', { ...catalog, wornOn })
  expect(receipt.status).toBe(200)
  const action = wearLogResponseSchema.parse(receipt.body).data
  expect(action).toMatchObject({
    logged: true,
    wornOn,
  })
  expect(action.savedLookId).toBeTruthy()
  expect(await prisma.wearLog.count({ where: { user_id: teen.userId } })).toBe(0)
  await prisma.userProfile.update({
    where: { user_id: teen.userId },
    data: {
      preferences: { compliance: { accountStatus: 'active' } },
    },
  })
  const ownedInput = { ...owned, wornOn }
  const ownedReceipt = await wearRequest(teen, 'PUT', '', ownedInput)
  expect(ownedReceipt.status).toBe(200)
  const { actionId } = wearLogResponseSchema.parse(ownedReceipt.body).data
  await prisma.userProfile.update({
    where: { user_id: teen.userId },
    data: {
      preferences: {
        compliance: {
          accountStatus: 'pending_guardian_consent',
          guardianConsentRequired: true,
        },
      },
    },
  })
  expect(
    (await wearRequest(teen, 'POST', '/undo', { ...ownedInput, actionId })).status
  ).toBe(403)
  expect(await prisma.wearLog.count({ where: { user_id: teen.userId } })).toBe(1)
})

it('[P0] reads wear status for a saved look with a missing piece and refuses new wear', async () => {
  const owner = await createMember()
  const garmentId = await seedReadyGarment(owner, 'top')
  const slot = { slotIndex: 0, category: 'top', kind: 'garment', itemId: garmentId }
  const { id } = await prisma.savedLook.create({
    data: {
      user_id: owner.userId,
      source: 'home_sample',
      look_id: 'saved-mixed',
      weather: 'clear',
      composition: [slot],
      swaps: {},
    },
  })
  const catalog = { ...CATALOG_SHOES, slotIndex: 0, itemId: 'sample:g:unknown' }
  const today = {
    kind: 'today',
    outfitId: 'invalid-selection',
    title: 'Morning look',
    weather: 'clear',
  }
  const base = { timeZone: TIME_ZONE, wornOn: '2026-11-20' }
  const invalidCatalog = { ...base, selection: { ...today, composition: [catalog] } }
  const incorrectCategory = {
    ...base,
    selection: { ...today, composition: [{ ...slot, category: 'bottom' }] },
  }
  expect((await wearRequest(owner, 'PUT', '', invalidCatalog)).status).toBe(400)
  expect((await wearRequest(owner, 'PUT', '', incorrectCategory)).status).toBe(404)

  await prisma.garmentItem.update({
    where: { id: garmentId },
    data: { deletion_requested_at: new Date() },
  })
  const input = {
    timeZone: TIME_ZONE,
    selection: { kind: 'saved-look', savedLookId: id },
  }
  const status = await wearRequest(owner, 'POST', '/status', input)
  expect(status.status).toBe(200)
  expect(wearLogResponseSchema.parse(status.body).data).toEqual({
    wornOn: base.wornOn,
    logged: false,
    savedLookId: id,
    actionId: null,
  })
  expect(
    (await wearRequest(owner, 'PUT', '', { ...input, wornOn: base.wornOn })).status
  ).toBe(404)
  expect(await prisma.wearLog.count({ where: { user_id: owner.userId } })).toBe(0)
})

it('[P1] [7.31-DAY] falls back from an unconfigured preference to the saved location, then the device zone', async () => {
  const member = await createMember()
  await withPrivacyGuards(prisma, { members: [member.userId] }, (tx) =>
    tx.notificationPreference.create({
      data: {
        user_id: member.userId,
        timezone: 'Asia/Tokyo',
        timezone_configured: false,
      },
    })
  )
  const location = await prisma.savedLocation.create({
    data: {
      user_id: member.userId,
      label: 'Chicago',
      location_key: 'chicago',
      latitude: 41.88,
      longitude: -87.63,
      timezone: TIME_ZONE,
      is_primary: true,
    },
  })
  const input = {
    selection: {
      kind: 'today',
      outfitId: 'catalog',
      weather: 'clear',
      title: 'Catalog wear',
      composition: [{ ...CATALOG_SHOES, slotIndex: 0 }],
    },
    timeZone: 'UTC',
  }
  const readDate = async () => {
    const response = await wearRequest(member, 'POST', '/status', input)
    expect(response.status).toBe(200)
    return wearLogResponseSchema.parse(response.body).data.wornOn
  }
  expect(await readDate()).toBe('2026-11-20')
  await prisma.savedLocation.delete({ where: { id: location.id } })
  expect(await readDate()).toBe('2026-11-21')
})
