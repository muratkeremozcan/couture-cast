// Story 8.3 Task 1 test owner: the admin retry of a review_failed community post screens it again
/**
 * Story 8.3 AC1 (Story 6.2b review RF14). `AdminService.retryFailedJob` used to add a job named
 * `retry` with a BullMQ-generated id and change no post, so a `review_failed` post stayed failed,
 * the processor skipped it, and the call still reported `retried: true` after deleting the
 * dead-letter row.
 *
 * This file drives the real path against real Redis and PostgreSQL: the retry re-arms the post
 * and its outbox row, removes the retained job, enqueues under `buildCommunityModerationJobId`
 * with the new generation, and a real community moderation worker screens the post to its
 * outcome. It also proves the guard: a post in any other state, or one an erasure has reached,
 * is refused and nothing changes, because re-screening it could republish content that was
 * taken down.
 *
 * Isolation: an isolated database (the dispatcher sweep is global over outbox rows) and a
 * per-run BullMQ prefix through the `openQueue` seam, so no other file's jobs on the shared CI
 * Redis are read, stolen or removed.
 *
 * Learning path: Step 106 (story 8.3).
 */
import 'reflect-metadata'
import { createHash, randomUUID } from 'node:crypto'
import { createServer, type AddressInfo, type Socket } from 'node:net'
import { PrismaClient } from '@prisma/client'
import { Queue, type Worker } from 'bullmq'
import sharp from 'sharp'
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
import { buildLookbookPostCreateInput, createLookbookPost } from '@couture/testing'
import type { TelemetryService } from '../src/modules/telemetry/telemetry.service.js'
import { FixtureCommunityModerationEngine } from '../src/modules/community/community-moderation.engine.js'
import { InMemoryCommunityStorage } from '../src/modules/community/community-storage.fake.js'
import {
  COMMUNITY_MODERATION_JOB,
  COMMUNITY_MODERATION_QUEUE,
  buildCommunityModerationJobId,
  type CommunityModerationPublisher,
} from '../src/modules/community/community-moderation.queue.js'
import { createCommunityModerationWorker } from '../src/modules/community/community-moderation.worker.js'
import { CommunityModerationOutboxDispatcher } from '../src/modules/community/community-moderation.outbox.js'
import { getRedisConfig, redisOptionsFromConfig } from '../src/config/redis.js'
import {
  closeQueueWhenSettled,
  FailFastDeadlineError,
  withinFailFastDeadline,
} from '../src/config/fail-fast-queue.js'
import { HttpException, HttpStatus } from '@nestjs/common'
// Type-only: the module itself is imported after DATABASE_URL points at the isolated database.
// Type-only for the same reason: the controller imports the service module.
import type { AdminController } from '../src/admin/admin.controller.js'
import type {
  AdminService,
  FailedJobRetryRefusedError,
} from '../src/admin/admin.service.js'
import { isolatedCommunityDatabase } from './helpers/isolated-community-database.js'
import { createSchemaGate } from './helpers/schema-gate.js'
import { seedDecision } from './helpers/moderation-history-seed.js'

const database = isolatedCommunityDatabase()
// `AdminService` holds a module-scope client built from DATABASE_URL at import, so the
// isolated database has to be the process value before the dynamic import below.
process.env.DATABASE_URL = database.url

const prisma = new PrismaClient({ datasources: { db: { url: database.url } } })
const connection = redisOptionsFromConfig(getRedisConfig())
const runPrefix = `tea83-retry-${randomUUID().slice(0, 8)}`
const namespace = runPrefix
/** Each case gets its own BullMQ prefix, so no case can take a job another one left waiting. */
let prefix = runPrefix
let caseNumber = 0
const telemetry = {
  captureEvent: vi.fn().mockResolvedValue(undefined),
} as unknown as TelemetryService

