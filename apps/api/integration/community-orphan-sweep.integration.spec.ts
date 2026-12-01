// Story 8.3 Task 3 test owner: the orphan object sweep deletes only unreferenced objects past the grace window
/**
 * Story 8.3 AC3. Only the erasure and upload expiry sweeps ever deleted community objects, so a
 * row removed any other way (an operator, a fixture teardown, a cascade) left its bytes in the
 * bucket for good. `sweepOrphanedObjects` reconciles the bucket against every table that names a
 * path.
 *
 * The risk is the opposite failure: deleting a live photo. So most cases here are survivors:
 * a published post, a draft, an erased post still being purged, a path kept only by a
 * moderation event or a report, an object inside the grace window, an object with no timestamp,
 * an object outside `community/`, and every object when the listing or the reference read fails.
 *
 * Real PostgreSQL (isolated database: the sweep reads every reference table) and the in-memory
 * storage double with listing timestamps.
 *
 * Learning path: Step 106 (story 8.3).
 */
import 'reflect-metadata'
import { randomUUID } from 'node:crypto'
import { PrismaClient } from '@prisma/client'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  buildCommunityPostReportCreateInput,
  buildLookbookPostCreateInput,
  createCommunityPostReport,
  createLookbookPost,
} from '@couture/testing'
import {
  COMMUNITY_ORPHAN_OBJECT_GRACE_MS,
  COMMUNITY_ORPHAN_OBJECT_MAX_LIST_PAGES,
  CommunityMaintenanceService,
} from '../src/modules/community/community-maintenance.service.js'
import { InMemoryCommunityStorage } from '../src/modules/community/community-storage.fake.js'
import type { CommunityStorage } from '../src/modules/community/community-storage.adapter.js'
import { isolatedCommunityDatabase } from './helpers/isolated-community-database.js'

const database = isolatedCommunityDatabase()
const prisma = new PrismaClient({ datasources: { db: { url: database.url } } })
const namespace = `tea83-orphan-${randomUUID().slice(0, 8)}`

const HOUR_MS = 60 * 60 * 1000
const NOW = new Date('2026-12-01T12:00:00.000Z')
const OLD = new Date(NOW.getTime() - COMMUNITY_ORPHAN_OBJECT_GRACE_MS - HOUR_MS)
const BYTES = Buffer.from('image')

let schemaReady = false
let authorId: string

const objectPath = () => `community/${randomUUID()}/${randomUUID()}.jpg`

/** An object last written at `at`, as the bucket listing reports it. */
function stored(storage: InMemoryCommunityStorage, path: string, at: Date | null = OLD) {
  storage.put(path, BYTES, { createdAt: at, updatedAt: at })
  return path
}

async function postWithPath(
  path: string,
  overrides: Parameters<typeof createLookbookPost>[0] = {}
): Promise<string> {
  const post = createLookbookPost({
    userId: authorId,
    imageObjectPath: path,
    idempotencyKey: `${namespace}-${randomUUID()}`,
    ...overrides,
  })
  await prisma.lookbookPost.create({ data: buildLookbookPostCreateInput(post) })
  return post.id
}

/** The storage double whose listing fails on the second page, after a first page succeeded. */
class ListingFailsOnSecondPage extends InMemoryCommunityStorage {
  private pages = 0
  override listObjects(options: { prefix: string; cursor?: string; limit?: number }) {
    this.pages += 1
    if (this.pages > 1) return Promise.reject(new Error('storage unavailable'))
    return super
      .listObjects({ ...options, limit: 2 })
      .then((page) => ({ ...page, nextCursor: page.nextCursor ?? 'more' }))
  }
}

/** The storage double whose listing also returns one path outside `community/`. */
class ListingLeaksForeignPath extends InMemoryCommunityStorage {
  constructor(private readonly foreign: string) {
    super()
  }
  override async listObjects(options: {
    prefix: string
    cursor?: string
    limit?: number
  }) {
    const page = await super.listObjects(options)
    return {
      ...page,
      objects: [...page.objects, { path: this.foreign, createdAt: OLD, updatedAt: OLD }],
    }
  }
}

