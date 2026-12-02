// Learning path Step 116: Community worker image re-baseline.
// Learning path Step 58: Production status and nightly health, production follow-ups.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#production-follow-ups-after-the-project-close
// Learning path Step 38: Community feed by climate band.
// Learning path Step 40: Community screening release gate and hosted worker.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-40-community-screening-release-gate-and-hosted-worker
/* eslint-disable @typescript-eslint/no-unsafe-assignment -- assertions nest expect.objectContaining() and expect.any(), which is the established pattern for these suites. */
// Story 6.1: Community moderation worker and processor tests (ADR-013).
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import sharp from 'sharp'
import type { PrismaClient } from '@prisma/client'
import type { TelemetryService } from '../telemetry/telemetry.service'
import type { CommunityStorage } from './community-storage.adapter'
import {
  FixtureCommunityModerationEngine,
  SCREENING_UNAVAILABLE_REASON,
} from './community-moderation.engine'
import {
  CommunityModerationProcessor,
  MODERATION_DOWNLOAD_TIMEOUT_MS,
  MODERATION_NORMALIZATION_TIMEOUT_MS,
  MODERATION_SCREENING_TIMEOUT_MS,
  withModerationTimeout,
} from './community-moderation.processor'
import {
  COMMUNITY_MODERATION_CONCURRENCY,
  COMMUNITY_MODERATION_DRAIN_DELAY_SECONDS,
  COMMUNITY_MODERATION_LOCK_DURATION_MS,
  COMMUNITY_MODERATION_STALLED_INTERVAL_MS,
  communityCrashRecoveryMs,
  communityWorkerName,
  createCommunityModerationWorker,
  terminalReason,
} from './community-moderation.worker'
import { STALE_PENDING_REVIEW_MINUTES } from './community-maintenance.service'
import { NsfwScreeningError } from './tensorflow-nsfw-image-screener'
import type { CommunityModerationJob } from './community-moderation.queue'
import type { CommunityModerationMeter } from './community-moderation.telemetry'
import type { Job, WorkerOptions } from 'bullmq'

const communityRolloutFixture = { getFeatureFlag: vi.fn().mockResolvedValue(true) }

const workerHarness = vi.hoisted(() => ({
  registeredProcessor: null as
    | ((job: Job<CommunityModerationJob>) => Promise<void>)
    | null,
  mockCreateWorker: vi.fn(),
  mockDefaultWorkerOptions: vi.fn(() => ({})),
}))

vi.mock('../../workers/base.worker.js', () => ({
  createWorker: vi.fn(
    (
      queue: string,
      proc: (job: Job<CommunityModerationJob>) => Promise<void>,
      options: WorkerOptions
    ) => {
      workerHarness.registeredProcessor = proc
      workerHarness.mockCreateWorker(queue, proc, options)
      return { on: vi.fn(), close: vi.fn() }
    }
  ),
  defaultWorkerOptions: workerHarness.mockDefaultWorkerOptions,
}))

/**
 * A job fixture is only ever read for `data`, `opts.attempts` and
 * `attemptsMade`, but the registered processor is typed as taking a full
 * `Job`. The cast is confined here rather than repeated at each call site.
 */
function asJob(fixture: {
  data: CommunityModerationJob
  opts: { attempts: number }
  attemptsMade: number
}): Job<CommunityModerationJob> {
  return fixture as unknown as Job<CommunityModerationJob>
}