let AdminServiceClass: typeof AdminService
let RefusedError: typeof FailedJobRetryRefusedError
let AdminControllerClass: typeof AdminController
// PostgreSQL and Redis both go through the shared gate: a failed probe fails the suite unless
// the run sets INTEGRATION_SCHEMA_OPTIONAL=true, the one integration opt-out (CC-8.7).
const schema = createSchemaGate('community-admin-retry.integration')
// A configured Redis that accepts TCP and never replies would hang the probe past the hook
// timeout, which the gate cannot turn into a skip, so the probe and its close are bounded.
const REDIS_PROBE_DEADLINE_MS = 5_000
const storage = new InMemoryCommunityStorage()
const opened: Queue[] = []

function prefixedQueue(name: string): Queue {
  const queue = new Queue(name, { connection, prefix })
  opened.push(queue)
  return queue
}

/** The production service with only the queue construction moved onto this run's prefix. */
function adminService(
  overrides: { add?: Queue['add']; beforeAdd?: () => Promise<void> } = {}
) {
  class PrefixedAdminService extends AdminServiceClass {
    protected override openQueue(name: string): Queue {
      const { add, beforeAdd } = overrides
      if (beforeAdd) {
        const hook = beforeAdd
        class HookedQueue extends Queue {
          override async add(...args: Parameters<Queue['add']>) {
            await hook()
            return super.add(...args)
          }
        }
        const hooked = new HookedQueue(name, { connection, prefix })
        opened.push(hooked)
        return hooked
      }
      const queue = prefixedQueue(name)
      if (add) queue.add = add.bind(queue) as Queue['add']
      return queue
    }
  }
  return new PrefixedAdminService()
}

/** The dispatcher's publisher, adding under the same deterministic id on this case's prefix. */
function prefixedPublisher(queue: Queue): CommunityModerationPublisher {
  return {
    enqueue: async (postId, uploadSessionId, platform, generation = 0) => {
      await queue.add(
        COMMUNITY_MODERATION_JOB,
        { postId, uploadSessionId, platform, generation },
        { jobId: buildCommunityModerationJobId(postId, uploadSessionId, generation) }
      )
    },
  }
}

async function createMember() {
  return prisma.user.create({
    data: {
      email: `${namespace}-${randomUUID().slice(0, 8)}@synthetic.test`,
      profile: {
        create: {
          birthdate: new Date('1990-01-01'),
          preferences: { compliance: { accountStatus: 'active' } },
        },
      },
    },
  })
}

type Seeded = {
  postId: string
  uploadSessionId: string
  failureId: string
  generation: number
}

/**
 * A post whose screening job exhausted its attempts: the post is `review_failed`, the outbox
 * row was dispatched at `generation`, the job is retained in the failed set under its
 * deterministic id, and the worker failure hook wrote a `JobFailure` row.
 */
async function seedFailedPost(
  overrides: Parameters<typeof createLookbookPost>[0] = {},
  generation = 0
): Promise<Seeded> {
  const jpeg = await sharp({
    create: { width: 512, height: 640, channels: 3, background: '#c8b4a0' },
  })
    .jpeg()
    .toBuffer()
  const member = await createMember()
  const postId = `retry-${randomUUID()}`
  const uploadSessionId = randomUUID()
  const objectPath = `community/${postId}/${uploadSessionId}.jpg`
  const post = createLookbookPost({
    id: postId,
    userId: member.id,
    status: 'review_failed',
    caption: 'A camel coat for a cold morning',
    altText: 'Full length photo of a camel coat outfit',
    imageObjectPath: objectPath,
    imageContentType: 'image/jpeg',
    imageChecksum: createHash('sha256').update(jpeg).digest('hex'),
    imageByteSize: jpeg.length,
    moderationReason: 'screening_exhausted',
    publishedAt: null,
    submittedAt: new Date(),
    ...overrides,
  })
  await prisma.lookbookPost.create({ data: buildLookbookPostCreateInput(post) })
  await prisma.communityModerationOutbox.create({
    data: { post_id: postId, generation, attempts: 3, dispatched_at: new Date() },
  })
  storage.put(objectPath, jpeg)

  const jobId = buildCommunityModerationJobId(postId, uploadSessionId, generation)
  const queue = prefixedQueue(COMMUNITY_MODERATION_QUEUE)
  await queue.add(
    COMMUNITY_MODERATION_JOB,
    { postId, uploadSessionId, generation },
    { jobId, attempts: 1 }
  )
  // Move the retained job to the failed set without a worker: take it as a lock holder
  // and fail it, which is what an exhausted worker leaves behind.
  const job = await queue.getJob(jobId)
  const token = randomUUID()
  const { Worker: BullWorker } = await import('bullmq')
  const taker = new BullWorker(COMMUNITY_MODERATION_QUEUE, null, { connection, prefix })
  const taken = await taker.getNextJob(token)
  expect(taken?.id).toBe(jobId)
  await taken.moveToFailed(new Error('screening exhausted'), token, false)
  await taker.close()
  expect(await job!.getState()).toBe('failed')

  const failure = await prisma.jobFailure.create({
    data: {
      queue_name: COMMUNITY_MODERATION_QUEUE,
      job_id: jobId,
      job_data: { postId, uploadSessionId, generation },
      error_message: 'screening exhausted',
      attempts: 3,
    },
  })
  return { postId, uploadSessionId, failureId: failure.id, generation }
}