/** The storage double that refuses its first delete batch, as a storage outage would. */
class RefusesFirstDelete extends InMemoryCommunityStorage {
  private refusals = 1
  override remove(objectPaths: string[]) {
    if (this.refusals > 0) {
      this.refusals -= 1
      return Promise.reject(new Error('storage refused the batch'))
    }
    return super.remove(objectPaths)
  }
}

/** The storage double whose listing hands back the same cursor forever, as a paging bug would. */
class ListingRepeatsCursor extends InMemoryCommunityStorage {
  override listObjects(options: { prefix: string; cursor?: string; limit?: number }) {
    return super
      .listObjects({ ...options, cursor: undefined, limit: 1 })
      .then((page) => ({ ...page, nextCursor: 'stuck' }))
  }
}

/** The storage double whose listing never ends: one old object and a new cursor every page. */
class ListingNeverEnds extends InMemoryCommunityStorage {
  calls = 0
  override listObjects() {
    this.calls += 1
    return Promise.resolve({
      objects: [
        { path: `community/endless/${this.calls}.jpg`, createdAt: OLD, updatedAt: OLD },
      ],
      nextCursor: `page-${this.calls}`,
    })
  }
}

function service(storage: CommunityStorage) {
  return new CommunityMaintenanceService(prisma, storage)
}

function loggerOf(sweeps: CommunityMaintenanceService) {
  return (
    sweeps as unknown as {
      logger: { info: (...args: unknown[]) => void; error: (...args: unknown[]) => void }
    }
  ).logger
}

function ready(context: { skip: () => void }): boolean {
  if (schemaReady) return true
  context.skip()
  return false
}

beforeAll(async () => {
  await database.migrate()
  try {
    await prisma.$queryRaw`SELECT 1 FROM "CommunityPostReport" LIMIT 1`
    schemaReady = true
  } catch {
    schemaReady = false
    return
  }
  const author = await prisma.user.create({
    data: { email: `${namespace}@synthetic.test` },
  })
  authorId = author.id
}, 120_000)

afterEach(() => {
  vi.restoreAllMocks()
})

afterAll(async () => {
  await prisma.$disconnect()
  await database.drop()
})

