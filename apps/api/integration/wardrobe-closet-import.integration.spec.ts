// Learning path Step 128: Review and save imported pieces.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-128-review-and-save-imported-pieces
import 'reflect-metadata'
import { createHash, randomUUID } from 'node:crypto'
import { Test } from '@nestjs/testing'
import { PrismaClient, type Prisma } from '@prisma/client'
import {
  CLOSET_IMPORT_MAX_PHOTO_BYTES,
  closetImportConfirmResponseSchema,
  closetImportReviewResponseSchema,
  closetImportSourcesResponseSchema,
  type ClosetImportReview,
  type ClosetImportSelection,
} from '@couture/api-client/contracts/http'
import sharp from 'sharp'
import request from 'supertest'
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { configureApp, JSON_BODY_LIMIT_BYTES } from '../src/bootstrap/configure-app.js'
import type * as PinoConfig from '../src/logger/pino.config.js'
import { AccessTokenIdentityService } from '../src/modules/auth/access-token-identity.service.js'
import { GuardianConsentStateService } from '../src/modules/auth/guardian-consent-state.service.js'
import { guardCommunitySubject } from '../src/modules/community/community-privacy.js'
import { assertWardrobeParticipationAllowed } from '../src/modules/guardian/guardian-participation.js'
import { GuardianService } from '../src/modules/guardian/guardian.service.js'
import { RitualService } from '../src/modules/personalization/ritual.service.js'
import { TelemetryService } from '../src/modules/telemetry/telemetry.service.js'
import { ClosetImportController } from '../src/modules/wardrobe/closet-import.controller.js'
import { ClosetImportFixtureSource } from '../src/modules/wardrobe/closet-import-fixture.source.js'
import { ClosetImportService } from '../src/modules/wardrobe/closet-import.service.js'
import { FlatLayController } from '../src/modules/wardrobe/flat-lay.controller.js'
import { FlatLayDetector } from '../src/modules/wardrobe/flat-lay-detector.js'
import { FlatLayService } from '../src/modules/wardrobe/flat-lay.service.js'
import { WardrobeProcessingQueue } from '../src/modules/wardrobe/wardrobe-processing.queue.js'
import { PUBLISH_CLAIM_LEASE_MS } from '../src/modules/wardrobe/wardrobe-publication.js'
import { WardrobeRetentionService } from '../src/modules/wardrobe/wardrobe-retention.service.js'
import { SupabaseWardrobeStorageAdapter } from '../src/modules/wardrobe/wardrobe-storage.adapter.js'
import { WardrobeService } from '../src/modules/wardrobe/wardrobe.service.js'
import { listenHttpApp } from '../src/testing/loopback-http-app.js'
import { removeImportedGarments } from '../../../scripts/lib/mobile-e2e-flow-state.mjs'
import { isolatedCommunityDatabase } from './helpers/isolated-community-database.js'

const path = '/api/v1/wardrobe/imports'
const reviewLifetimeMs = 15 * 60_000
const database = isolatedCommunityDatabase()
const prisma = new PrismaClient({ datasources: { db: { url: database.url } } })
const detect = vi.fn()
const objects = new Map<string, Buffer>()
const { logLines } = vi.hoisted(() => ({ logLines: [] as string[] }))
vi.mock('../src/logger/pino.config.js', async (importOriginal) => {
  const actual = await importOriginal<typeof PinoConfig>()
  return {
    ...actual,
    createBaseLogger: (options: Parameters<typeof actual.createBaseLogger>[0] = {}) =>
      actual.createBaseLogger({
        ...options,
        env: { LOG_LEVEL: 'trace' },
        destination: { write: (line: string) => logLines.push(line) },
      }),
  }
})
const publish = (objectPath: string, bytes: Buffer) => {
  objects.set(objectPath, Buffer.from(bytes))
  return Promise.resolve()
}
const storage = {
  createUploadSession: vi.fn(),
  publish: vi.fn(publish),
  remove: vi.fn((objectPaths: string[]) => {
    for (const objectPath of objectPaths) objects.delete(objectPath)
    return Promise.resolve()
  }),
  signReadUrl: vi.fn((objectPath: string) =>
    Promise.resolve(`https://storage.test/${objectPath}`)
  ),
}

type Candidate = ClosetImportReview['candidates'][number]
type Item = ClosetImportSelection['items'][number]

let api: ReturnType<typeof request>
let closeApp: (() => Promise<void>) | undefined
let guardian: GuardianService

async function member(birthdate = '1990-01-01T00:00:00Z', role = 'guardian') {
  const user = await prisma.user.create({
    data: {
      email: `${randomUUID()}@synthetic.test`,
      profile: {
        create: {
          birthdate: new Date(birthdate),
          preferences: { compliance: { accountStatus: 'active' } },
        },
      },
    },
  })
  return { id: user.id, auth: `Bearer test-token:${role}:${user.id}` }
}

/** A 14 year old with one granted guardian consent row, under the policy that requires it. */
async function consentedTeen() {
  vi.stubEnv('GUARDIAN_CONSENT_POLICY', 'required_13_15')
  const born = new Date()
  born.setUTCFullYear(born.getUTCFullYear() - 14)
  // The claim is not evidence of age, so the stored birthdate has to decide.
  const teen = await member(born.toISOString())
  const adult = await member()
  const consent = await prisma.guardianConsent.create({
    data: {
      guardian_id: adult.id,
      teen_id: teen.id,
      status: 'granted',
      consent_level: 'full_access',
    },
  })
  /** Consent rows change only behind the member lock, as GuardianService changes them. */
  const change = (data: Prisma.GuardianConsentUpdateInput) =>
    prisma.$transaction(async (tx) => {
      await guardCommunitySubject(tx, teen.id)
      await tx.guardianConsent.update({ where: { id: consent.id }, data })
    })
  const revoke = () => change({ status: 'revoked', revoked_at: new Date() })
  const grantAgain = () =>
    change({
      status: 'granted',
      revoked_at: null,
      consent_granted_at: new Date(Date.now() + 1000),
    })
  return { ...teen, guardianId: adult.id, revoke, grantAgain }
}