async function snapshot(seed: Seeded) {
  const queue = prefixedQueue(COMMUNITY_MODERATION_QUEUE)
  const [post, outbox, failure, jobs] = await Promise.all([
    prisma.lookbookPost.findUniqueOrThrow({ where: { id: seed.postId } }),
    prisma.communityModerationOutbox.findUniqueOrThrow({
      where: { post_id: seed.postId },
    }),
    prisma.jobFailure.findUnique({ where: { id: seed.failureId } }),
    queue.getJobs(['waiting', 'active', 'delayed', 'completed', 'failed', 'prioritized']),
  ])
  return {
    status: post.status,
    moderationReason: post.moderation_reason,
    updatedAt: post.updated_at.toISOString(),
    generation: outbox.generation,
    dispatchedAt: outbox.dispatched_at?.toISOString() ?? null,
    failureKept: failure !== null,
    jobIds: jobs
      .filter((job) => (job.data as { postId?: string }).postId === seed.postId)
      .map((job) => job.id)
      .sort(),
  }
}

/**
 * Runs one real community moderation worker on this case's prefix until `jobId` settles, then
 * closes it, so no worker outlives the case that started it.
 */
async function screenJob(jobId: string): Promise<'completed' | 'failed'> {
  const screener = createCommunityModerationWorker(
    {
      prisma,
      storage,
      telemetryService: telemetry,
      featureFlags: { getFeatureFlag: () => Promise.resolve(true) } as never,
      engine: new FixtureCommunityModerationEngine({
        textOutcome: { passed: true, reasons: [] },
        imageOutcome: { passed: true, reasons: [], disposition: 'pass' },
      }),
    },
    { connection, prefix },
    COMMUNITY_MODERATION_QUEUE
  )
  try {
    return await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`${jobId} did not settle`)), 30_000)
      screener.on('completed', (job) => {
        if (job.id !== jobId) return
        clearTimeout(timer)
        resolve('completed')
      })
      screener.on('failed', (job) => {
        if (job?.id !== jobId) return
        clearTimeout(timer)
        resolve('failed')
      })
    })
  } finally {
    await screener.close()
  }
}

/** A local port nothing listens on: bound once to learn a free number, then released. */
async function closedRedisPort(): Promise<number> {
  const server = createServer()
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  await new Promise<void>((resolve) => server.close(() => resolve()))
  return port
}

/**
 * A Redis that accepts TCP and never replies (a stalled proxy, a frozen instance). It reads and
 * discards what the client sends, so the client's FIN arrives and a torn-down socket closes.
 */