describe('8.3 community orphan object sweep', () => {
  it('8.3-INT-020 deletes an old unreferenced object and keeps every referenced one', async (context) => {
    if (!ready(context)) return
    const storage = new InMemoryCommunityStorage()

    const orphan = stored(storage, objectPath())
    const published = stored(storage, objectPath())
    await postWithPath(published)
    const draft = stored(storage, objectPath())
    await postWithPath(draft, {
      status: 'draft',
      publishedAt: null,
      altTextConfirmedAt: null,
      submittedAt: null,
      uploadExpiresAt: OLD,
    })
    const erasing = stored(storage, objectPath())
    await postWithPath(erasing, { erasureRequestedAt: OLD })
    const eventOnly = stored(storage, objectPath())
    await prisma.moderationEvent.create({
      data: {
        post_id: null,
        subject_alias: `${namespace}-gone`,
        action: 'report_resolved',
        image_object_path: eventOnly,
      },
    })
    const reportOnly = stored(storage, objectPath())
    await prisma.communityPostReport.create({
      data: buildCommunityPostReportCreateInput(
        createCommunityPostReport({
          postId: null,
          reporterId: null,
          imageObjectPath: reportOnly,
        })
      ),
    })

    const result = await service(storage).sweepOrphanedObjects(NOW)

    expect(storage.removed).toEqual([orphan])
    for (const kept of [published, draft, erasing, eventOnly, reportOnly]) {
      expect(storage.objects.has(kept), `${kept} must survive`).toBe(true)
    }
    expect(result).toEqual({ scanned: 6, referenced: 5, young: 0, deleted: 1, failed: 0 })
  })

  it('8.3-INT-021 keeps an unreferenced object inside the grace window, at its edge, or with no timestamp', async (context) => {
    if (!ready(context)) return
    const storage = new InMemoryCommunityStorage()
    const cutoff = NOW.getTime() - COMMUNITY_ORPHAN_OBJECT_GRACE_MS

    const fresh = stored(storage, objectPath(), new Date(NOW.getTime() - HOUR_MS))
    const atEdge = stored(storage, objectPath(), new Date(cutoff))
    const pastEdge = stored(storage, objectPath(), new Date(cutoff - 1))
    const untimed = stored(storage, objectPath(), null)
    // Created long ago but overwritten recently (the moderation worker normalizes in place):
    // the newer timestamp decides.
    const rewritten = objectPath()
    storage.put(rewritten, BYTES, {
      createdAt: OLD,
      updatedAt: new Date(NOW.getTime() - HOUR_MS),
    })

    const result = await service(storage).sweepOrphanedObjects(NOW)

    expect(storage.removed).toEqual([pastEdge])
    for (const kept of [fresh, atEdge, untimed, rewritten]) {
      expect(storage.objects.has(kept), `${kept} must survive`).toBe(true)
    }
    expect(result).toMatchObject({ scanned: 5, young: 4, deleted: 1 })
    // The grace window covers the late-write window plus the signed upload lifetime, both far
    // above the 900 s draft upload expiry the AC names as the floor.
    expect(COMMUNITY_ORPHAN_OBJECT_GRACE_MS).toBeGreaterThanOrEqual(72 * HOUR_MS)
  })

  it('8.3-INT-022 deletes nothing and logs the abort when the listing fails part way', async (context) => {
    if (!ready(context)) return
    // First page succeeds, second page fails: a half-read bucket must not be acted on.
    const storage = new ListingFailsOnSecondPage()
    for (let index = 0; index < 5; index += 1) stored(storage, objectPath())
    const sweeps = service(storage)
    const logError = vi.spyOn(loggerOf(sweeps), 'error')

    await expect(sweeps.sweepOrphanedObjects(NOW)).rejects.toThrow('storage unavailable')

    expect(storage.removed).toEqual([])
    expect(storage.objects.size).toBe(5)
    expect(logError).toHaveBeenCalledWith(
      expect.objectContaining({ event: 'community_orphan_object_sweep_aborted' }),
      expect.any(String)
    )
  })

  it('8.3-INT-022 deletes nothing when the reference read fails', async (context) => {
    if (!ready(context)) return
    const storage = new InMemoryCommunityStorage()
    for (let index = 0; index < 3; index += 1) stored(storage, objectPath())
    const sweeps = service(storage)
    vi.spyOn(prisma, '$queryRaw').mockRejectedValueOnce(new Error('connection reset'))
    const logError = vi.spyOn(loggerOf(sweeps), 'error')

    await expect(sweeps.sweepOrphanedObjects(NOW)).rejects.toThrow('connection reset')

    expect(storage.removed).toEqual([])
    expect(logError).toHaveBeenCalledWith(
      expect.objectContaining({ event: 'community_orphan_object_sweep_aborted' }),
      expect.any(String)
    )
  })

  it('8.3-INT-023 walks every listing page, keeps referenced objects across pages and caps deletes per run', async (context) => {
    if (!ready(context)) return
    const storage = new InMemoryCommunityStorage()
    // More than one 1000-object listing page and more than one 500-path reference batch.
    const orphans = Array.from({ length: 1150 }, () => stored(storage, objectPath()))
    const referenced = Array.from({ length: 120 }, () => stored(storage, objectPath()))
    await prisma.lookbookPost.createMany({
      data: referenced.map((path) =>
        buildLookbookPostCreateInput(
          createLookbookPost({
            userId: authorId,
            imageObjectPath: path,
            idempotencyKey: `${namespace}-${randomUUID()}`,
          })
        )
      ),
    })
    const listObjects = vi.spyOn(storage, 'listObjects')
    const sweeps = service(storage)

    const first = await sweeps.sweepOrphanedObjects(NOW)
    expect(listObjects.mock.calls.length).toBeGreaterThan(1)
    expect(first).toEqual({
      scanned: 1270,
      referenced: 120,
      young: 0,
      deleted: 1000,
      failed: 0,
    })

    const second = await sweeps.sweepOrphanedObjects(NOW)
    expect(second).toMatchObject({ scanned: 270, referenced: 120, deleted: 150 })

    expect(new Set(storage.removed)).toEqual(new Set(orphans))
    for (const kept of referenced) expect(storage.objects.has(kept)).toBe(true)
  })

  it('8.3-INT-024 never deletes an object the listing returns outside community/', async (context) => {
    if (!ready(context)) return
    // A listing that ignores its prefix (a storage regression, a wrong key mapping) must not
    // turn into a delete outside the community folder.
    const foreign = 'wardrobe/some-member/garment.jpg'
    const storage = new ListingLeaksForeignPath(foreign)
    const orphan = stored(storage, objectPath())
    storage.put(foreign, BYTES, { createdAt: OLD, updatedAt: OLD })
    const remove = vi.spyOn(storage, 'remove')
    const sweeps = service(storage)

    await sweeps.sweepOrphanedObjects(NOW)

    const removed = remove.mock.calls.flat(2)
    expect(removed).toContain(orphan)
    expect(removed).not.toContain(foreign)
    expect(storage.objects.has(foreign)).toBe(true)
  })

  it('8.3-INT-025 counts a refused delete batch as failed and deletes it on the next run', async (context) => {
    if (!ready(context)) return
    const storage = new RefusesFirstDelete()
    const orphans = Array.from({ length: 250 }, () => stored(storage, objectPath()))
    const sweeps = service(storage)
    const logError = vi.spyOn(loggerOf(sweeps), 'error')

    const first = await sweeps.sweepOrphanedObjects(NOW)
    expect(first).toMatchObject({ deleted: 50, failed: 200 })
    expect(logError).toHaveBeenCalledWith(
      expect.objectContaining({
        event: 'community_orphan_object_delete_failed',
        count: 200,
      }),
      expect.any(String)
    )

    const second = await sweeps.sweepOrphanedObjects(NOW)
    expect(second).toMatchObject({ deleted: 200, failed: 0 })
    expect(new Set(storage.removed)).toEqual(new Set(orphans))
  })

  it('8.3-INT-026 logs one completion event with the counts and no object path', async (context) => {
    if (!ready(context)) return
    const storage = new InMemoryCommunityStorage()
    const orphan = stored(storage, objectPath())
    const sweeps = service(storage)
    const logInfo = vi.spyOn(loggerOf(sweeps), 'info')

    await sweeps.sweepOrphanedObjects(NOW)

    const events = logInfo.mock.calls.filter(
      ([payload]) =>
        (payload as { event?: string }).event === 'community_orphan_objects_swept'
    )
    expect(events).toHaveLength(1)
    expect(events[0]![0]).toMatchObject({ scanned: 1, deleted: 1, failed: 0 })
    expect(JSON.stringify(events[0])).not.toContain(orphan)
  })
  it('8.3-INT-028 aborts with nothing deleted when the listing repeats a cursor', async (context) => {
    if (!ready(context)) return
    // Without a guard a repeated cursor walks forever and holds the job; the abort makes the
    // job fail visibly and the next run start over.
    const storage = new ListingRepeatsCursor()
    for (let index = 0; index < 3; index += 1) stored(storage, objectPath())
    const sweeps = service(storage)
    const logError = vi.spyOn(loggerOf(sweeps), 'error')

    await expect(sweeps.sweepOrphanedObjects(NOW)).rejects.toThrow()

    expect(storage.removed).toEqual([])
    expect(logError).toHaveBeenCalledWith(
      expect.objectContaining({ event: 'community_orphan_object_sweep_aborted' }),
      expect.any(String)
    )
  }, 10_000)
  it('8.3-INT-029 stops at the page cap and deletes nothing from a listing that never ends', async (context) => {
    if (!ready(context)) return
    const storage = new ListingNeverEnds()
    const remove = vi.spyOn(storage, 'remove')
    const sweeps = service(storage)
    const logError = vi.spyOn(loggerOf(sweeps), 'error')

    await expect(sweeps.sweepOrphanedObjects(NOW)).rejects.toThrow()

    expect(storage.calls).toBe(COMMUNITY_ORPHAN_OBJECT_MAX_LIST_PAGES)
    expect(remove).not.toHaveBeenCalled()
    expect(logError).toHaveBeenCalledWith(
      expect.objectContaining({ event: 'community_orphan_object_sweep_aborted' }),
      expect.any(String)
    )
  }, 20_000)
  it('8.3-INT-030 answers the reference read from the three image_object_path indexes', async (context) => {
    if (!ready(context)) return
    // Seed enough rows that a sequential scan would be the planner's choice without the indexes.
    const rows = 3000
    await prisma.lookbookPost.createMany({
      data: Array.from({ length: rows }, () =>
        buildLookbookPostCreateInput(
          createLookbookPost({
            userId: authorId,
            idempotencyKey: `${namespace}-${randomUUID()}`,
          })
        )
      ),
    })
    await prisma.moderationEvent.createMany({
      data: Array.from({ length: rows }, () => ({
        post_id: null,
        subject_alias: `${namespace}-plan`,
        action: 'report_resolved',
        image_object_path: objectPath(),
      })),
    })
    await prisma.communityPostReport.createMany({
      data: Array.from({ length: rows }, () =>
        buildCommunityPostReportCreateInput(
          createCommunityPostReport({
            postId: null,
            reporterId: null,
            imageObjectPath: objectPath(),
          })
        )
      ),
    })
    for (const table of ['LookbookPost', 'ModerationEvent', 'CommunityPostReport'])
      await prisma.$executeRawUnsafe(`ANALYZE "${table}"`)

    // The statement the sweep really sends, captured from a run rather than copied into this file.
    const logged = new PrismaClient({
      datasources: { db: { url: database.url } },
      log: [{ emit: 'event', level: 'query' }],
    })
    const captured: { query: string; params: string }[] = []
    ;(
      logged as unknown as {
        $on: (
          event: 'query',
          callback: (entry: { query: string; params: string }) => void
        ) => void
      }
    ).$on('query', (entry) => captured.push(entry))
    const storage = new InMemoryCommunityStorage()
    for (let index = 0; index < 5; index += 1) stored(storage, objectPath())
    try {
      await new CommunityMaintenanceService(logged, storage).sweepOrphanedObjects(NOW)
      await new Promise((resolve) => setTimeout(resolve, 200))
    } finally {
      await logged.$disconnect()
    }
    const reference = captured.find((entry) => entry.query.includes('UNION'))
    expect(reference, 'the reference read was not captured').toBeDefined()
    const params = JSON.parse(reference!.params) as unknown[]

    const plan = (
      await prisma.$queryRawUnsafe<{ 'QUERY PLAN': string }[]>(
        `EXPLAIN ${reference!.query}`,
        ...params
      )
    )
      .map((row) => row['QUERY PLAN'])
      .join('\n')
    for (const index of [
      'LookbookPost_image_object_path_idx',
      'ModerationEvent_image_object_path_idx',
      'CommunityPostReport_image_object_path_idx',
    ])
      expect(plan, `plan was:\n${plan}`).toContain(index)
    expect(plan).not.toMatch(/Seq Scan/)

    // Falsifiable: with index scans off, the same statement scans the tables and the assertions
    // above would fail, so they are about the indexes and not about the fixture size.
    const forced = await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe('SET LOCAL enable_indexscan = off')
      await tx.$executeRawUnsafe('SET LOCAL enable_bitmapscan = off')
      await tx.$executeRawUnsafe('SET LOCAL enable_indexonlyscan = off')
      return tx.$queryRawUnsafe<{ 'QUERY PLAN': string }[]>(
        `EXPLAIN ${reference!.query}`,
        ...params
      )
    })
    const forcedPlan = forced.map((row) => row['QUERY PLAN']).join('\n')
    expect(forcedPlan, `forced plan was:\n${forcedPlan}`).toMatch(/Seq Scan/)
    expect(forcedPlan).not.toContain('_image_object_path_idx')
  }, 60_000)
})