type Teen = Awaited<ReturnType<typeof consentedTeen>>

const sources = (auth: string) => api.get(`${path}/sources`).set('Authorization', auth)
const review = (auth: string) =>
  api.post(`${path}/review`).set('Authorization', auth).send({ sourceId: 'fixture' })
const confirm = (auth: string, items: unknown[]) =>
  api.post(`${path}/confirm`).set('Authorization', auth).send({ items })

async function openDraft(auth: string) {
  const response = await review(auth)
  expect(response.status).toBe(200)
  return closetImportReviewResponseSchema.parse(response.body).candidates
}

const item = ({ id, token, tags }: Candidate, change: Partial<Item> = {}): Item => ({
  id,
  token,
  tags,
  ...change,
})

const results = (response: { status: number; body: unknown }) => {
  expect(response.status).toBe(200)
  return closetImportConfirmResponseSchema.parse(response.body).results
}

const garments = (userId: string) =>
  prisma.garmentItem.findMany({ where: { user_id: userId } })
const committed = async (userId: string) =>
  (await garments(userId)).filter(({ committed_at }) => committed_at !== null)

async function memberPhoto(edge = 320) {
  const bytes = await sharp({
    create: { width: edge, height: edge, channels: 3, background: '#a34b52' },
  })
    .withExif({ IFD0: { Artist: 'synthetic-import-artist' } })
    .jpeg()
    .toBuffer()
  return bytes.toString('base64')
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

const retention = () =>
  new WardrobeRetentionService(prisma, storage as never, {
    invalidateUserCache: vi.fn().mockResolvedValue(true),
  })

/** The refusal under test left no row and no object behind. */
async function expectNothingSaved(...userIds: string[]) {
  for (const userId of userIds) expect(await garments(userId)).toEqual([])
  expect(objects.size).toBe(0)
}

beforeAll(async () => {
  await database.migrate()
  const consent = new GuardianConsentStateService(prisma)
  guardian = new GuardianService({ capture: vi.fn() }, prisma, consent, {
    invalidateUserSessions: vi.fn().mockResolvedValue(undefined),
  } as never)
  const module = await Test.createTestingModule({
    controllers: [ClosetImportController, FlatLayController],
    providers: [
      ClosetImportService,
      ClosetImportFixtureSource,
      FlatLayService,
      WardrobeService,
      { provide: FlatLayDetector, useValue: { detect } },
      { provide: PrismaClient, useValue: prisma },
      { provide: SupabaseWardrobeStorageAdapter, useValue: storage },
      {
        provide: TelemetryService,
        useValue: { captureEvent: vi.fn().mockResolvedValue(undefined) },
      },
      { provide: WardrobeProcessingQueue, useValue: {} },
      {
        provide: RitualService,
        useValue: { invalidateUserCache: vi.fn().mockResolvedValue(true) },
      },
      { provide: GuardianService, useValue: guardian },
      { provide: GuardianConsentStateService, useValue: consent },
      {
        provide: AccessTokenIdentityService,
        useValue: new AccessTokenIdentityService(prisma),
      },
    ],
  }).compile()
  const app = module.createNestApplication({ bodyParser: false })
  app.useLogger(false)
  configureApp(app)
  closeApp = () => app.close()
  api = request(await listenHttpApp(app))
}, 60_000)

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('TEST_ENV', 'local')
  vi.stubEnv('ANALYTICS_ID_SECRET', 'synthetic-closet-import-signing-key')
  vi.stubEnv('CLOSET_IMPORT_FIXTURE', 'true')
  storage.publish.mockImplementation(publish)
  objects.clear()
  logLines.length = 0
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

afterAll(async () => {
  try {
    await closeApp?.()
    await prisma.$disconnect()
  } finally {
    await database.drop()
  }
})

describe('CC-9.2 closet import over HTTP', () => {
  describe('review', () => {
    it('[P0] [9.2-REVIEW] returns the fixture pieces in private without saving anything', async () => {
      const owner = await member()
      const listed = await sources(owner.auth)
      expect(closetImportSourcesResponseSchema.parse(listed.body)).toEqual({
        sources: [{ id: 'fixture', kind: 'receipt' }],
      })
      const response = await review(owner.auth)
      expect(response.status).toBe(200)
      expect(listed.headers['cache-control']).toBe('private, no-store')
      expect(response.headers['cache-control']).toBe('private, no-store')
      const { candidates } = closetImportReviewResponseSchema.parse(response.body)
      expect(candidates.map(({ tags }) => tags.category)).toEqual([
        'top',
        'top',
        'bottom',
        null,
        expect.anything(),
      ])
      expect(candidates.map(({ preview }) => preview !== null)).toEqual([
        true,
        true,
        true,
        true,
        false,
      ])
      expect(candidates.flatMap(({ possibleMatches }) => possibleMatches)).toEqual([])
      await expectNothingSaved(owner.id)
    })

    it('[P0] [9.2-REVIEW] saves only the kept pieces with their final tags', async () => {
      const owner = await member()
      const candidates = await openDraft(owner.auth)
      const [first, , jeans, boots] = candidates as [
        Candidate,
        Candidate,
        Candidate,
        Candidate,
      ]
      const saved = results(
        await confirm(owner.auth, [
          item(first, { tags: { category: 'outerwear', comfortRange: 'mild' } }),
          item(jeans),
          item(boots),
        ])
      )
      expect(saved).toMatchObject([
        {
          id: first.id,
          status: 'saved',
          garment: { category: 'outerwear', status: 'ready' },
        },
        { id: jeans.id, status: 'saved', garment: { category: 'bottom' } },
        {
          id: boots.id,
          status: 'saved',
          garment: { category: null, status: 'awaiting_tags' },
        },
      ])
      expect(await committed(owner.id)).toHaveLength(3)
      expect(objects.size).toBe(3)
    })

    it('[P1] [9.2-NOIMG] needs the member photo for a piece without an image', async () => {
      const owner = await member()
      const candidates = await openDraft(owner.auth)
      const scarf = candidates[4]!
      expect((await confirm(owner.auth, [item(scarf)])).status).toBe(400)
      await expectNothingSaved(owner.id)

      const photo = await memberPhoto()
      const saved = results(await confirm(owner.auth, [item(scarf, { photo })]))
      expect(saved).toMatchObject([{ id: scarf.id, status: 'saved' }])
      const stored = [...objects.values()][0]!
      const metadata = await sharp(stored).metadata()
      expect(metadata.exif).toBeUndefined()
      expect(stored.includes('synthetic-import-artist')).toBe(false)
    })

    it('[P1] [9.2-NOIMG] accepts a full-size photo and refuses a body over the route limit', async () => {
      const owner = await member()
      const scarf = (await openDraft(owner.auth))[4]!
      const pixels = createHash('shake256', { outputLength: 500 * 500 * 3 })
        .update('closet-import-photo')
        .digest()
      const photo = await sharp(pixels, { raw: { width: 500, height: 500, channels: 3 } })
        .jpeg({ quality: 90 })
        .toBuffer()
      expect(photo.length).toBeGreaterThan(JSON_BODY_LIMIT_BYTES)
      expect(photo.length).toBeLessThan(CLOSET_IMPORT_MAX_PHOTO_BYTES)

      const tooLarge = await confirm(owner.auth, [
        item(scarf, { photo: 'A'.repeat(4_300_000) }),
      ])
      expect(tooLarge.status).toBe(413)
      expect(tooLarge.headers['cache-control']).toBe('private, no-store')
      await expectNothingSaved(owner.id)

      const saved = await confirm(owner.auth, [
        item(scarf, { photo: photo.toString('base64') }),
      ])
      expect(results(saved)).toMatchObject([{ status: 'saved' }])
    })

    it('[P1] [9.2-NOIMG] refuses a member photo in place of a source image', async () => {
      const owner = await member()
      const [first] = await openDraft(owner.auth)
      const swapped = await confirm(owner.auth, [
        item(first!, { photo: await memberPhoto() }),
      ])
      expect(swapped.status).toBe(400)
      await expectNothingSaved(owner.id)
    })

    it('[P1] [9.2-NOIMG] accepts another photo after an unusable one', async () => {
      const owner = await member()
      const scarf = (await openDraft(owner.auth))[4]!
      const small = results(
        await confirm(owner.auth, [item(scarf, { photo: await memberPhoto(255) })])
      )
      expect(small).toEqual([
        { id: scarf.id, status: 'failed', code: 'IMPORT_PHOTO_INVALID' },
      ])
      const unreadable = results(
        await confirm(owner.auth, [
          item(scarf, { photo: Buffer.from('synthetic text').toString('base64') }),
        ])
      )
      expect(unreadable).toMatchObject([{ code: 'IMPORT_PHOTO_INVALID' }])
      await expectNothingSaved(owner.id)

      const saved = results(
        await confirm(owner.auth, [item(scarf, { photo: await memberPhoto(256) })])
      )
      expect(saved).toMatchObject([{ status: 'saved' }])
    })

    it('[P1] [9.2-MATCH] shows an owned piece as a match and still saves a second copy', async () => {
      const owner = await member()
      const other = await member()
      const [first] = await openDraft(owner.auth)
      results(await confirm(owner.auth, [item(first!)]))

      const again = await openDraft(owner.auth)
      expect(again[0]!.possibleMatches.map(({ id }) => id)).toContain(first!.id)
      const strangers = await openDraft(other.auth)
      expect(strangers.flatMap(({ possibleMatches }) => possibleMatches)).toEqual([])

      const second = results(await confirm(owner.auth, [item(again[0]!)]))
      expect(second).toMatchObject([{ id: again[0]!.id, status: 'saved' }])
      expect(await committed(owner.id)).toHaveLength(2)
    })

    // The first fixture piece is a white cotton top without a subtype.
    it.each([
      { name: 'one shared trait', owned: { material: 'cotton' }, matches: true },
      { name: 'only the category in common', owned: {}, matches: false },
      { name: 'a trait in conflict', owned: { material: 'linen' }, matches: false },
      {
        name: 'the trait in another category',
        owned: { category: 'dress', material: 'cotton' },
        matches: false,
      },
      {
        name: 'an unfinished upload',
        owned: { material: 'cotton', upload_status: 'pending_upload' },
        matches: false,
      },
    ] as const)('[P1] [9.2-MATCH] with $name: $matches', async ({ owned, matches }) => {
      const owner = await member()
      const id = randomUUID()
      await prisma.garmentItem.create({
        data: {
          id,
          user_id: owner.id,
          object_path: `wardrobe/${owner.id}/${id}.webp`,
          category: 'top',
          comfort_range: 'mild',
          mime_type: 'image/webp',
          file_size_bytes: 10,
          upload_status: 'ready',
          committed_at: new Date(),
          ...owned,
        },
      })
      const [first] = await openDraft(owner.auth)
      expect(first!.possibleMatches.map((match) => match.id)).toEqual(matches ? [id] : [])
    })

    it('[P1] [9.2-MATCH] finds an exact copy behind 100 newer garments of its category', async () => {
      const owner = await member()
      const [first] = await openDraft(owner.auth)
      results(await confirm(owner.auth, [item(first!)]))
      const later = new Date(Date.now() + 60_000)
      await prisma.garmentItem.createMany({
        data: Array.from({ length: 101 }, () => {
          const id = randomUUID()
          return {
            id,
            user_id: owner.id,
            object_path: `wardrobe/${owner.id}/${id}.webp`,
            category: 'top' as const,
            material: 'cotton' as const,
            comfort_range: 'mild' as const,
            mime_type: 'image/webp',
            file_size_bytes: 10,
            upload_status: 'ready' as const,
            committed_at: later,
            created_at: later,
          }
        }),
      })
      const [again] = await openDraft(owner.auth)
      expect(again!.possibleMatches).toHaveLength(3)
      expect(again!.possibleMatches[0]!.id).toBe(first!.id)
    })

    it('[P1] [9.2-MATCH] finds an exact copy behind 100 newer copies of another piece', async () => {
      const owner = await member()
      const [shirt, , jeans] = await openDraft(owner.auth)
      results(await confirm(owner.auth, [item(shirt!), item(jeans!)]))
      const shirtRow = await prisma.garmentItem.findUniqueOrThrow({
        where: { id: shirt!.id },
      })
      const later = new Date(Date.now() + 60_000)
      await prisma.garmentItem.createMany({
        data: Array.from({ length: 101 }, () => {
          const id = randomUUID()
          return {
            id,
            user_id: owner.id,
            object_path: `wardrobe/${owner.id}/${id}.webp`,
            content_sha256: shirtRow.content_sha256,
            category: 'top' as const,
            comfort_range: 'mild' as const,
            mime_type: 'image/webp',
            file_size_bytes: 10,
            upload_status: 'ready' as const,
            committed_at: later,
            created_at: later,
          }
        }),
      })
      const again = await openDraft(owner.auth)
      expect(again[0]!.possibleMatches).toHaveLength(3)
      expect(again[2]!.possibleMatches.map(({ id }) => id)).toEqual([jeans!.id])
    })

    it('[P1] [9.2-MATCH] does not match a garment the member removed', async () => {
      const owner = await member()
      const [first] = await openDraft(owner.auth)
      results(await confirm(owner.auth, [item(first!)]))
      await retention().requestDeletion(owner.id, first!.id)

      const again = await openDraft(owner.auth)
      expect(again.flatMap(({ possibleMatches }) => possibleMatches)).toEqual([])
    })
  })

  describe('CI-A4 ownership and consent', () => {
    it.each<{ name: string; forge: (own: Candidate[], extra: Candidate[]) => unknown[] }>(
      [
        {
          name: 'the ID of another piece',
          forge: ([a, b]) => [{ ...item(a!), id: b!.id }],
        },
        {
          name: 'a changed token payload',
          forge: ([a]) => {
            const [payload, tag] = a!.token.split('.') as [string, string]
            const grant = JSON.parse(
              Buffer.from(payload, 'base64url').toString('utf8')
            ) as Record<string, unknown>
            const later = { ...grant, expiresAt: Date.now() + 86_400_000 }
            const forged = Buffer.from(JSON.stringify(later)).toString('base64url')
            return [{ ...item(a!), token: `${forged}.${tag}` }]
          },
        },
        { name: 'an unreadable token', forge: ([a]) => [{ ...item(a!), token: 'x' }] },
        { name: 'the same piece twice', forge: ([a]) => [item(a!), item(a!)] },
        {
          name: 'pieces of two drafts',
          forge: ([a], extra) => [item(a!), item(extra[1]!)],
        },
        {
          name: 'an image address from the client',
          forge: ([a]) => [
            { ...item(a!), imageUrl: 'https://images.example.test/a.webp' },
          ],
        },
        { name: 'no pieces', forge: () => [] },
      ]
    )('[P0] [9.2-OWNER] refuses $name', async ({ forge }) => {
      const owner = await member()
      const own = await openDraft(owner.auth)
      const extra = await openDraft(owner.auth)

      const refused = await confirm(owner.auth, forge(own, extra))
      expect(refused.status).toBe(400)
      expect(refused.body).toMatchObject({ message: 'IMPORT_INVALID' })
      expect(refused.headers['cache-control']).toBe('private, no-store')
      await expectNothingSaved(owner.id)

      // The same draft, unmodified, is good. The change above is what was refused.
      expect(results(await confirm(owner.auth, [item(own[0]!)]))).toMatchObject([
        { status: 'saved' },
      ])
    })

    it('[P0] [9.2-OWNER] refuses the draft of another member', async () => {
      const owner = await member()
      const other = await member()
      const [first] = await openDraft(owner.auth)
      const refused = await confirm(other.auth, [item(first!)])
      expect(refused.status).toBe(400)
      expect(refused.body).toMatchObject({ message: 'IMPORT_INVALID' })
      await expectNothingSaved(owner.id, other.id)
      expect(results(await confirm(owner.auth, [item(first!)]))).toMatchObject([
        { status: 'saved' },
      ])
    })

    it('[P0] [9.2-OWNER] refuses a flat-lay token, and flat lay refuses an import token', async () => {
      const owner = await member()
      const mask = await sharp({
        create: { width: 64, height: 64, channels: 4, background: '#30469480' },
      })
        .webp()
        .toBuffer()
      detect.mockResolvedValue({
        kind: 'accepted',
        items: [
          { bytes: mask, category: 'top' },
          { bytes: mask, category: 'bottom' },
        ],
      })
      const flatLay = await api
        .post('/api/v1/wardrobe/flat-lay/review')
        .set('Authorization', owner.auth)
        .attach('photo', mask, { filename: 'photo.webp', contentType: 'image/webp' })
      expect(flatLay.status).toBe(200)
      const [piece] = (flatLay.body as { items: { id: string; token: string }[] }).items
      const [candidate] = await openDraft(owner.auth)

      const asImport = await confirm(owner.auth, [
        { id: piece!.id, token: piece!.token, tags: { category: 'top' } },
      ])
      expect(asImport.status).toBe(400)
      const asFlatLay = await api
        .post('/api/v1/wardrobe/flat-lay/confirm')
        .set('Authorization', owner.auth)
        .send({ items: [{ ...item(candidate!), mask: candidate!.preview }] })
      expect(asFlatLay.status).toBe(400)
      await expectNothingSaved(owner.id)
    })

    it('[P0] [9.2-REVOKE] refuses the save while consent is revoked and the old draft after a new grant', async () => {
      const teen = await consentedTeen()
      const control = await openDraft(teen.auth)
      const candidates = await openDraft(teen.auth)

      await teen.revoke()
      const revoked = await confirm(teen.auth, [item(candidates[0]!)])
      expect(revoked.status).toBe(403)
      expect(revoked.body).toMatchObject({ message: 'GUARDIAN_CONSENT_REQUIRED' })
      expect(revoked.headers['cache-control']).toBe('private, no-store')
      expect((await review(teen.auth)).status).toBe(403)
      await expectNothingSaved(teen.id)

      await teen.grantAgain()
      for (const [stale] of [candidates, control]) {
        const old = await confirm(teen.auth, [item(stale!)])
        expect(old.status).toBe(400)
        expect(old.body).toMatchObject({ message: 'IMPORT_INVALID' })
      }
      await expectNothingSaved(teen.id)

      const fresh = await openDraft(teen.auth)
      expect(results(await confirm(teen.auth, [item(fresh[0]!)]))).toMatchObject([
        { status: 'saved' },
      ])
    })

    it('[P0] [9.2-REVOKE] saves nothing when consent is revoked after the request is admitted', async () => {
      const teen = await consentedTeen()
      const [first] = await openDraft(teen.auth)
      const assertAllowed: GuardianService['assertWardrobeUploadAllowed'] = (...args) =>
        assertWardrobeParticipationAllowed(prisma, args[0])
      vi.spyOn(guardian, 'assertWardrobeUploadAllowed').mockImplementationOnce(
        async (...args) => {
          await assertAllowed(...args)
          await teen.revoke()
        }
      )
      const refused = await confirm(teen.auth, [item(first!)])
      expect(refused.status).toBe(400)
      expect(refused.body).toMatchObject({ message: 'IMPORT_INVALID' })
      expect(storage.publish).not.toHaveBeenCalled()
      expect(await committed(teen.id)).toEqual([])
      expect(objects.size).toBe(0)
    })

    it('[P0] [9.2-REVOKE] keeps no new piece when a revocation is already marking the closet', async () => {
      const teen = await consentedTeen()
      const [first, second] = await openDraft(teen.auth)
      await confirm(teen.auth, [item(first!)])
      const waiting = async (statement: string) => {
        const rows = await prisma.$queryRaw<unknown[]>`
          SELECT 1 FROM pg_stat_activity
          WHERE datname = current_database() AND wait_event_type = 'Lock'
            AND query LIKE ${statement}`
        return rows.length > 0
      }
      // The revocation stops at the saved piece, after it listed the garments it will mark.
      const reached = deferred<void>()
      const release = deferred<void>()
      const blocker = prisma.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT 1 FROM "GarmentItem" WHERE id = ${first!.id} FOR UPDATE`
          reached.resolve()
          await release.promise
        },
        { timeout: 20_000 }
      )
      await reached.promise
      const revoked = guardian.revokeConsent(teen.guardianId, teen.id)
      await vi.waitUntil(() => waiting('UPDATE%"GarmentItem"%'), { timeout: 5000 })

      let settled = false
      const saving = confirm(teen.auth, [item(second!)]).then((response) => {
        settled = true
        return response
      })
      await vi.waitUntil(
        async () => settled || (await waiting('%"GuardianConsent"%FOR SHARE%')),
        { timeout: 5000 }
      )
      release.resolve()
      await Promise.all([blocker, revoked])

      expect((await saving).status).toBe(403)
      const active = { user_id: teen.id, retention_status: 'active' as const }
      expect(
        await prisma.garmentItem.count({
          where: { ...active, committed_at: { not: null } },
        })
      ).toBe(0)
    }, 30_000)

    it('[P0] [9.2-REVOKE] marks a piece whose save was already past the consent check', async () => {
      const teen = await consentedTeen()
      const [first] = await openDraft(teen.auth)
      const allowed: GuardianService['assertWardrobeUploadAllowed'] = (id, _role, tx) =>
        assertWardrobeParticipationAllowed(tx ?? prisma, id)
      let revoked: ReturnType<GuardianService['revokeConsent']> | undefined
      vi.spyOn(guardian, 'assertWardrobeUploadAllowed').mockImplementation(
        async (...args) => {
          await allowed(...args)
          // Only the check inside the saving transaction gets its client.
          if (args[2]) revoked = guardian.revokeConsent(teen.guardianId, teen.id)
        }
      )
      expect(results(await confirm(teen.auth, [item(first!)]))).toMatchObject([
        { status: 'saved' },
      ])
      await revoked
      expect(await garments(teen.id)).toMatchObject([
        {
          retention_status: 'deletion_pending',
          retention_trigger: 'guardian_consent_revoked',
        },
      ])
    })

    it.each([
      {
        name: 'revoked',
        change: (teen: Teen) => teen.revoke(),
        status: 403,
        message: 'GUARDIAN_CONSENT_REQUIRED',
      },
      {
        name: 'revoked and granted again',
        change: async (teen: Teen) => {
          await teen.revoke()
          await teen.grantAgain()
        },
        status: 400,
        message: 'IMPORT_INVALID',
      },
    ])(
      '[P0] [9.2-REVOKE] refuses the whole save when consent is $name during the write',
      async ({ change, status, message }) => {
        const teen = await consentedTeen()
        const [first] = await openDraft(teen.auth)
        storage.publish.mockImplementationOnce(async (objectPath, bytes) => {
          await publish(objectPath, bytes)
          await change(teen)
        })
        const refused = await confirm(teen.auth, [item(first!)])
        expect(storage.publish).toHaveBeenCalledOnce()
        expect(refused.status).toBe(status)
        expect(refused.body).toMatchObject({ message })
        expect(refused.headers['cache-control']).toBe('private, no-store')
        expect(await committed(teen.id)).toEqual([])
        // No later request can reach the row, and its unclaimed object goes when the draft ends.
        await retention().drainDeletions(new Date(Date.now() + reviewLifetimeMs))
        expect(objects.size).toBe(0)
      }
    )

    it.each([
      { name: 'revoked', change: (teen: Teen) => teen.revoke() },
      {
        name: 'revoked and granted again',
        change: async (teen: Teen) => {
          await teen.revoke()
          await teen.grantAgain()
        },
      },
    ])(
      '[P0] [9.2-REVOKE] reports the saved row when consent is $name before the next one',
      async ({ change }) => {
        const teen = await consentedTeen()
        const [first, , jeans] = await openDraft(teen.auth)
        storage.publish.mockImplementation(async (objectPath, bytes) => {
          await publish(objectPath, bytes)
          if (!objectPath.includes(jeans!.id)) return
          await vi.waitUntil(async () => (await committed(teen.id)).length === 1, {
            timeout: 5_000,
            interval: 20,
          })
          await change(teen)
        })
        const partial = results(await confirm(teen.auth, [item(first!), item(jeans!)]))
        expect(partial).toMatchObject([
          { id: first!.id, status: 'saved' },
          { id: jeans!.id, status: 'failed', code: 'IMPORT_DRAFT_ENDED' },
        ])
        expect((await committed(teen.id)).map(({ id }) => id)).toEqual([first!.id])
      }
    )

    it('[P0] [9.2-EXPIRE] accepts a draft just before 15 minutes and refuses it at 15 minutes', async () => {
      const owner = await member()
      const startedAt = new Date('2026-12-24T14:00:00.000Z')
      vi.setSystemTime(startedAt)
      const candidates = await openDraft(owner.auth)

      vi.setSystemTime(new Date(startedAt.getTime() + reviewLifetimeMs))
      const expired = await confirm(owner.auth, [item(candidates[0]!)])
      expect(expired.status).toBe(400)
      expect(expired.body).toMatchObject({ message: 'IMPORT_INVALID' })
      await expectNothingSaved(owner.id)

      vi.setSystemTime(new Date(startedAt.getTime() + reviewLifetimeMs - 1000))
      expect(results(await confirm(owner.auth, [item(candidates[0]!)]))).toMatchObject([
        { status: 'saved' },
      ])
    })
  })

  describe('CI-A8 partial saves and retries', () => {
    it('[P0] [9.2-RETRY] reports each row and saves only the failed one on retry', async () => {
      const owner = await member()
      const startedAt = new Date('2026-12-24T15:00:00.000Z')
      vi.setSystemTime(startedAt)
      const [first, , jeans] = await openDraft(owner.auth)
      let failedPath = ''
      storage.publish.mockImplementation((objectPath, bytes) => {
        if (!objectPath.includes(jeans!.id)) return publish(objectPath, bytes)
        failedPath = objectPath
        return Promise.reject(new Error('Synthetic storage timeout'))
      })
      const partial = results(await confirm(owner.auth, [item(first!), item(jeans!)]))
      expect(failedPath).not.toBe('')
      expect(partial[0]).toMatchObject({ id: first!.id, status: 'saved' })
      // The write may still land, so the row stays claimed until the publication lease ends.
      expect(partial[1]).toEqual({ id: jeans!.id, status: 'in_progress' })
      expect((await committed(owner.id)).map(({ id }) => id)).toEqual([first!.id])

      storage.publish.mockClear().mockImplementation(publish)
      const early = results(await confirm(owner.auth, [item(jeans!)]))
      expect(early).toEqual([{ id: jeans!.id, status: 'in_progress' }])
      expect(storage.publish).not.toHaveBeenCalled()

      vi.setSystemTime(new Date(startedAt.getTime() + PUBLISH_CLAIM_LEASE_MS + 1000))
      const retried = results(await confirm(owner.auth, [item(jeans!)]))
      expect(retried).toMatchObject([{ id: jeans!.id, status: 'saved' }])
      expect(storage.publish).toHaveBeenCalledOnce()
      expect((await committed(owner.id)).map(({ id }) => id).sort()).toEqual(
        [first!.id, jeans!.id].sort()
      )
      expect(objects.size).toBe(2)
    })

    it('[P0] [9.2-LOST] returns the same garments when the same rows are sent again', async () => {
      const owner = await member()
      const [first, , jeans] = await openDraft(owner.auth)
      const items = [item(first!), item(jeans!)]
      const original = results(await confirm(owner.auth, items))
      const replayed = results(await confirm(owner.auth, [...items].reverse()))
      const ids = (rows: typeof original) =>
        rows.map((row) => (row.status === 'saved' ? row.garment.id : row.status))
      expect(ids(replayed)).toEqual(ids(original).reverse())
      expect(await garments(owner.id)).toHaveLength(2)
      expect(storage.publish).toHaveBeenCalledTimes(2)
    })

    it('[P0] [9.2-LOST] reports a landed save whose image cannot be signed', async () => {
      const owner = await member()
      const [first] = await openDraft(owner.auth)
      storage.signReadUrl.mockRejectedValue(new Error('Synthetic signing outage'))
      try {
        const saved = results(await confirm(owner.auth, [item(first!)]))
        expect(saved).toMatchObject([
          { id: first!.id, status: 'saved', garment: { imageAccess: null } },
        ])
      } finally {
        storage.signReadUrl.mockImplementation((objectPath: string) =>
          Promise.resolve(`https://storage.test/${objectPath}`)
        )
      }
      expect(await committed(owner.id)).toHaveLength(1)
    })

    it('[P0] [9.2-RETRY] retries at once after a failure that started no write', async () => {
      const owner = await member()
      const [first] = await openDraft(owner.auth)
      vi.spyOn(guardian, 'assertWardrobeUploadAllowed')
        .mockResolvedValueOnce(undefined)
        .mockResolvedValueOnce(undefined)
        .mockRejectedValueOnce(new Error('Synthetic database outage'))
      const failed = results(await confirm(owner.auth, [item(first!)]))
      expect(failed).toEqual([
        { id: first!.id, status: 'failed', code: 'IMPORT_SAVE_FAILED' },
      ])
      expect(storage.publish).not.toHaveBeenCalled()

      vi.restoreAllMocks()
      expect(results(await confirm(owner.auth, [item(first!)]))).toMatchObject([
        { id: first!.id, status: 'saved' },
      ])
      expect(await garments(owner.id)).toHaveLength(1)
    })

    it('[P0] [9.2-RETRY] saves every piece while other members save theirs', async () => {
      const importFour = async () => {
        const owner = await member()
        const [first, second, jeans, , scarf] = await openDraft(owner.auth)
        const items = [
          ...[first, second, jeans].map((candidate) => item(candidate!)),
          item(scarf!, { photo: await memberPhoto() }),
        ]
        return results(await confirm(owner.auth, items)).map(({ status }) => status)
      }
      // A busy API keeps its transactions open longer, so more of them overlap.
      const busy = setInterval(() => {
        const until = performance.now() + 40
        while (performance.now() < until);
      }, 5)
      try {
        for (let round = 0; round < 2; round += 1)
          expect(
            (await Promise.all(Array.from({ length: 6 }, importFour))).flat()
          ).toEqual(Array(24).fill('saved'))
      } finally {
        clearInterval(busy)
      }
    }, 60_000)

    it('[P0] [9.2-LOST] answers a saved piece even when its source no longer has it', async () => {
      const owner = await member()
      const candidates = await openDraft(owner.auth)
      const items = [
        item(candidates[0]!),
        item(candidates[4]!, { photo: await memberPhoto() }),
      ]
      const original = results(await confirm(owner.auth, items))
      expect(original.map(({ status }) => status)).toEqual(['saved', 'saved'])

      const load = vi.spyOn(ClosetImportFixtureSource.prototype, 'load')
      load.mockResolvedValue([])
      expect(results(await confirm(owner.auth, items))).toMatchObject(
        original.map(({ id }) => ({ id, status: 'saved' }))
      )
      expect(load).not.toHaveBeenCalled()

      const mixed = results(await confirm(owner.auth, [items[0]!, item(candidates[2]!)]))
      expect(mixed).toMatchObject([
        { id: candidates[0]!.id, status: 'saved' },
        { id: candidates[2]!.id, status: 'failed', code: 'IMPORT_UNAVAILABLE' },
      ])
      expect(await garments(owner.id)).toHaveLength(2)
    })

    it('[P0] [9.2-LOST] saves one garment when two confirms of a row overlap', async () => {
      const owner = await member()
      const [first] = await openDraft(owner.auth)
      const started = deferred<void>()
      const release = deferred<void>()
      storage.publish.mockImplementationOnce(async (objectPath, bytes) => {
        started.resolve()
        await release.promise
        return publish(objectPath, bytes)
      })
      const winning = confirm(owner.auth, [item(first!)]).then((response) => response)
      try {
        await started.promise
        const overlapping = results(await confirm(owner.auth, [item(first!)]))
        expect(overlapping).toEqual([{ id: first!.id, status: 'in_progress' }])
      } finally {
        release.resolve()
        await winning
      }
      expect(results(await winning)).toMatchObject([{ status: 'saved' }])
      expect(await garments(owner.id)).toHaveLength(1)
      expect(storage.publish).toHaveBeenCalledOnce()
    })

    it('[P0] [9.2-RETRY] refuses a reused key with other tags and keeps the stored garment', async () => {
      const owner = await member()
      const [first] = await openDraft(owner.auth)
      results(await confirm(owner.auth, [item(first!)]))
      const before = await garments(owner.id)
      const reused = results(
        await confirm(owner.auth, [item(first!, { tags: { category: 'outerwear' } })])
      )
      expect(reused).toEqual([
        { id: first!.id, status: 'failed', code: 'IMPORT_KEY_REUSED' },
      ])
      expect(await garments(owner.id)).toEqual(before)
    })

    it.each([
      {
        name: 'the same choices',
        category: 'top',
        expected: { status: 'saved', garment: { category: 'top' } },
      },
      {
        name: 'other choices',
        category: 'outerwear',
        expected: { status: 'failed', code: 'IMPORT_KEY_REUSED' },
      },
    ] as const)(
      '[P0] [9.2-RETRY] answers a failed confirm from its own save when another one kept $name',
      async ({ category, expected }) => {
        const owner = await member()
        const [first] = await openDraft(owner.auth)
        const mine = item(first!, { tags: { category: 'top' } })
        // The other submission lands whole, then this one fails before it reserves the row.
        const reserve = vi.spyOn(
          WardrobeService.prototype as unknown as {
            reserveClosetImportPiece: () => Promise<unknown>
          },
          'reserveClosetImportPiece'
        )
        reserve.mockImplementationOnce(async () => {
          const other = await confirm(owner.auth, [{ ...mine, tags: { category } }])
          expect(results(other)).toMatchObject([{ status: 'saved' }])
          throw new Error('Synthetic database outage')
        })
        const answered = results(await confirm(owner.auth, [mine]))
        expect(reserve).toHaveBeenCalledTimes(2)
        expect(answered).toMatchObject([{ id: first!.id, ...expected }])
        expect(answered).toHaveLength(1)
        expect(await garments(owner.id)).toMatchObject([{ category }])
      }
    )

    it('[P0] [9.2-RETRY] does not bring back a garment the member removed', async () => {
      const owner = await member()
      const [first] = await openDraft(owner.auth)
      results(await confirm(owner.auth, [item(first!)]))
      await retention().requestDeletion(owner.id, first!.id)
      storage.publish.mockClear()

      const replayed = results(await confirm(owner.auth, [item(first!)]))
      expect(replayed).toEqual([
        { id: first!.id, status: 'failed', code: 'IMPORT_UNAVAILABLE' },
      ])
      expect(storage.publish).not.toHaveBeenCalled()
    })

    it('[P0] [9.2-EXPIRE] removes the object of an unfinished save after expiry and keeps the saved one', async () => {
      const owner = await member()
      const startedAt = new Date('2026-12-24T16:00:00.000Z')
      vi.setSystemTime(startedAt)
      const [first, , jeans] = await openDraft(owner.auth)
      storage.publish.mockImplementation(async (objectPath, bytes) => {
        await publish(objectPath, bytes)
        if (objectPath.includes(jeans!.id))
          throw new Error('Synthetic lost storage acknowledgement')
      })
      results(await confirm(owner.auth, [item(first!), item(jeans!)]))
      expect(objects.size).toBe(2)

      await retention().drainDeletions(
        new Date(startedAt.getTime() + reviewLifetimeMs - 1)
      )
      expect(objects.size).toBe(2)
      await retention().drainDeletions(new Date(startedAt.getTime() + reviewLifetimeMs))
      expect([...objects.keys()]).toEqual([expect.stringContaining(first!.id)])
    })
  })

  describe('CI-A9 source switch and eligibility', () => {
    it.each([
      { name: 'unset', env: { CLOSET_IMPORT_FIXTURE: undefined } },
      { name: 'false', env: { CLOSET_IMPORT_FIXTURE: 'false' } },
      {
        name: 'set outside a test environment',
        env: { NODE_ENV: 'production', TEST_ENV: 'preview' },
      },
    ])(
      '[P0] [9.2-FLAG] offers and saves nothing when the switch is $name',
      async ({ env }) => {
        const owner = await member()
        const [first] = await openDraft(owner.auth)
        // The identity service accepts test tokens only in a test environment, so it is pinned here.
        vi.spyOn(
          AccessTokenIdentityService.prototype,
          'resolveIdentity'
        ).mockResolvedValue({ userId: owner.id, role: 'guardian' } as never)
        for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value)

        const listed = await sources(owner.auth)
        expect(listed.body).toEqual({ sources: [] })
        for (const refused of [
          await review(owner.auth),
          await confirm(owner.auth, [item(first!)]),
        ]) {
          expect(refused.status).toBe(503)
          expect(refused.body).toMatchObject({ message: 'IMPORT_DISABLED' })
          expect(refused.headers['cache-control']).toBe('private, no-store')
        }
        await expectNothingSaved(owner.id)
      }
    )

    it('[P0] [9.2-FLAG] offers no source to a member who may not upload', async () => {
      const child = await member(
        new Date(Date.now() - 10 * 365 * 86_400_000).toISOString()
      )
      const listed = await sources(child.auth)
      expect(listed.status).toBe(200)
      expect(listed.body).toEqual({ sources: [] })
      const refused = await review(child.auth)
      expect(refused.status).toBe(403)
      expect(refused.body).toMatchObject({ message: 'GUARDIAN_CONSENT_REQUIRED' })
    })

    it('[P0] [9.2-FLAG] answers signed-out requests with 401 and no caching', async () => {
      for (const call of [
        api.get(`${path}/sources`),
        api.post(`${path}/review`).send({ sourceId: 'fixture' }),
        api.post(`${path}/confirm`).send({ items: [] }),
      ]) {
        const response = await call
        expect(response.status).toBe(401)
        expect(response.headers['cache-control']).toBe('private, no-store')
      }
    })
  })

  it('[P1] [9.2-RELOAD] the Maestro reset removes imported garments and nothing else', async () => {
    const owner = await member()
    const other = await member()
    const [first] = await openDraft(owner.auth)
    results(await confirm(owner.auth, [item(first!)]))
    const [theirs] = await openDraft(other.auth)
    results(await confirm(other.auth, [item(theirs!)]))
    const captured = randomUUID()
    await prisma.garmentItem.create({
      data: { id: captured, user_id: owner.id, upload_idempotency_key: 'captured' },
    })

    await removeImportedGarments(prisma, owner.id)
    expect((await garments(owner.id)).map(({ id }) => id)).toEqual([captured])
    expect(await garments(other.id)).toHaveLength(1)
    const again = await openDraft(owner.auth)
    expect(again.flatMap(({ possibleMatches }) => possibleMatches)).toEqual([])
  })

  it('[P1] [9.2-HEAD] keeps tokens, images and labels out of the logs', async () => {
    const owner = await member()
    const candidates = await openDraft(owner.auth)
    const photo = await memberPhoto()
    results(
      await confirm(owner.auth, [item(candidates[0]!), item(candidates[4]!, { photo })])
    )
    const logs = logLines.join('\n')
    expect(logs).toContain(`${path}/confirm`)
    expect(logs).not.toContain(photo)
    for (const { token, label, preview, brand } of candidates) {
      expect(logs).not.toContain(token)
      expect(logs).not.toContain(label)
      if (preview) expect(logs).not.toContain(preview)
      if (brand) expect(logs).not.toContain(brand)
    }
  })
})