describe('CommunityModerationProcessor & Worker', () => {
  const mockFindUnique = vi.fn()
  const mockPostUpdate = vi.fn().mockResolvedValue({})
  const mockPostUpdateMany = vi.fn().mockResolvedValue({ count: 1 })
  const mockOutboxUpdateMany = vi.fn().mockResolvedValue({ count: 1 })
  const mockModerationEventCreate = vi.fn().mockResolvedValue({ id: 'mod-1' })
  const mockAliasFindUnique = vi.fn().mockResolvedValue(null)
  const mockPostReportCreate = vi.fn().mockResolvedValue({ id: 'report-1' })
  const mockTransaction = vi
    .fn()
    .mockImplementation((callback: (tx: PrismaClient) => Promise<unknown>) =>
      callback(mockPrisma as unknown as PrismaClient)
    )

  const eligibleProfile = {
    birthdate: new Date('1990-01-01'),
    preferences: { compliance: { accountStatus: 'active' } },
  }
  const mockPrisma = {
    $executeRaw: vi.fn().mockResolvedValue(1),
    $queryRaw: vi.fn().mockResolvedValue([{ id: 'post-fixture' }]),
    communitySanction: { findFirst: vi.fn().mockResolvedValue(null) },
    userProfile: { findUnique: vi.fn().mockResolvedValue(eligibleProfile) },
    user: {
      findUnique: vi.fn().mockResolvedValue({ profile: eligibleProfile, teen_roles: [] }),
    },
    lookbookPost: {
      findUnique: mockFindUnique,
      update: mockPostUpdate,
      updateMany: mockPostUpdateMany,
    },
    communityModerationOutbox: {
      findUnique: vi.fn().mockResolvedValue({ generation: 0 }),
      updateMany: mockOutboxUpdateMany,
    },
    moderationEvent: {
      create: mockModerationEventCreate,
    },
    communityAlias: { findUnique: mockAliasFindUnique },
    communityPostReport: { create: mockPostReportCreate },
    $transaction: mockTransaction,
  } as unknown as PrismaClient

  const mockDownload = vi.fn()
  const mockUpload = vi.fn().mockResolvedValue(undefined)
  const mockStorage: CommunityStorage = {
    download: mockDownload,
    downloadBounded: vi.fn(),
    upload: mockUpload,
    createOverwriteCapability: vi
      .fn()
      .mockImplementation((objectPath: string) =>
        Promise.resolve({ objectPath, token: 'token', expiresAt: new Date(0) })
      ),
    signReadUrl: vi.fn(),
    signReadUrls: vi.fn(),
    createUploadSession: vi.fn(),
    remove: vi.fn(),
    listObjects: vi.fn(),
  }

  const mockCaptureEvent = vi.fn().mockResolvedValue(undefined)
  const mockTelemetryService = {
    captureEvent: mockCaptureEvent,
  } as unknown as TelemetryService

  /**
   * A REAL JPEG, because the processor now decodes and re-encodes every upload
   * before screening it. A placeholder string would be rejected by the MIME
   * sniff, which is exactly the point of that step.
   */
  let jpegBytes: Buffer
  let jpegChecksum: string
  /** Encoded at a different quality, so the default-quality re-encode changes the bytes. */
  let highQualityJpeg: Buffer
  let highQualityChecksum: string

  beforeAll(async () => {
    const source = () =>
      sharp({
        create: {
          width: 512,
          height: 640,
          channels: 3,
          background: { r: 200, g: 180, b: 160 },
        },
      })

    jpegBytes = await source().jpeg().toBuffer()
    jpegChecksum = createHash('sha256').update(jpegBytes).digest('hex')

    highQualityJpeg = await source().jpeg({ quality: 100 }).toBuffer()
    highQualityChecksum = createHash('sha256').update(highQualityJpeg).digest('hex')
  })

  const pendingPost = (overrides: Record<string, unknown> = {}) => ({
    status: 'pending_review',
    user_id: 'user-default',
    caption: 'A classic autumn trench',
    alt_text: 'Full length photo',
    locale: 'en-US',
    climate_band: 'temperate_dry',
    image_content_type: 'image/jpeg',
    image_checksum: jpegChecksum,
    image_byte_size: jpegBytes.length,
    challenge_id: null,
    ...overrides,
  })

  beforeEach(() => {
    vi.clearAllMocks()
    mockFindUnique.mockReset().mockResolvedValue(pendingPost({ id: 'post-default' }))
    mockPostUpdate.mockResolvedValue({})
    mockPostUpdateMany.mockResolvedValue({ count: 1 })
    mockOutboxUpdateMany.mockResolvedValue({ count: 1 })
    mockModerationEventCreate.mockResolvedValue({ id: 'mod-1' })
    mockAliasFindUnique.mockResolvedValue(null)
    mockPostReportCreate.mockResolvedValue({ id: 'report-1' })
    mockDownload.mockResolvedValue(jpegBytes)
  })

  const createProcessor = (engine: FixtureCommunityModerationEngine) =>
    new CommunityModerationProcessor(
      mockPrisma,
      mockStorage,
      mockTelemetryService,
      engine,
      undefined,
      communityRolloutFixture
    )

  describe('Operations canary', () => {
    it('publishes the canary post but keeps it out of analytics', async () => {
      mockFindUnique.mockResolvedValue(
        pendingPost({
          id: 'post-canary',
          user_id: 'canary-user-abc123',
          image_object_path: 'community/post-canary/session-1.jpg',
        })
      )
      const processor = createProcessor(
        new FixtureCommunityModerationEngine({
          textOutcome: { passed: true, reasons: [] },
          imageOutcome: { passed: true, reasons: [] },
        })
      )

      await processor.process({ postId: 'post-canary', uploadSessionId: 'session-1' })

      expect(mockPostUpdateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: 'published' }),
        })
      )
      expect(mockCaptureEvent).not.toHaveBeenCalled()
    })
  })

  describe('Clean path -> published', () => {
    it('transitions pending_review post to published, stamps published_at, and emits telemetry', async () => {
      mockFindUnique.mockResolvedValue(
        pendingPost({
          id: 'post-100',
          user_id: 'user-1',
          image_object_path: 'community/post-100/session-1.jpg',
        })
      )

      const processor = createProcessor(
        new FixtureCommunityModerationEngine({
          textOutcome: { passed: true, reasons: [] },
          imageOutcome: { passed: true, reasons: [] },
        })
      )

      await processor.process({
        postId: 'post-100',
        uploadSessionId: 'session-1',
        platform: 'web',
      })

      expect(mockDownload).toHaveBeenCalledWith('community/post-100/session-1.jpg')
      expect(mockPostUpdateMany).toHaveBeenCalledWith({
        where: {
          id: 'post-100',
          user_id: 'user-1',
          status: 'pending_review',
          erasure_requested_at: null,
          anonymized_at: null,
        },
        data: expect.objectContaining({
          status: 'published',
          published_at: expect.any(Date),
          moderation_reason: null,
          moderation_engine_version: expect.stringContaining('adr013'),
        }),
      })

      expect(mockOutboxUpdateMany).toHaveBeenCalledWith({
        where: { post_id: 'post-100', generation: 0 },
        data: expect.objectContaining({ dispatched_at: expect.any(Date) }),
      })

      // The dedupe key is derived from the post, so a BullMQ redelivery of this
      // job collapses at the sink instead of double-counting a publication the
      // beta gate is measured on.
      expect(mockCaptureEvent).toHaveBeenCalledWith(
        'user-1',
        'community_post_published',
        {
          platform: 'web',
          dedupeKey: 'community_post_published:post-100',
          climateBand: 'temperate_dry',
        }
      )
      // A PASSING VERDICT NOW WRITES AN AUDIT ROW. This assertion used to read
      // `not.toHaveBeenCalled()`, which pinned the defect in place: only
      // `flagPost` and `recordReport` ever created a `ModerationEvent`, so the
      // moderation trail recorded refusals and nothing else and there was no way
      // to answer "was this post screened, by what, and when" for any post a
      // reader can actually see. The engine version is on the row so a later
      // model regression can be scoped to exactly the posts that version
      // cleared.
      expect(mockModerationEventCreate).toHaveBeenCalledWith({
        data: expect.objectContaining({
          post_id: 'post-100',
          action: 'screening_passed',
          reason: expect.stringContaining('adr013') as string,
          image_object_path: 'community/post-100/session-1.jpg',
          content_snapshot: expect.objectContaining({
            caption: expect.any(String) as string,
            altText: expect.any(String) as string,
          }) as unknown,
        }) as unknown,
      })
    })

    it('writes no audit row when the publish update loses its race', async () => {
      // The audit row lives inside the same transaction as the status update and
      // behind the same `count === 1` guard, so a second worker that arrives
      // after the post already published records nothing. Without the guard a
      // redelivered job would add a second "screened and passed" row for one
      // screening.
      mockFindUnique.mockResolvedValue(
        pendingPost({
          id: 'post-raced',
          user_id: 'user-1',
          image_object_path: 'community/post-raced/session-1.jpg',
        })
      )
      mockPostUpdateMany.mockResolvedValueOnce({ count: 0 })

      const processor = createProcessor(
        new FixtureCommunityModerationEngine({
          textOutcome: { passed: true, reasons: [] },
          imageOutcome: { passed: true, reasons: [] },
        })
      )

      await processor.process({
        postId: 'post-raced',
        uploadSessionId: 'session-1',
        platform: 'web',
      })

      expect(mockModerationEventCreate).not.toHaveBeenCalled()
      expect(mockOutboxUpdateMany).not.toHaveBeenCalled()
    })

    it('counts one challenge participation, keyed so retries and extra posts collapse', async () => {
      // The beta gate counts UNIQUE published participants, so the key is the
      // challenge and the author rather than the post; a second post from the
      // same author into the same challenge is the same participant.
      mockFindUnique.mockResolvedValue(
        pendingPost({
          id: 'post-challenge',
          user_id: 'user-9',
          challenge_id: 'challenge-42',
          image_object_path: 'community/post-challenge/session-c.jpg',
        })
      )

      const processor = createProcessor(
        new FixtureCommunityModerationEngine({
          textOutcome: { passed: true, reasons: [] },
          imageOutcome: { passed: true, reasons: [] },
        })
      )

      await processor.process({ postId: 'post-challenge', uploadSessionId: 'session-c' })

      expect(mockCaptureEvent).toHaveBeenCalledWith(
        'user-9',
        'community_challenge_participated',
        {
          platform: 'web',
          // The author component is an HMAC token, never the raw id.
          // `dedupe_key` is a declared property on this pseudonymous event and
          // travels to the analytics sink, so a raw id here would sit on the
          // same row as the pseudonym meant to hide it. Asserted as an absence
          // rather than a token value, so reintroducing the id alongside a
          // token still fails.
          dedupeKey: expect.stringMatching(
            /^community_challenge_participated:challenge-42:[0-9a-f]{16}$/
          ) as unknown as string,
          // The challenge as a first-class dimension. It used to be legible
          // only inside the key, which is opaque to the sink and free to change
          // shape -- and it just did.
          challengeId: 'challenge-42',
          climateBand: 'temperate_dry',
        }
      )
    })

    it('emits no participation event for a post with no challenge', async () => {
      mockFindUnique.mockResolvedValue(
        pendingPost({
          id: 'post-solo',
          user_id: 'user-9',
          challenge_id: null,
          image_object_path: 'community/post-solo/session-s.jpg',
        })
      )

      const processor = createProcessor(
        new FixtureCommunityModerationEngine({
          textOutcome: { passed: true, reasons: [] },
          imageOutcome: { passed: true, reasons: [] },
        })
      )

      await processor.process({ postId: 'post-solo', uploadSessionId: 'session-s' })

      expect(mockCaptureEvent).not.toHaveBeenCalledWith(
        'user-9',
        'community_challenge_participated',
        expect.anything()
      )
    })
  })

  describe('Upload verification before screening', () => {
    it('terminates at review_failed when the stored checksum does not match the bytes', async () => {
      mockFindUnique.mockResolvedValue(
        pendingPost({
          id: 'post-tamper',
          user_id: 'user-t',
          image_object_path: 'community/post-tamper/session-t.jpg',
          image_checksum: 'f'.repeat(64),
        })
      )

      const processor = createProcessor(
        new FixtureCommunityModerationEngine({
          textOutcome: { passed: true, reasons: [] },
          imageOutcome: { passed: true, reasons: [] },
        })
      )

      await processor.process({ postId: 'post-tamper', uploadSessionId: 'session-t' })

      expect(mockPostUpdateMany).toHaveBeenCalledWith({
        where: {
          id: 'post-tamper',
          user_id: expect.any(String) as string,
          status: 'pending_review',
          erasure_requested_at: null,
          anonymized_at: null,
        },
        data: {
          status: 'review_failed',
          moderation_reason: 'IMAGE_CHECKSUM_MISMATCH',
        },
      })
    })

    it('terminates at review_failed when the sniffed MIME contradicts the declaration', async () => {
      mockFindUnique.mockResolvedValue(
        pendingPost({
          id: 'post-mime',
          user_id: 'user-m',
          image_object_path: 'community/post-mime/session-m.png',
          image_content_type: 'image/png',
        })
      )
      // Real JPEG bytes declared as a PNG.
      mockDownload.mockResolvedValueOnce(jpegBytes)

      const processor = createProcessor(
        new FixtureCommunityModerationEngine({
          textOutcome: { passed: true, reasons: [] },
          imageOutcome: { passed: true, reasons: [] },
        })
      )

      await processor.process({ postId: 'post-mime', uploadSessionId: 'session-m' })

      expect(mockPostUpdateMany).toHaveBeenCalledWith({
        where: {
          id: 'post-mime',
          user_id: expect.any(String) as string,
          status: 'pending_review',
          erasure_requested_at: null,
          anonymized_at: null,
        },
        data: {
          status: 'review_failed',
          moderation_reason: 'UNSUPPORTED_IMAGE_TYPE',
        },
      })
    })

    it('re-encodes the object and persists the new checksum when re-encoding changes the bytes', async () => {
      mockFindUnique.mockResolvedValue(
        pendingPost({
          id: 'post-reencode',
          user_id: 'user-r',
          image_object_path: 'community/post-reencode/session-r.jpg',
          image_checksum: highQualityChecksum,
          image_byte_size: highQualityJpeg.length,
        })
      )
      mockDownload.mockResolvedValueOnce(highQualityJpeg)

      const processor = createProcessor(
        new FixtureCommunityModerationEngine({
          textOutcome: { passed: true, reasons: [] },
          imageOutcome: { passed: true, reasons: [] },
        })
      )

      await processor.process({ postId: 'post-reencode', uploadSessionId: 'session-r' })

      // sharp's re-encode is not byte-identical to the source, so the stored
      // checksum has to be replaced with one that describes what is at rest.
      expect(mockUpload).toHaveBeenCalledWith(
        'community/post-reencode/session-r.jpg',
        expect.any(Buffer),
        'image/jpeg',
        expect.objectContaining({ token: 'token' })
      )
      expect(mockPostUpdate).toHaveBeenCalledWith({
        where: { id: 'post-reencode' },
        data: expect.objectContaining({
          image_checksum: expect.any(String),
          image_byte_size: expect.any(Number),
          image_content_type: 'image/jpeg',
        }),
      })
    })
  })

  describe('Flagged path -> ModerationEvent, outbox stamp & SLA alert', () => {
    it('transitions post to flagged, sets moderation_reason, and persists ModerationEvent', async () => {
      mockFindUnique.mockResolvedValue(
        pendingPost({
          id: 'post-200',
          user_id: 'user-2',
          caption: 'Inappropriate offensive caption',
          climate_band: 'cold_dry',
          image_object_path: 'community/post-200/session-2.jpg',
        })
      )

      const processor = createProcessor(
        new FixtureCommunityModerationEngine({
          textOutcome: { passed: false, reasons: ['profanity'] },
          imageOutcome: { passed: true, reasons: [] },
        })
      )

      await processor.process({ postId: 'post-200', uploadSessionId: 'session-2' })

      expect(mockPostUpdateMany).toHaveBeenCalledWith({
        where: {
          id: 'post-200',
          user_id: expect.any(String) as string,
          status: 'pending_review',
          erasure_requested_at: null,
          anonymized_at: null,
        },
        data: expect.objectContaining({
          status: 'flagged',
          moderation_reason: 'profanity',
          moderation_engine_version: expect.any(String),
        }),
      })

      expect(mockModerationEventCreate).toHaveBeenCalledWith({
        data: expect.objectContaining({
          post_id: 'post-200',
          action: 'flagged',
          reason: 'profanity',
          created_at: expect.any(Date),
        }),
      })

      expect(mockCaptureEvent).not.toHaveBeenCalled()
    })

    it('stamps the outbox on the flagged branch so the dispatcher stops re-enqueuing it', async () => {
      // Without this stamp the dispatcher, whose only claim predicate is
      // `dispatched_at IS NULL`, re-enqueues every flagged post forever.
      mockFindUnique.mockResolvedValue(
        pendingPost({
          id: 'post-flagged-outbox',
          user_id: 'user-2',
          image_object_path: 'community/post-flagged-outbox/session-f.jpg',
        })
      )

      const processor = createProcessor(
        new FixtureCommunityModerationEngine({
          textOutcome: { passed: false, reasons: ['profanity'] },
          imageOutcome: { passed: true, reasons: [] },
        })
      )

      await processor.process({
        postId: 'post-flagged-outbox',
        uploadSessionId: 'session-f',
      })

      expect(mockOutboxUpdateMany).toHaveBeenCalledWith({
        where: { post_id: 'post-flagged-outbox', generation: 0 },
        data: { dispatched_at: expect.any(Date) },
      })
    })

    // Story 6.11 test owner: U-S-FLAG-REPORT. A flagged post enters the moderator queue (D11).
    describe('U-S-FLAG-REPORT', () => {
      const flagging = () =>
        createProcessor(
          new FixtureCommunityModerationEngine({
            textOutcome: { passed: false, reasons: ['profanity'] },
            imageOutcome: { passed: true, reasons: [] },
          })
        )
      const flaggedPost = (overrides: Record<string, unknown> = {}) =>
        pendingPost({
          id: 'post-intake',
          user_id: 'user-intake',
          caption: 'Seen caption',
          alt_text: 'Seen alt',
          image_object_path: 'community/post-intake/session-i.jpg',
          ...overrides,
        })
      const reportData = () =>
        (mockPostReportCreate.mock.calls[0] as [{ data: Record<string, unknown> }])[0]
          .data

      it('writes one screening report with a null reporter, the snapshot, the path and a 30-minute due time', async () => {
        mockFindUnique.mockResolvedValue(flaggedPost())
        await flagging().process({ postId: 'post-intake', uploadSessionId: 'session-i' })

        expect(mockPostReportCreate).toHaveBeenCalledTimes(1)
        const data = reportData()
        expect(data).toMatchObject({
          post_id: 'post-intake',
          reason: 'inappropriate_content',
          origin: 'screening',
          subject_alias: null,
          image_object_path: 'community/post-intake/session-i.jpg',
        })
        // A null reporter reads as screening or erased, so the key must be absent or null.
        expect(data.reporter_id ?? null).toBeNull()
        expect(data.content_snapshot).toMatchObject({
          caption: 'Seen caption',
          altText: 'Seen alt',
        })
        const createdAt = data.created_at as Date
        const dueAt = data.sla_due_at as Date
        // Owner ruling 2026-11-19: a screening hold is due 30 minutes after it is flagged (it was
        // 24 hours). A literal, not SCREENING_HOLD_SLA_MS, so the contract cannot drift unseen.
        expect(dueAt.getTime() - createdAt.getTime()).toBe(30 * 60_000)
      })

      it('copies an existing alias and creates none', async () => {
        mockFindUnique.mockResolvedValue(flaggedPost())
        mockAliasFindUnique.mockResolvedValue({ alias: 'quiet-fox' })
        await flagging().process({ postId: 'post-intake', uploadSessionId: 'session-i' })

        expect(mockAliasFindUnique).toHaveBeenCalledWith({
          where: { user_id: 'user-intake' },
          select: { alias: true },
        })
        expect(reportData().subject_alias).toBe('quiet-fox')
      })

      it('writes no report when the status update lost the race', async () => {
        mockFindUnique.mockResolvedValue(flaggedPost())
        mockPostUpdateMany.mockResolvedValue({ count: 0 })
        await flagging().process({ postId: 'post-intake', uploadSessionId: 'session-i' })

        expect(mockPostUpdateMany).toHaveBeenCalledWith(
          expect.objectContaining({
            data: expect.objectContaining({ status: 'flagged' }),
          })
        )
        expect(mockPostReportCreate).not.toHaveBeenCalled()
      })

      it('sends the operations canary to no human reviewer', async () => {
        mockFindUnique.mockResolvedValue(flaggedPost({ user_id: 'canary-user-1' }))
        await flagging().process({ postId: 'post-intake', uploadSessionId: 'session-i' })

        expect(mockModerationEventCreate).toHaveBeenCalledTimes(1)
        expect(mockPostReportCreate).not.toHaveBeenCalled()
      })
    })

    it('aggregates multiple flagged reasons (profanity and nsfw)', async () => {
      mockFindUnique.mockResolvedValue(
        pendingPost({
          id: 'post-300',
          user_id: 'user-3',
          caption: 'Offensive text',
          climate_band: null,
          image_object_path: 'community/post-300/session-3.jpg',
        })
      )

      const processor = createProcessor(
        new FixtureCommunityModerationEngine({
          textOutcome: { passed: false, reasons: ['profanity'] },
          imageOutcome: { passed: false, reasons: ['nsfw'] },
        })
      )

      await processor.process({ postId: 'post-300', uploadSessionId: 'session-3' })

      expect(mockPostUpdateMany).toHaveBeenCalledWith({
        where: {
          id: 'post-300',
          user_id: expect.any(String) as string,
          status: 'pending_review',
          erasure_requested_at: null,
          anonymized_at: null,
        },
        data: expect.objectContaining({
          status: 'flagged',
          moderation_reason: expect.stringContaining('profanity'),
        }),
      })
      expect(mockModerationEventCreate).toHaveBeenCalledWith({
        data: expect.objectContaining({
          post_id: 'post-300',
          reason: expect.stringContaining('profanity'),
        }),
      })
    })

    it('flags rather than publishes when the image screener reports itself unavailable', async () => {
      mockFindUnique.mockResolvedValue(
        pendingPost({
          id: 'post-unscreened',
          user_id: 'user-u',
          image_object_path: 'community/post-unscreened/session-u.jpg',
        })
      )

      // No image outcome configured: the fixture fails closed, like production.
      const processor = createProcessor(
        new FixtureCommunityModerationEngine({
          textOutcome: { passed: true, reasons: [] },
        })
      )

      await processor.process({ postId: 'post-unscreened', uploadSessionId: 'session-u' })

      expect(mockPostUpdateMany).toHaveBeenCalledWith({
        where: {
          id: 'post-unscreened',
          user_id: expect.any(String) as string,
          status: 'pending_review',
          erasure_requested_at: null,
          anonymized_at: null,
        },
        data: expect.objectContaining({
          status: 'flagged',
          moderation_reason: 'screening_unavailable',
        }),
      })
    })
  })

  describe('Non-pending or missing posts', () => {
    it('skips processing when post is not found', async () => {
      mockFindUnique.mockResolvedValue(null)
      const processor = createProcessor(new FixtureCommunityModerationEngine())

      await processor.process({ postId: 'missing-post', uploadSessionId: 's1' })

      expect(mockDownload).not.toHaveBeenCalled()
      expect(mockPostUpdateMany).not.toHaveBeenCalled()
    })

    it('skips processing when post status is not pending_review', async () => {
      mockFindUnique.mockResolvedValue({
        id: 'post-400',
        user_id: 'user-4',
        status: 'published',
        image_object_path: 'community/post-400/session-4.jpg',
      })

      const processor = createProcessor(new FixtureCommunityModerationEngine())

      await processor.process({ postId: 'post-400', uploadSessionId: 's1' })

      expect(mockDownload).not.toHaveBeenCalled()
      expect(mockPostUpdateMany).not.toHaveBeenCalled()
    })
  })

  describe('Error handling & retry exhaustion -> review_failed', () => {
    it('propagates storage download errors so BullMQ can retry', async () => {
      mockFindUnique.mockResolvedValue(
        pendingPost({
          id: 'post-err',
          user_id: 'user-err',
          image_object_path: 'community/post-err/session-e.jpg',
        })
      )
      mockDownload.mockRejectedValueOnce(new Error('Storage timeout'))

      const processor = createProcessor(new FixtureCommunityModerationEngine())

      await expect(
        processor.process({ postId: 'post-err', uploadSessionId: 's1' })
      ).rejects.toThrow('Storage timeout')

      expect(mockPostUpdateMany).not.toHaveBeenCalled()
    })

    it('markFailed sets review_failed and stamps the outbox', async () => {
      const processor = createProcessor(new FixtureCommunityModerationEngine())

      await processor.markFailed(
        'post-fail',
        'Exhausted 3 retry attempts due to network timeout',
        { generation: 0 }
      )

      expect(mockPostUpdateMany).toHaveBeenCalledWith({
        where: {
          id: 'post-fail',
          user_id: expect.any(String) as string,
          status: 'pending_review',
          erasure_requested_at: null,
          anonymized_at: null,
        },
        data: {
          status: 'review_failed',
          moderation_reason: 'Exhausted 3 retry attempts due to network timeout',
        },
      })
      expect(mockOutboxUpdateMany).toHaveBeenCalledWith({
        where: { post_id: 'post-fail', generation: 0 },
        data: { dispatched_at: expect.any(Date) },
      })
    })
  })

  describe('createCommunityModerationWorker', () => {
    it('creates a worker that executes processor and calls markFailed on attempt exhaustion', async () => {
      const worker = createCommunityModerationWorker({
        featureFlags: communityRolloutFixture,
        prisma: mockPrisma,
        storage: mockStorage,
        telemetryService: mockTelemetryService,
      })

      expect(worker).toBeDefined()
      expect(workerHarness.registeredProcessor).toBeTypeOf('function')

      mockFindUnique.mockResolvedValue(
        pendingPost({
          id: 'post-exhausted',
          user_id: 'user-ex',
          image_object_path: 'community/post-exhausted/session-x.jpg',
        })
      )
      mockDownload.mockRejectedValueOnce(new Error('Permanent failure'))

      await expect(
        workerHarness.registeredProcessor!(
          asJob({
            data: { postId: 'post-exhausted', uploadSessionId: 'sess-ex' },
            opts: { attempts: 3 },
            attemptsMade: 2,
          })
        )
      ).rejects.toThrow('Permanent failure')

      expect(mockPostUpdateMany).toHaveBeenCalledWith({
        where: {
          id: 'post-exhausted',
          user_id: expect.any(String) as string,
          status: 'pending_review',
          erasure_requested_at: null,
          anonymized_at: null,
        },
        data: {
          status: 'review_failed',
          moderation_reason: SCREENING_UNAVAILABLE_REASON,
        },
      })
    })

    it.each([
      ['the generation in the payload', { generation: 2 }, 2],
      ['generation 0 for a job queued before payloads carried one', {}, 0],
    ])('settles a final failure as %s', async (_name, payload, generation) => {
      const markFailed = vi
        .spyOn(CommunityModerationProcessor.prototype, 'markFailed')
        .mockResolvedValue(undefined)
      createCommunityModerationWorker({
        featureFlags: communityRolloutFixture,
        prisma: mockPrisma,
        storage: mockStorage,
        telemetryService: mockTelemetryService,
      })
      mockFindUnique.mockResolvedValue(
        pendingPost({
          id: 'post-owned',
          user_id: 'user-owned',
          image_object_path: 'community/post-owned/session-o.jpg',
        })
      )
      const outbox = mockPrisma.communityModerationOutbox as unknown as {
        findUnique: ReturnType<typeof vi.fn>
      }
      outbox.findUnique.mockResolvedValueOnce({ generation })
      mockDownload.mockRejectedValueOnce(new Error('Permanent failure'))

      await expect(
        workerHarness.registeredProcessor!(
          asJob({
            data: { postId: 'post-owned', uploadSessionId: 'sess-o', ...payload },
            opts: { attempts: 3 },
            attemptsMade: 2,
          })
        )
      ).rejects.toThrow('Permanent failure')
      expect(markFailed).toHaveBeenCalledWith(
        'post-owned',
        SCREENING_UNAVAILABLE_REASON,
        expect.objectContaining({ generation })
      )
      markFailed.mockRestore()
    })

    it('rethrows without markFailed when retry attempts remain', async () => {
      mockFindUnique.mockResolvedValue(
        pendingPost({
          id: 'post-retry',
          user_id: 'user-retry',
          image_object_path: 'community/post-retry/session-y.jpg',
        })
      )
      mockDownload.mockRejectedValueOnce(new Error('Transient network glitch'))

      await expect(
        workerHarness.registeredProcessor!(
          asJob({
            data: { postId: 'post-retry', uploadSessionId: 'sess-retry' },
            opts: { attempts: 3 },
            attemptsMade: 0,
          })
        )
      ).rejects.toThrow('Transient network glitch')

      expect(mockPostUpdateMany).not.toHaveBeenCalled()
    })
  })
  describe('attempt context and concurrency', () => {
    const recordScreening = vi.fn()
    const recordAttemptFailure = vi.fn()
    const meter: CommunityModerationMeter = {
      recordScreenerReadiness: vi.fn(),
      recordScreening,
      recordAttemptFailure,
      recordModelHealth: vi.fn(),
    }

    const buildWorker = () =>
      createCommunityModerationWorker({
        featureFlags: communityRolloutFixture,
        prisma: mockPrisma,
        storage: mockStorage,
        telemetryService: mockTelemetryService,
        engine: new FixtureCommunityModerationEngine({
          imageOutcome: { passed: true, reasons: [], disposition: 'pass' },
        }),
        meter,
      })

    beforeEach(() => {
      recordScreening.mockClear()
      recordAttemptFailure.mockClear()
    })

    it('subscribes one job at a time, because one process holds one model', () => {
      buildWorker()

      expect(workerHarness.mockDefaultWorkerOptions).toHaveBeenCalledWith(
        COMMUNITY_MODERATION_CONCURRENCY
      )
      expect(COMMUNITY_MODERATION_CONCURRENCY).toBe(1)
    })

    // Story 6.2b: BullMQ's defaults (a 5-second block, a 30-second stalled
    // check) measured about 6,500 Redis commands an hour from an idle worker,
    // nine times a free Upstash plan. A new job still wakes the blocked call
    // immediately, so the longer block costs no pickup latency.
    it('names itself after the commit the image was built from', () => {
      const previous = process.env.COMMUNITY_WORKER_COMMIT_SHA
      process.env.COMMUNITY_WORKER_COMMIT_SHA = 'abc123'
      try {
        buildWorker()
        const options = workerHarness.mockCreateWorker.mock.calls.at(-1)?.[2] as {
          name?: string
        }
        expect(options.name).toBe(communityWorkerName('abc123'))
        expect(options.name).toBe('community-worker@abc123')
      } finally {
        if (previous === undefined) delete process.env.COMMUNITY_WORKER_COMMIT_SHA
        else process.env.COMMUNITY_WORKER_COMMIT_SHA = previous
      }
    })

    it('polls Redis sparingly while idle without delaying a new job', () => {
      buildWorker()

      const options = workerHarness.mockCreateWorker.mock.calls.at(-1)?.[2] as {
        drainDelay?: number
        stalledInterval?: number
      }
      expect(options.drainDelay).toBe(COMMUNITY_MODERATION_DRAIN_DELAY_SECONDS)
      expect(options.stalledInterval).toBe(COMMUNITY_MODERATION_STALLED_INTERVAL_MS)
      expect(COMMUNITY_MODERATION_DRAIN_DELAY_SECONDS).toBeGreaterThanOrEqual(300)
    })

    it('recovers a crashed job before the stale-review sweep fails its post', () => {
      // Story 6.2b review (RF13): with a 600-second stalled check, a job
      // abandoned by a crash came back after the 15-minute sweep had already
      // failed its post.
      buildWorker()
      const options = workerHarness.mockCreateWorker.mock.calls.at(-1)?.[2] as {
        lockDuration?: number
        stalledInterval?: number
        maxStalledCount?: number
      }
      expect(options).toMatchObject({
        lockDuration: COMMUNITY_MODERATION_LOCK_DURATION_MS,
        stalledInterval: COMMUNITY_MODERATION_STALLED_INTERVAL_MS,
        maxStalledCount: 1,
      })
      // The redelivery bound holds only once the lock has expired by the check.
      expect(COMMUNITY_MODERATION_STALLED_INTERVAL_MS).toBeGreaterThanOrEqual(
        COMMUNITY_MODERATION_LOCK_DURATION_MS
      )
      const sweepMs = STALE_PENDING_REVIEW_MINUTES * 60_000
      // Story 8.10 AC3: every attempt can spend each bounded stage in full
      // (download 20 s, normalization and upload 30 s, screening 30 s), so the
      // ceiling is 3 x 80 s + 3 s backoff + 300 s redelivery + 80 s redelivered
      // attempt. The 6.2b figure (423 s) counted one 30-second stage per attempt.
      const attemptMs =
        MODERATION_DOWNLOAD_TIMEOUT_MS +
        MODERATION_NORMALIZATION_TIMEOUT_MS +
        MODERATION_SCREENING_TIMEOUT_MS
      expect(attemptMs).toBe(80_000)
      expect(communityCrashRecoveryMs()).toBe(3 * attemptMs + 3_000 + 300_000 + attemptMs)
      expect(communityCrashRecoveryMs()).toBe(623_000)
      expect(communityCrashRecoveryMs()).toBeLessThan(sweepMs)
      expect(communityCrashRecoveryMs(600_000)).toBeGreaterThan(sweepMs)
    })

    it('states the ceiling the function computes, stage by stage, with its assumptions', () => {
      // Story 8.10 AC3: the comment is the operator's reading of the bound, so it
      // must name every bounded stage and state the same total the code returns.
      const source = readFileSync(
        join(__dirname, 'community-moderation.worker.ts'),
        'utf8'
      )
      const comments = (source.match(/\/\*\*[\s\S]*?\*\//g) ?? [])
        .join('\n')
        .replace(/\s*\*\s?/g, ' ')
      const seconds = communityCrashRecoveryMs() / 1_000
      expect(comments).toContain(`${seconds} seconds`)
      expect(comments).not.toMatch(/\b423 seconds\b/)
      expect(comments).toMatch(/download[^.]*20 s/i)
      expect(comments).toMatch(/normali[sz]ation[^.]*30 s/i)
      expect(comments).toMatch(/screening[^.]*30 s/i)
      expect(comments).toMatch(/database/i)
      expect(comments).toMatch(/queue|redis/i)
      // Review R4: the calls outside every stage ceiling are named, with the margin that absorbs
      // them: unbounded reads, transactions retried up to three times, the publish flag check.
      expect(comments).toMatch(/no client[- ]side timeout/i)
      expect(comments).toMatch(/retr(y|ied|ies)[^.]*three|three[^.]*retr(y|ied|ies)/i)
      expect(comments).toMatch(/flag/i)
      const marginSeconds = STALE_PENDING_REVIEW_MINUTES * 60 - seconds
      expect(comments).toContain(`${marginSeconds} seconds`)
    })

    it('counts the attempt being executed, not the attempts already made', async () => {
      // `attemptsMade` is the count BEFORE this attempt, so evidence built from
      // it directly would report the last of three attempts as attempt 2.
      buildWorker()
      mockFindUnique.mockResolvedValue(
        pendingPost({
          id: 'post-attempt',
          user_id: 'user-attempt',
          image_object_path: 'community/post-attempt/session-a.jpg',
        })
      )

      await workerHarness.registeredProcessor!(
        asJob({
          data: { postId: 'post-attempt', uploadSessionId: 'sess-a' },
          opts: { attempts: 3 },
          attemptsMade: 1,
        })
      )

      expect(recordScreening).toHaveBeenCalledWith(
        'pass',
        'published',
        expect.any(Number),
        2
      )
    })

    it('counts a retryable failure separately from any terminal state', async () => {
      // AC 5 wants the per-attempt fact and the final post state legible as two
      // different things. This attempt fails and BullMQ will retry it, so there
      // is a failure to count and no terminal transition to report.
      buildWorker()
      mockFindUnique.mockResolvedValue(
        pendingPost({
          id: 'post-transient',
          user_id: 'user-transient',
          image_object_path: 'community/post-transient/session-b.jpg',
        })
      )
      mockDownload.mockRejectedValueOnce(new Error('Transient network glitch'))

      await expect(
        workerHarness.registeredProcessor!(
          asJob({
            data: { postId: 'post-transient', uploadSessionId: 'sess-b' },
            opts: { attempts: 3 },
            attemptsMade: 0,
          })
        )
      ).rejects.toThrow('Transient network glitch')

      expect(recordAttemptFailure).toHaveBeenCalledWith('error', 1)
      expect(recordScreening).not.toHaveBeenCalled()
      expect(mockPostUpdateMany).not.toHaveBeenCalled()
    })

    it('records the final attempt alongside the review_failed transition', async () => {
      buildWorker()
      mockFindUnique.mockResolvedValue(
        pendingPost({
          id: 'post-last',
          user_id: 'user-last',
          image_object_path: 'community/post-last/session-c.jpg',
        })
      )
      mockDownload.mockRejectedValueOnce(new Error('Permanent failure'))

      await expect(
        workerHarness.registeredProcessor!(
          asJob({
            data: { postId: 'post-last', uploadSessionId: 'sess-c' },
            opts: { attempts: 3 },
            attemptsMade: 2,
          })
        )
      ).rejects.toThrow('Permanent failure')

      expect(recordAttemptFailure).toHaveBeenCalledWith('error', 3)
      expect(mockPostUpdateMany).toHaveBeenCalledWith({
        where: {
          id: 'post-last',
          user_id: expect.any(String) as string,
          status: 'pending_review',
          erasure_requested_at: null,
          anonymized_at: null,
        },
        data: {
          status: 'review_failed',
          moderation_reason: SCREENING_UNAVAILABLE_REASON,
        },
      })
    })

    it('publishes even when the meter throws on every call', async () => {
      // A metrics fault after the post has already published would otherwise
      // escape into the worker's catch, count as a failed attempt, and burn a
      // BullMQ retry on work that is finished.
      const exploding = () => {
        throw new Error('metrics exporter unreachable')
      }
      createCommunityModerationWorker({
        featureFlags: communityRolloutFixture,
        prisma: mockPrisma,
        storage: mockStorage,
        telemetryService: mockTelemetryService,
        engine: new FixtureCommunityModerationEngine({
          textOutcome: { passed: true, reasons: [] },
          imageOutcome: { passed: true, reasons: [], disposition: 'pass' },
        }),
        meter: {
          recordScreenerReadiness: exploding,
          recordScreening: exploding,
          recordAttemptFailure: exploding,
          recordModelHealth: exploding,
        },
      })
      mockFindUnique.mockResolvedValue(
        pendingPost({
          id: 'post-metrics-fault',
          user_id: 'user-metrics',
          image_object_path: 'community/post-metrics-fault/session-e.jpg',
        })
      )

      await expect(
        workerHarness.registeredProcessor!(
          asJob({
            data: { postId: 'post-metrics-fault', uploadSessionId: 'sess-e' },
            opts: { attempts: 3 },
            attemptsMade: 0,
          })
        )
      ).resolves.toBeUndefined()

      expect(mockPostUpdateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: 'published' }),
        })
      )
    })

    it('refuses to publish a screener that contradicts its own disposition', async () => {
      // The fail-closed rule at the seam, exercised through the whole processor:
      // `passed: true` with a `block` disposition must flag, not publish.
      createCommunityModerationWorker({
        featureFlags: communityRolloutFixture,
        prisma: mockPrisma,
        storage: mockStorage,
        telemetryService: mockTelemetryService,
        engine: new FixtureCommunityModerationEngine({
          imageOutcome: { passed: true, reasons: [], disposition: 'block' },
        }),
        meter,
      })
      mockFindUnique.mockResolvedValue(
        pendingPost({
          id: 'post-contradiction',
          user_id: 'user-contradiction',
          image_object_path: 'community/post-contradiction/session-d.jpg',
        })
      )

      await workerHarness.registeredProcessor!(
        asJob({
          data: { postId: 'post-contradiction', uploadSessionId: 'sess-d' },
          opts: { attempts: 3 },
          attemptsMade: 0,
        })
      )

      expect(mockPostUpdateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: 'flagged' }),
        })
      )
      expect(recordScreening).toHaveBeenCalledWith(
        'block',
        'flagged',
        expect.any(Number),
        1
      )
    })
  })

  describe('terminal reason on retry exhaustion', () => {
    it('persists the stable timeout code rather than an error message', async () => {
      createCommunityModerationWorker({
        featureFlags: communityRolloutFixture,
        prisma: mockPrisma,
        storage: mockStorage,
        telemetryService: mockTelemetryService,
        engine: new FixtureCommunityModerationEngine({}),
      })
      mockFindUnique.mockResolvedValue(
        pendingPost({
          id: 'post-wedged',
          user_id: 'user-wedged',
          image_object_path: 'community/post-wedged/session-f.jpg',
        })
      )
      mockDownload.mockRejectedValueOnce(
        new NsfwScreeningError('inference exceeded its ceiling', 'inference_timeout')
      )

      await expect(
        workerHarness.registeredProcessor!(
          asJob({
            data: { postId: 'post-wedged', uploadSessionId: 'sess-f' },
            opts: { attempts: 3 },
            attemptsMade: 2,
          })
        )
      ).rejects.toThrow()

      // A stable code an operator can query, not free text that changes when a
      // library rewords its message.
      expect(mockPostUpdateMany).toHaveBeenCalledWith({
        where: {
          id: 'post-wedged',
          user_id: expect.any(String) as string,
          status: 'pending_review',
          erasure_requested_at: null,
          anonymized_at: null,
        },
        data: { status: 'review_failed', moderation_reason: 'inference_timeout' },
      })
    })

    it('maps every other fault to the deterministic refusal', () => {
      expect(terminalReason(new Error('socket hang up'))).toBe(
        SCREENING_UNAVAILABLE_REASON
      )
      expect(terminalReason('not even an error')).toBe(SCREENING_UNAVAILABLE_REASON)
    })
  })

  describe('defensive branches', () => {
    it('constructs its own fail-closed engine when none is injected', async () => {
      // The zero-argument construction is what production uses, and its default
      // engine refuses every image rather than clearing it.
      const processor = new CommunityModerationProcessor(
        mockPrisma,
        mockStorage,
        mockTelemetryService,
        undefined,
        undefined,
        communityRolloutFixture
      )
      mockFindUnique.mockResolvedValue(
        pendingPost({
          id: 'post-default-engine',
          user_id: 'user-d',
          image_object_path: 'community/post-default-engine/session-d.jpg',
        })
      )

      await processor.process({
        postId: 'post-default-engine',
        uploadSessionId: 'session-d',
      })

      expect(mockPostUpdateMany).toHaveBeenCalledWith({
        where: {
          id: 'post-default-engine',
          user_id: expect.any(String) as string,
          status: 'pending_review',
          erasure_requested_at: null,
          anonymized_at: null,
        },
        data: expect.objectContaining({
          status: 'flagged',
          moderation_reason: 'screening_unavailable',
        }),
      })
    })

    it('throws when a pending post has no object path to screen', async () => {
      mockFindUnique.mockResolvedValue(
        pendingPost({ id: 'post-no-path', user_id: 'user-n', image_object_path: null })
      )

      const processor = createProcessor(new FixtureCommunityModerationEngine())

      await expect(
        processor.process({ postId: 'post-no-path', uploadSessionId: 's' })
      ).rejects.toThrow('missing image_object_path')
    })

    it('terminates at review_failed when the stored declaration is incomplete', async () => {
      mockFindUnique.mockResolvedValue(
        pendingPost({
          id: 'post-no-decl',
          user_id: 'user-d',
          image_object_path: 'community/post-no-decl/session-d.jpg',
          image_checksum: null,
        })
      )

      const processor = createProcessor(new FixtureCommunityModerationEngine())

      await processor.process({ postId: 'post-no-decl', uploadSessionId: 'session-d' })

      expect(mockPostUpdateMany).toHaveBeenCalledWith({
        where: {
          id: 'post-no-decl',
          user_id: expect.any(String) as string,
          status: 'pending_review',
          erasure_requested_at: null,
          anonymized_at: null,
        },
        data: {
          status: 'review_failed',
          moderation_reason: 'IMAGE_DECLARATION_MISSING',
        },
      })
    })

    it('emits nothing when another worker already moved the post on', async () => {
      // The guarded update matching zero rows means a concurrent worker won;
      // emitting here would double-count a publication.
      mockFindUnique.mockResolvedValue(
        pendingPost({
          id: 'post-raced',
          user_id: 'user-r',
          image_object_path: 'community/post-raced/session-r.jpg',
        })
      )
      mockPostUpdateMany.mockResolvedValueOnce({ count: 0 })

      const processor = createProcessor(
        new FixtureCommunityModerationEngine({
          textOutcome: { passed: true, reasons: [] },
          imageOutcome: { passed: true, reasons: [] },
        })
      )

      await processor.process({ postId: 'post-raced', uploadSessionId: 'session-r' })

      expect(mockCaptureEvent).not.toHaveBeenCalled()
      expect(mockOutboxUpdateMany).not.toHaveBeenCalled()
    })

    it('writes no moderation event when the flag update loses its race', async () => {
      mockFindUnique.mockResolvedValue(
        pendingPost({
          id: 'post-raced-flag',
          user_id: 'user-r',
          image_object_path: 'community/post-raced-flag/session-r.jpg',
        })
      )
      mockPostUpdateMany.mockResolvedValueOnce({ count: 0 })

      const processor = createProcessor(
        new FixtureCommunityModerationEngine({
          textOutcome: { passed: false, reasons: ['profanity'] },
          imageOutcome: { passed: true, reasons: [] },
        })
      )

      await processor.process({ postId: 'post-raced-flag', uploadSessionId: 'session-r' })

      expect(mockModerationEventCreate).not.toHaveBeenCalled()
      expect(mockOutboxUpdateMany).not.toHaveBeenCalled()
    })

    it('does not stamp the outbox when markFailed finds nothing pending', async () => {
      const processor = createProcessor(new FixtureCommunityModerationEngine())
      mockPostUpdateMany.mockResolvedValueOnce({ count: 0 })

      await processor.markFailed('post-terminal', 'already terminal', { generation: 0 })

      expect(mockOutboxUpdateMany).not.toHaveBeenCalled()
    })

    it('flags with a generic reason when the engine returns no reasons', async () => {
      mockFindUnique.mockResolvedValue(
        pendingPost({
          id: 'post-silent',
          user_id: 'user-s',
          image_object_path: 'community/post-silent/session-s.jpg',
        })
      )

      const processor = createProcessor(
        new FixtureCommunityModerationEngine({
          textOutcome: { passed: false, reasons: [] },
          imageOutcome: { passed: true, reasons: [] },
        })
      )

      await processor.process({ postId: 'post-silent', uploadSessionId: 'session-s' })

      expect(mockPostUpdateMany).toHaveBeenCalledWith({
        where: {
          id: 'post-silent',
          user_id: expect.any(String) as string,
          status: 'pending_review',
          erasure_requested_at: null,
          anonymized_at: null,
        },
        data: expect.objectContaining({ moderation_reason: 'flagged_by_screening' }),
      })
    })

    it('keeps the request alive when the published telemetry emit throws', async () => {
      mockFindUnique.mockResolvedValue(
        pendingPost({
          id: 'post-telemetry',
          user_id: 'user-t',
          image_object_path: 'community/post-telemetry/session-t.jpg',
        })
      )
      mockCaptureEvent.mockRejectedValueOnce(new Error('PostHog down'))

      const processor = createProcessor(
        new FixtureCommunityModerationEngine({
          textOutcome: { passed: true, reasons: [] },
          imageOutcome: { passed: true, reasons: [] },
        })
      )

      await expect(
        processor.process({ postId: 'post-telemetry', uploadSessionId: 'session-t' })
      ).resolves.toBeUndefined()
    })

    it('rejects when the wrapped work outlives its timeout', async () => {
      // Without this ceiling a hung download leaves the job running forever, so
      // BullMQ never fails it and `markFailed` never runs.
      //
      // A one-millisecond budget on purpose: the guard's behaviour is what is
      // under test, and burning the real twenty seconds of wall clock to watch
      // it would add cost and no evidence.
      await expect(
        withModerationTimeout(new Promise(() => undefined), 1, 'test work')
      ).rejects.toThrow('test work timed out after 1ms')
    })

    it('resolves the wrapped work when it finishes inside the budget', async () => {
      await expect(
        withModerationTimeout(Promise.resolve('done'), 1_000, 'test work')
      ).resolves.toBe('done')
    })

    it('pins the three stage budgets so a change to any is a visible diff', () => {
      // These are operational promises, not tuning knobs: they bound how long a
      // post can sit in `pending_review` before the stale sweep has to rescue
      // it, so moving one silently changes an author-visible guarantee.
      expect(MODERATION_DOWNLOAD_TIMEOUT_MS).toBe(20_000)
      expect(MODERATION_NORMALIZATION_TIMEOUT_MS).toBe(30_000)
      expect(MODERATION_SCREENING_TIMEOUT_MS).toBe(30_000)
    })

    it('marks failed when a job with no configured attempt count fails', async () => {
      // `job.opts.attempts` is optional in BullMQ's type; the default of three
      // is what the queue config actually sets.
      mockFindUnique.mockResolvedValue(
        pendingPost({
          id: 'post-no-attempts',
          user_id: 'user-a',
          image_object_path: 'community/post-no-attempts/session-a.jpg',
        })
      )
      mockDownload.mockRejectedValueOnce(new Error('Permanent failure'))

      createCommunityModerationWorker({
        featureFlags: communityRolloutFixture,
        prisma: mockPrisma,
        storage: mockStorage,
        telemetryService: mockTelemetryService,
      })

      await expect(
        workerHarness.registeredProcessor!(
          asJob({
            data: { postId: 'post-no-attempts', uploadSessionId: 'sess-a' },
            opts: {} as { attempts: number },
            attemptsMade: 2,
          })
        )
      ).rejects.toThrow('Permanent failure')

      expect(mockPostUpdateMany).toHaveBeenCalledWith({
        where: {
          id: 'post-no-attempts',
          user_id: expect.any(String) as string,
          status: 'pending_review',
          erasure_requested_at: null,
          anonymized_at: null,
        },
        data: {
          status: 'review_failed',
          moderation_reason: SCREENING_UNAVAILABLE_REASON,
        },
      })
    })

    it('reports a non-Error rejection with its own fallback message', async () => {
      mockFindUnique.mockResolvedValue(
        pendingPost({
          id: 'post-string-throw',
          user_id: 'user-a',
          image_object_path: 'community/post-string-throw/session-a.jpg',
        })
      )
      mockDownload.mockRejectedValueOnce('not an error object')

      createCommunityModerationWorker({
        featureFlags: communityRolloutFixture,
        prisma: mockPrisma,
        storage: mockStorage,
        telemetryService: mockTelemetryService,
      })

      await expect(
        workerHarness.registeredProcessor!(
          asJob({
            data: { postId: 'post-string-throw', uploadSessionId: 'sess-a' },
            opts: { attempts: 3 },
            attemptsMade: 2,
          })
        )
      ).rejects.toBe('not an error object')

      expect(mockPostUpdateMany).toHaveBeenCalledWith({
        where: {
          id: 'post-string-throw',
          user_id: expect.any(String) as string,
          status: 'pending_review',
          erasure_requested_at: null,
          anonymized_at: null,
        },
        data: {
          status: 'review_failed',
          moderation_reason: SCREENING_UNAVAILABLE_REASON,
        },
      })
    })
  })
})