async function silentRedis() {
  const sockets = new Set<Socket>()
  let accepted = 0
  const server = createServer((socket) => {
    accepted += 1
    sockets.add(socket)
    socket.resume()
    socket.on('close', () => sockets.delete(socket))
    socket.on('error', () => undefined)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  return {
    port,
    accepted: () => accepted,
    open: () => sockets.size,
    async close() {
      for (const socket of sockets) socket.destroy()
      await new Promise<void>((resolve) => server.close(() => resolve()))
    },
  }
}

/** Runs `work` with the production queue clients pointed at a local port, then restores. */
async function withRedisAt<T>(port: number, work: () => Promise<T>): Promise<T> {
  const original = process.env.REDIS_URL
  process.env.REDIS_URL = `redis://127.0.0.1:${port}`
  try {
    return await work()
  } finally {
    if (original === undefined) delete process.env.REDIS_URL
    else process.env.REDIS_URL = original
  }
}

beforeAll(async () => {
  // Connectivity goes through the gate first, so the opt-out applies before the isolated
  // migration opens its own connection. A migration failure after that still fails the hook.
  const reachable = await schema.probeWith('PostgreSQL reachable', async () => {
    if (!(await database.reachable())) throw new Error('connection refused or timed out')
  })
  if (!reachable) return
  await database.migrate()
  await schema.probeTables(prisma, ['CommunityModerationOutbox'])
  if (!schema.ready) return
  const probe = new Queue(`${runPrefix}-probe`, {
    connection: {
      ...connection,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      connectTimeout: 2_000,
      retryStrategy: () => null,
    },
    prefix,
  })
  probe.on('error', () => undefined)
  try {
    await schema.probeWith(
      `Redis at ${connection.host ?? '127.0.0.1'}:${connection.port ?? 6379}`,
      () =>
        withinFailFastDeadline(async () => {
          await probe.waitUntilReady()
          await probe.getJobCounts()
        }, REDIS_PROBE_DEADLINE_MS)
    )
  } finally {
    await closeQueueWhenSettled(probe)
  }
  if (!schema.ready) return
  ;({ AdminService: AdminServiceClass, FailedJobRetryRefusedError: RefusedError } =
    await import('../src/admin/admin.service.js'))
  ;({ AdminController: AdminControllerClass } = await import(
    '../src/admin/admin.controller.js'
  ))
}, 120_000)

beforeEach(() => {
  caseNumber += 1
  prefix = `${runPrefix}-${caseNumber}`
})

afterEach(() => {
  vi.restoreAllMocks()
})

afterAll(async () => {
  for (const queue of opened) {
    await queue.obliterate({ force: true }).catch(() => undefined)
    await queue.close().catch(() => undefined)
  }
  await prisma.$disconnect()
  await database.drop()
})

describe('8.3 admin retry of a review_failed community post', () => {
  let worker: Worker | undefined

  afterAll(async () => {
    await worker?.close()
  })

  it('8.3-INT-001 re-arms the post, replaces the retained job and screens the post again end to end', async (context) => {
    if (!schema.check(context)) return
    const seed = await seedFailedPost()
    const oldJobId = buildCommunityModerationJobId(seed.postId, seed.uploadSessionId, 0)
    const newJobId = buildCommunityModerationJobId(seed.postId, seed.uploadSessionId, 1)
    // A second dead-letter row for the same post, which the retry clears as well.
    const sibling = await prisma.jobFailure.create({
      data: {
        queue_name: COMMUNITY_MODERATION_QUEUE,
        job_id: oldJobId,
        job_data: {
          postId: seed.postId,
          uploadSessionId: seed.uploadSessionId,
          generation: 0,
        },
        error_message: 'stalled',
        attempts: 1,
      },
    })

    const service = adminService()
    await service.retryFailedJob(seed.failureId)

    const after = await snapshot(seed)
    expect(after.status).toBe('pending_review')
    expect(after.moderationReason).toBeNull()
    expect(after.generation).toBe(1)
    expect(after.jobIds).toEqual([newJobId])
    expect(after.failureKept).toBe(false)
    expect(await prisma.jobFailure.findUnique({ where: { id: sibling.id } })).toBeNull()

    const queue = prefixedQueue(COMMUNITY_MODERATION_QUEUE)
    const queued = await queue.getJob(newJobId)
    expect(queued?.name).toBe(COMMUNITY_MODERATION_JOB)
    expect(queued?.data).toMatchObject({
      postId: seed.postId,
      uploadSessionId: seed.uploadSessionId,
      generation: 1,
    })

    worker = createCommunityModerationWorker(
      {
        prisma,
        storage,
        telemetryService: telemetry,
        featureFlags: { getFeatureFlag: () => Promise.resolve(true) } as never,
        engine: new FixtureCommunityModerationEngine({
          textOutcome: { passed: true, reasons: [] },
          imageOutcome: { passed: true, reasons: [], disposition: 'pass' },
        }),
      },
      { connection, prefix },
      COMMUNITY_MODERATION_QUEUE
    )
    const completed = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error('retried job did not complete')),
        30_000
      )
      worker!.on('completed', (job) => {
        if (job.id === newJobId) {
          clearTimeout(timer)
          resolve()
        }
      })
    })
    try {
      await completed
    } finally {
      // Later cases assert `pending_review` after a retry, so no worker may outlive this one.
      await worker.close()
      worker = undefined
    }

    const screened = await prisma.lookbookPost.findUniqueOrThrow({
      where: { id: seed.postId },
    })
    expect(screened.status).toBe('published')
    expect(screened.published_at).not.toBeNull()
  }, 60_000)

  const refused: [string, Parameters<typeof createLookbookPost>[0]][] = [
    [
      'published',
      { status: 'published', publishedAt: new Date(), moderationReason: null },
    ],
    ['pending_review', { status: 'pending_review', moderationReason: null }],
    ['flagged', { status: 'flagged' }],
    ['withdrawn', { status: 'withdrawn' }],
    ['consent_suspended', { status: 'consent_suspended' }],
    ['review_failed with an erasure requested', { erasureRequestedAt: new Date() }],
    ['review_failed and anonymized', { anonymizedAt: new Date() }],
  ]

  for (const [label, overrides] of refused) {
    it(`8.3-INT-002 refuses a post that is ${label} and changes nothing`, async (context) => {
      if (!schema.check(context)) return
      const seed = await seedFailedPost(overrides)
      const before = await snapshot(seed)

      const service = adminService()
      const refusal = await service
        .retryFailedJob(seed.failureId)
        .catch((error: unknown) => error)
      expect(refusal).toBeInstanceOf(RefusedError)
      expect((refusal as InstanceType<typeof RefusedError>).reason).toBe(
        'post_not_retryable'
      )

      expect(await snapshot(seed)).toEqual(before)
      expect(before.failureKept).toBe(true)
    })
  }

  it('8.3-INT-003 keeps the dead-letter row and leaves a recoverable outbox when the enqueue fails after commit', async (context) => {
    if (!schema.check(context)) return
    const seed = await seedFailedPost()
    const newJobId = buildCommunityModerationJobId(seed.postId, seed.uploadSessionId, 1)

    const service = adminService({
      add: () => Promise.reject(new Error('redis went away')),
    })
    await expect(service.retryFailedJob(seed.failureId)).rejects.toThrow()

    const after = await snapshot(seed)
    expect(after.status).toBe('pending_review')
    expect(after.generation).toBe(1)
    expect(after.dispatchedAt).toBeNull()
    expect(after.failureKept).toBe(true)
    expect(after.jobIds).not.toContain(newJobId)

    // The re-armed outbox row is what makes the enqueue durable: the dispatcher recovers it.
    const queue = prefixedQueue(COMMUNITY_MODERATION_QUEUE)
    const dispatcher = new CommunityModerationOutboxDispatcher(
      prisma,
      prefixedPublisher(queue)
    )
    await dispatcher.dispatchPending()
    expect((await snapshot(seed)).jobIds).toContain(newJobId)
  })

  it('8.3-INT-004 two concurrent retries of one failure bump the generation once and queue one job', async (context) => {
    if (!schema.check(context)) return
    const seed = await seedFailedPost()
    const service = adminService()

    const results = await Promise.allSettled([
      service.retryFailedJob(seed.failureId),
      service.retryFailedJob(seed.failureId),
    ])
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
    // The loser either found the post already re-armed (refused) or the row already gone.
    const loser = results.find((result) => result.status === 'rejected')
    expect(loser).toBeDefined()

    const after = await snapshot(seed)
    expect(after.status).toBe('pending_review')
    expect(after.generation).toBe(1)
    expect(after.jobIds).toEqual([
      buildCommunityModerationJobId(seed.postId, seed.uploadSessionId, 1),
    ])
  })

  it('8.3-INT-005 a dispatcher pass right after a successful retry queues no second job', async (context) => {
    if (!schema.check(context)) return
    const seed = await seedFailedPost()
    const service = adminService()
    await service.retryFailedJob(seed.failureId)
    const afterRetry = await snapshot(seed)
    expect(afterRetry.dispatchedAt).not.toBeNull()

    const queue = prefixedQueue(COMMUNITY_MODERATION_QUEUE)
    const dispatcher = new CommunityModerationOutboxDispatcher(
      prisma,
      prefixedPublisher(queue)
    )
    await dispatcher.dispatchPending()

    expect((await snapshot(seed)).jobIds).toEqual(afterRetry.jobIds)
  })

  it('8.3-INT-006 refuses a comment screening failure on the community queue and keeps its row', async (context) => {
    if (!schema.check(context)) return
    const failure = await prisma.jobFailure.create({
      data: {
        queue_name: COMMUNITY_MODERATION_QUEUE,
        job_id: `comment__${randomUUID()}__0`,
        job_data: { commentId: randomUUID(), generation: 0 },
        error_message: 'comment screening exhausted',
        attempts: 3,
      },
    })
    const queue = prefixedQueue(COMMUNITY_MODERATION_QUEUE)
    const before = await queue.getJobCounts()

    const service = adminService()
    const refusal = await service
      .retryFailedJob(failure.id)
      .catch((error: unknown) => error)
    expect(refusal).toBeInstanceOf(RefusedError)
    expect((refusal as InstanceType<typeof RefusedError>).reason).toBe('not_a_post_job')

    expect(
      await prisma.jobFailure.findUnique({ where: { id: failure.id } })
    ).not.toBeNull()
    expect(await queue.getJobCounts()).toEqual(before)
  })
  // Story 8.3 review: a retry re-arms the post, and the worker re-checks the author at publish.
  // An author banned, or whose consent lapsed, since the failure must not be published.
  const lapsedAuthors: [string, (userId: string, postId: string) => Promise<unknown>][] =
    [
      [
        'banned',
        async (userId, postId) => {
          const at = new Date()
          const caseKey = `post.${postId}`
          const decision = await seedDecision(prisma, { caseKey, at, action: 'ban' })
          await prisma.communitySanction.create({
            data: {
              user_id: userId,
              decision_id: decision.id,
              case_key: caseKey,
              kind: 'permanent',
              created_at: at,
            },
          })
        },
      ],
      [
        'whose consent was withdrawn',
        (userId) =>
          prisma.userProfile.update({
            where: { user_id: userId },
            data: { preferences: { compliance: { accountStatus: 'consent_withdrawn' } } },
          }),
      ],
    ]

  for (const [label, lapse] of lapsedAuthors) {
    it(`8.3-INT-007 re-screens a retried post whose author is ${label} without publishing it`, async (context) => {
      if (!schema.check(context)) return
      const seed = await seedFailedPost()
      const { user_id: userId } = await prisma.lookbookPost.findUniqueOrThrow({
        where: { id: seed.postId },
        select: { user_id: true },
      })
      await lapse(userId, seed.postId)

      await adminService().retryFailedJob(seed.failureId)
      await screenJob(buildCommunityModerationJobId(seed.postId, seed.uploadSessionId, 1))

      const post = await prisma.lookbookPost.findUniqueOrThrow({
        where: { id: seed.postId },
      })
      expect(post.status).toBe('consent_suspended')
      expect(post.published_at).toBeNull()
    }, 60_000)
  }

  it('8.3-INT-008 fails fast on an unreachable Redis and leaves the post recoverable by the dispatcher', async (context) => {
    if (!schema.check(context)) return
    const seed = await seedFailedPost()
    const port = await closedRedisPort()
    const original = process.env.REDIS_URL
    // The production queue client, not this file's prefixed seam: the default `openQueue` is the
    // thing that must not hang an admin request while Redis is down.
    process.env.REDIS_URL = `redis://127.0.0.1:${port}`
    const unhandled: unknown[] = []
    const collect = (reason: unknown) => unhandled.push(reason)
    process.on('unhandledRejection', collect)
    try {
      const started = Date.now()
      const outcome = await new AdminServiceClass().retryFailedJob(seed.failureId).then(
        () => 'resolved',
        () => 'rejected'
      )
      expect(outcome).toBe('rejected')
      expect(Date.now() - started).toBeLessThan(6_000)
      await new Promise((resolve) => setTimeout(resolve, 500))
      expect(unhandled, 'unhandled rejections after the failed retry').toEqual([])
    } finally {
      process.off('unhandledRejection', collect)
      process.env.REDIS_URL = original
    }

    const after = await snapshot(seed)
    expect(after.status).toBe('pending_review')
    expect(after.generation).toBe(1)
    expect(after.dispatchedAt).toBeNull()
    expect(after.failureKept).toBe(true)
  }, 20_000)

  it('8.3-INT-009 keeps a dead-letter row written for the post while the retry was running', async (context) => {
    if (!schema.check(context)) return
    const seed = await seedFailedPost()
    let fresh: string | undefined
    const service = adminService({
      // Lands between the commit and the delete: a new failure of the re-armed job.
      beforeAdd: async () => {
        const row = await prisma.jobFailure.create({
          data: {
            queue_name: COMMUNITY_MODERATION_QUEUE,
            job_id: buildCommunityModerationJobId(seed.postId, seed.uploadSessionId, 1),
            job_data: {
              postId: seed.postId,
              uploadSessionId: seed.uploadSessionId,
              generation: 1,
            },
            error_message: 'failed again after the retry',
            attempts: 1,
            failed_at: new Date(Date.now() + 1_000),
          },
        })
        fresh = row.id
      },
    })

    await service.retryFailedJob(seed.failureId)

    expect(fresh).toBeDefined()
    expect(
      await prisma.jobFailure.findUnique({ where: { id: seed.failureId } })
    ).toBeNull()
    expect(await prisma.jobFailure.findUnique({ where: { id: fresh! } })).not.toBeNull()
  })

  // Story 8.3 review: a Redis that accepts and never answers left getJob and add pending past 6 s
  // even with an ioredis commandTimeout. Both retry paths now give up at the fail-fast deadline,
  // the controller answers 503, and nothing the dispatcher needs is lost.
  it('8.3-INT-035 answers 503 at the deadline on a silent Redis and leaves the community post recoverable', async (context) => {
    if (!schema.check(context)) return
    const seed = await seedFailedPost()
    const silent = await silentRedis()
    const unhandled: unknown[] = []
    const collect = (reason: unknown) => unhandled.push(reason)
    process.on('unhandledRejection', collect)
    try {
      const started = Date.now()
      const thrown = await withRedisAt(silent.port, () =>
        new AdminControllerClass(new AdminServiceClass())
          .retryFailedJob(seed.failureId)
          .catch((error: unknown) => error)
      )
      const elapsed = Date.now() - started

      expect(thrown).toBeInstanceOf(HttpException)
      expect((thrown as HttpException).getStatus()).toBe(HttpStatus.SERVICE_UNAVAILABLE)
      expect((thrown as HttpException).getResponse()).toMatchObject({
        reason: 'queue_unavailable',
      })
      // The deadline decided against a live connection, not a refused one.
      expect(silent.accepted()).toBeGreaterThan(0)
      // Deadline 2 s, then the bounded settle (3 s) and close (1 s) of the client.
      expect(elapsed).toBeGreaterThanOrEqual(2_000)
      expect(elapsed).toBeLessThan(8_000)
      const closeBy = Date.now() + 3_000
      while (silent.open() > 0 && Date.now() < closeBy)
        await new Promise((resolve) => setTimeout(resolve, 100))
      expect(silent.open(), 'sockets the retry left open').toBe(0)
      expect(unhandled, 'unhandled rejections after the timed-out retry').toEqual([])
    } finally {
      process.off('unhandledRejection', collect)
      await silent.close()
    }

    const after = await snapshot(seed)
    expect(after.status).toBe('pending_review')
    expect(after.generation).toBe(1)
    expect(after.dispatchedAt).toBeNull()
    expect(after.failureKept).toBe(true)

    // The re-armed outbox row is still what recovers it once Redis answers again.
    const queue = prefixedQueue(COMMUNITY_MODERATION_QUEUE)
    await new CommunityModerationOutboxDispatcher(
      prisma,
      prefixedPublisher(queue)
    ).dispatchPending()
    expect((await snapshot(seed)).jobIds).toContain(
      buildCommunityModerationJobId(seed.postId, seed.uploadSessionId, 1)
    )
  }, 30_000)

  it('8.3-INT-036 answers 503 at the deadline on a silent Redis for a non-community failure and keeps its row', async (context) => {
    if (!schema.check(context)) return
    const failure = await prisma.jobFailure.create({
      data: {
        queue_name: 'weather-refresh',
        job_id: `${runPrefix}-weather`,
        job_data: { locationId: 'synthetic-location' },
        error_message: 'provider timeout',
        attempts: 3,
      },
    })
    const silent = await silentRedis()
    try {
      const service = new AdminServiceClass()
      const started = Date.now()
      const raw = await withRedisAt(silent.port, () =>
        service.retryFailedJob(failure.id).catch((error: unknown) => error)
      )
      expect(raw).toBeInstanceOf(FailFastDeadlineError)
      expect(Date.now() - started).toBeLessThan(8_000)
      expect(silent.accepted()).toBeGreaterThan(0)

      const mapped = await withRedisAt(silent.port, () =>
        new AdminControllerClass(service)
          .retryFailedJob(failure.id)
          .catch((error: unknown) => error)
      )
      expect((mapped as HttpException).getStatus()).toBe(HttpStatus.SERVICE_UNAVAILABLE)
    } finally {
      await silent.close()
    }
    expect(
      await prisma.jobFailure.findUnique({ where: { id: failure.id } })
    ).not.toBeNull()
  }, 30_000)

  // Story 8.3 review: JobFailure.failed_at is the database clock, so the cleanup cutoff is too.
  // The API clock is pushed an hour ahead here: a cutoff taken from it would delete a failure the
  // database recorded after the arm, which belongs to the re-armed job.
  it('8.3-INT-037 keeps a failure the database recorded after the arm even when the API clock runs ahead', async (context) => {
    if (!schema.check(context)) return
    const seed = await seedFailedPost()
    const freshId = `${runPrefix}-after-arm-${randomUUID().slice(0, 8)}`
    const service = adminService({
      beforeAdd: async () => {
        // failed_at from the column default: the database clock, after the arm committed.
        await prisma.$executeRaw`
          INSERT INTO "JobFailure" (id, queue_name, job_id, job_data, error_message, attempts)
          VALUES (
            ${freshId},
            ${COMMUNITY_MODERATION_QUEUE},
            ${buildCommunityModerationJobId(seed.postId, seed.uploadSessionId, 1)},
            ${JSON.stringify({ postId: seed.postId, uploadSessionId: seed.uploadSessionId, generation: 1 })}::jsonb,
            'failed again after the retry',
            1
          )`
      },
    })

    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.now() + 60 * 60_000)
    try {
      await service.retryFailedJob(seed.failureId)
    } finally {
      vi.useRealTimers()
    }

    expect(
      await prisma.jobFailure.findUnique({ where: { id: seed.failureId } })
    ).toBeNull()
    expect(await prisma.jobFailure.findUnique({ where: { id: freshId } })).not.toBeNull()
  })
})
