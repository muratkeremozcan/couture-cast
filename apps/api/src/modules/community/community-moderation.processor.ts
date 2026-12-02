import { FeatureFlagsService } from '../feature-flags/feature-flags.service.js'
import { assertCommunityDatabaseAccess } from './community-access.service.js'
// Story 6.1 Task 4: BullMQ processor for automated community content moderation.
// Implements ADR-013 transactional content screening, publishing, flagging,
// SLA alert recording, and retry exhaustion handling.
import {
  Inject,
  Injectable,
  Logger,
  Optional,
  ForbiddenException,
  ServiceUnavailableException,
} from '@nestjs/common'
import {
  COMMUNITY_BAN_MARKER_PREFIX,
  communityImageValidationCodeSchema,
  SCREENING_HOLD_SLA_MS,
} from '@couture/api-client/contracts/http'
import {
  PrismaClient,
  type ClimateBand,
  type LookbookPost,
  type Prisma,
} from '@prisma/client'
import {
  TelemetryService,
  type TelemetryPropertiesMap,
} from '../telemetry/telemetry.service.js'
import {
  SupabaseCommunityStorageAdapter,
  type CommunityStorage,
} from './community-storage.adapter.js'
import {
  type CommunityModerationEngine,
  type CommunityModerationResult,
  DefaultCommunityModerationEngine,
} from './community-moderation.engine.js'
import {
  COMMUNITY_MODERATION_LOG_EVENTS,
  createOpenTelemetryCommunityModerationMeter,
  createSafeCommunityModerationMeter,
  type CommunityModerationMeter,
  type ModerationOutcome,
} from './community-moderation.telemetry.js'
import {
  communityModerationJobGeneration,
  type CommunityModerationJob,
} from './community-moderation.queue.js'
import {
  communitySubjectToken,
  isCommunityCanaryUser,
  postDedupeKey,
} from './community-analytics.js'
import { buildCommunityContentSnapshot } from './community-audit-snapshot.js'
import {
  CommunityImageValidationError,
  verifyAndNormalizeCommunityImage,
  type CommunityMimeType,
  verifyCommunityImage,
} from './community-image-validation.js'
import { interactiveTransaction } from '../../prisma/prisma-client.js'
import { createHash } from 'node:crypto'

/**
 * Hard ceilings on the three bounded stages a screening job runs: the image
 * download, the normalization that verifies, re-encodes and uploads it, and the
 * screening itself. Without them a hung download, a stuck upload or a wedged
 * model leaves the job running forever: BullMQ never fails it, so the worker's
 * catch never runs, `markFailed` never fires, and the post sits in
 * `pending_review` with no author recovery state. The maintenance sweep is the
 * second line of defence; these are the first. `communityCrashRecoveryMs` sums
 * all three per attempt.
 */
export const MODERATION_DOWNLOAD_TIMEOUT_MS = 20_000
export const MODERATION_NORMALIZATION_TIMEOUT_MS = 30_000
export const MODERATION_SCREENING_TIMEOUT_MS = 30_000

/** Minutes an operator has to see a flagged post, per the moderation SLA. */
const FLAGGED_ALERT_SLA_MINUTES = 5
const FLAGGED_REVIEW_SLA_MINUTES = SCREENING_HOLD_SLA_MS / 60_000

/**
 * Which BullMQ attempt is executing, so a metric and an evidence line can tell a
 * first try from the last one. Optional because the processor is also driven
 * directly by the integration suite, where there is no BullMQ job to ask.
 */
export interface CommunityModerationAttemptContext {
  attempt: number
  maxAttempts: number
}

/**
 * The identity persisted on the post and its moderation event: which text
 * engine ran and which image engine ran.
 *
 * NO SEPARATE POLICY SEGMENT, deliberately. Each half already names the policy:
 * `deriveScreeningIdentity` builds the policy version and the first twelve
 * characters of its hash into the text version, and the image screener's
 * `composeEngineVersion` builds the same hash beside the verified model digest.
 * Appending `image.policyVersion` here would state the same fact a third time.
 * That field stays on the result for the bounded evaluation payload and the
 * operational metrics, where it is read as data rather than composed into an
 * identity.
 *
 * A fixture keeps its `-fixture` marker because the screener that produced the
 * verdict put it there, which is what makes a persisted
 * `moderation_engine_version` answer "was this really screened".
 */
export function buildModerationEngineVersion(result: CommunityModerationResult): string {
  return `${result.engineVersions.text};${result.engineVersions.image}`
}

export async function withModerationTimeout<T>(
  work: Promise<T>,
  timeoutMs: number,
  label: string
): Promise<T> {
  let timer: NodeJS.Timeout | undefined
  try {
    return await Promise.race([
      work,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(
          () => reject(new Error(`${label} timed out after ${timeoutMs}ms`)),
          timeoutMs
        )
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}

/**
 * The reason a flag persists when screening flagged the post without naming a
 * reason code.
 */
export const FLAGGED_BY_SCREENING_REASON = 'flagged_by_screening'

@Injectable()
export class CommunityModerationProcessor {
  private readonly logger = new Logger(CommunityModerationProcessor.name)
  private readonly moderationEngine: CommunityModerationEngine
  private readonly meter: CommunityModerationMeter

  constructor(
    @Inject(PrismaClient)
    private readonly prisma: PrismaClient,
    @Inject(SupabaseCommunityStorageAdapter)
    private readonly storage: CommunityStorage,
    @Inject(TelemetryService)
    private readonly telemetryService: TelemetryService,
    @Optional()
    engine?: CommunityModerationEngine,
    @Optional()
    meter?: CommunityModerationMeter,
    @Optional()
    @Inject(FeatureFlagsService)
    private readonly flags?: Pick<FeatureFlagsService, 'getFeatureFlag'>
  ) {
    this.moderationEngine = engine ?? new DefaultCommunityModerationEngine()
    // Wrapped even when one is injected. A metrics fault after a post has
    // already published would otherwise escape into the worker's catch, count
    // as a failed attempt and burn a BullMQ retry on work that is finished.
    this.meter = createSafeCommunityModerationMeter(
      meter ?? createOpenTelemetryCommunityModerationMeter()
    )
  }

  async process(
    jobData: CommunityModerationJob,
    context?: CommunityModerationAttemptContext
  ): Promise<void> {
    const attempt = context?.attempt ?? 1
    try {
      await this.screenPost(jobData, context, attempt)
    } catch (error) {
      // Every throw out of this processor is an attempt BullMQ will either
      // retry or exhaust, and AC 5 wants those counted separately from the
      // post's final state. One place to count them means a new throw site
      // cannot forget.
      this.meter.recordAttemptFailure('error', attempt)
      throw error
    }
  }

  private async screenPost(
    jobData: CommunityModerationJob,
    context: CommunityModerationAttemptContext | undefined,
    attempt: number
  ): Promise<void> {
    const { postId, platform } = jobData
    const generation = communityModerationJobGeneration(jobData)
    const startedAt = Date.now()

    const post = await this.prisma.lookbookPost.findUnique({
      where: { id: postId },
    })

    if (!post) {
      this.logger.warn({ postId }, 'LookbookPost not found for moderation')
      return
    }

    if (post.status !== 'pending_review') {
      this.logger.debug(
        { postId: post.id, status: post.status },
        'LookbookPost is not in pending_review status; skipping moderation'
      )
      return
    }

    // Recovery can return this post to `pending_review` under a newer generation, and then the
    // status alone makes old work look current. Old work stops here and changes nothing.
    if ((await this.currentGeneration(post.id)) !== generation) {
      this.logger.debug(
        { postId: post.id, generation },
        'Moderation job lost its generation; skipping'
      )
      return
    }

    if (!post.image_object_path) {
      throw new Error(`LookbookPost ${post.id} missing image_object_path`)
    }

    // Transient errors propagate so BullMQ retries; a hang becomes an error
    // rather than an indefinite wait.
    const rawBytes = await withModerationTimeout(
      this.storage.download(post.image_object_path),
      MODERATION_DOWNLOAD_TIMEOUT_MS,
      'community image download'
    )

    // Verify what was actually uploaded against what the client declared, then
    // orient/decode/re-encode before anything screens or publishes it. A failure
    // here is the author's to fix, not a moderation verdict, so it terminates at
    // `review_failed` rather than `flagged`.
    let imageBuffer: Buffer
    try {
      const normalized = await withModerationTimeout(
        this.normalizeUpload(post, post.image_object_path, rawBytes, generation),
        MODERATION_NORMALIZATION_TIMEOUT_MS,
        'community image verification'
      )
      if (!normalized) return
      imageBuffer = normalized
    } catch (error) {
      if (error instanceof CommunityImageValidationError) {
        await this.markFailed(post.id, error.code, { ...context, generation })
        this.meter.recordScreening(
          'review',
          'review_failed',
          Date.now() - startedAt,
          attempt
        )
        return
      }
      throw error
    }

    const screeningResult = await withModerationTimeout(
      this.moderationEngine.moderatePost({
        ...(post.title != null ? { title: post.title } : {}),
        caption: post.caption,
        altText: post.alt_text,
        locale: post.locale,
        imageBuffer,
      }),
      MODERATION_SCREENING_TIMEOUT_MS,
      'community content screening'
    )

    const engineVersion = buildModerationEngineVersion(screeningResult)
    const outcome: ModerationOutcome =
      screeningResult.outcome === 'passed' ? 'published' : 'flagged'

    if (screeningResult.outcome === 'passed') {
      await this.publishPost({
        postId: post.id,
        userId: post.user_id,
        climateBand: post.climate_band,
        challengeId: post.challenge_id,
        engineVersion,
        platform,
        post,
        generation,
      })
    } else {
      await this.flagPost(
        post.id,
        post.user_id,
        screeningResult,
        engineVersion,
        post,
        generation
      )
    }

    // Disposition, duration and attempt only. No post id, no author, no object
    // path, no caption: these are attributes on a time series, and every one of
    // them would be both a privacy leak and unbounded cardinality.
    this.meter.recordScreening(
      screeningResult.image.disposition ??
        (screeningResult.image.passed ? 'pass' : 'review'),
      outcome,
      Date.now() - startedAt,
      attempt
    )
    this.logger.debug(
      {
        event: COMMUNITY_MODERATION_LOG_EVENTS.screeningCompleted,
        postId: post.id,
        outcome,
        disposition: screeningResult.image.disposition ?? null,
        engineVersion,
        attempt,
        maxAttempts: context?.maxAttempts ?? null,
        durationMs: Date.now() - startedAt,
      },
      'Community screening attempt completed'
    )
  }

  private async emit<
    T extends 'community_post_published' | 'community_challenge_participated',
  >(
    userId: string,
    eventType: T,
    postId: string,
    // Typed FROM the telemetry map rather than hand-declared. The hand-written
    // shape here silently omitted `challengeId` when the participation event
    // gained it, and until the event schemas gained `.strict()` an extra or
    // missing key would have been stripped at the boundary rather than
    // reported. Deriving the type means a field added to an event is a compile
    // error at this call site instead of an emission that is quietly wrong.
    properties: TelemetryPropertiesMap[T]
  ): Promise<void> {
    // The operations canary is not a member; its publications stay out of the
    // beta's analytics.
    if (isCommunityCanaryUser(userId)) return
    try {
      await this.telemetryService.captureEvent(userId, eventType, properties)
    } catch (err) {
      this.logger.warn({ error: err, postId, eventType }, 'Failed to emit telemetry')
    }
  }

  /** A post without an outbox row is at generation 0. */
  private async currentGeneration(postId: string): Promise<number> {
    const row = await this.prisma.communityModerationOutbox.findUnique({
      where: { post_id: postId },
      select: { generation: true },
    })
    return row?.generation ?? 0
  }

  /**
   * True while `generation` is current. This takes the outbox row lock, which recovery needs to
   * re-arm the post, so the answer holds until the settling transaction ends.
   */
  private async holdsGeneration(
    tx: Prisma.TransactionClient,
    postId: string,
    generation: number
  ): Promise<boolean> {
    const [row] = await tx.$queryRaw<
      { generation: number }[]
    >`SELECT generation FROM "CommunityModerationOutbox" WHERE post_id = ${postId} FOR UPDATE`
    return (row?.generation ?? 0) === generation
  }

  /**
   * Verifies the bytes against the row's declarations, re-encodes them once, and writes them back
   * with the checksum, byte size and MIME that describe what is stored.
   *
   * Storage and the row cannot change together, so the row records the coming write first. A worker
   * lost between the two leaves bytes matching the pending declaration, and whoever screens next
   * finishes the work without re-encoding. Bytes matching neither declaration still fail.
   *
   * Returns null when this work lost the post: whoever owns it now owns the object and its
   * declarations, so this work stops without touching either.
   */
  private async normalizeUpload(
    post: LookbookPost,
    objectPath: string,
    rawBytes: Buffer,
    generation: number
  ): Promise<Buffer | null> {
    const match = await this.matchStoredBytes(post, rawBytes)
    const { byteSize, mimeType, sha256 } = match.declaration
    if (!byteSize || !mimeType || !sha256) {
      throw new CommunityImageValidationError(
        communityImageValidationCodeSchema.enum.IMAGE_DECLARATION_MISSING
      )
    }

    const declaration = { byteSize, mimeType: mimeType as CommunityMimeType, sha256 }
    if (match.state === 'normalized') {
      await verifyCommunityImage(rawBytes, declaration)
      return rawBytes
    }
    if (match.state === 'pending') {
      const verified = await verifyCommunityImage(rawBytes, declaration)
      return this.settleNormalization({
        post,
        objectPath,
        generation,
        mimeType: verified.mimeType,
        sha256,
        byteSize,
        bytes: rawBytes,
      })
    }

    const normalized = await verifyAndNormalizeCommunityImage(rawBytes, declaration)
    if (normalized.sha256 === sha256) return normalized.bytes

    // Before the reservation: every write this reservation permits has to start before this expires.
    const capability = await this.storage.createOverwriteCapability(objectPath)
    const reserved = await this.withImageOwnership(
      post,
      objectPath,
      generation,
      async (tx) => {
        await tx.lookbookPost.update({
          where: { id: post.id },
          data: {
            image_pending_checksum: normalized.sha256,
            image_pending_byte_size: normalized.byteSize,
          },
        })
      }
    )
    if (reserved !== 'owner') return null

    await this.storage.upload(
      objectPath,
      normalized.bytes,
      normalized.mimeType,
      capability
    )
    return this.settleNormalization({
      post,
      objectPath,
      generation,
      mimeType: normalized.mimeType,
      sha256: normalized.sha256,
      byteSize: normalized.byteSize,
      bytes: normalized.bytes,
    })
  }

  /**
   * Which declaration describes these bytes. The row read before the download can be older than the
   * bytes, so a miss reads it again; a miss on both reports against the current row, which fails.
   */
  private async matchStoredBytes(post: LookbookPost, bytes: Buffer) {
    const sha256 = createHash('sha256').update(bytes).digest('hex')
    const read = (row: LookbookPost) => {
      if (row.image_checksum === sha256)
        return row.image_normalized_at ? ('normalized' as const) : ('declared' as const)
      return row.image_pending_checksum === sha256 ? ('pending' as const) : null
    }
    const declarationOf = (row: LookbookPost, state: ReturnType<typeof read>) => ({
      state,
      declaration: {
        byteSize: state === 'pending' ? row.image_pending_byte_size : row.image_byte_size,
        mimeType: row.image_content_type,
        sha256: state === 'pending' ? row.image_pending_checksum : row.image_checksum,
      },
    })
    const state = read(post)
    if (state) return declarationOf(post, state)
    const current =
      (await this.prisma.lookbookPost.findUnique({ where: { id: post.id } })) ?? post
    return declarationOf(current, read(current))
  }

  /** Publishes the stored bytes' declarations, unless this work has lost the post. */
  private async settleNormalization(params: {
    post: LookbookPost
    objectPath: string
    generation: number
    sha256: string
    byteSize: number
    mimeType: string
    bytes: Buffer
  }): Promise<Buffer | null> {
    const { post, objectPath, generation, sha256, byteSize, mimeType, bytes } = params
    const settled = await this.withImageOwnership(
      post,
      objectPath,
      generation,
      async (tx) => {
        await tx.lookbookPost.update({
          where: { id: post.id },
          data: {
            image_checksum: sha256,
            image_byte_size: byteSize,
            image_content_type: mimeType,
            image_pending_checksum: null,
            image_pending_byte_size: null,
            image_normalized_at: new Date(),
          },
        })
      }
    )
    if (settled === 'released') {
      // Only here does nothing else own the object: a completed late upload cannot restore erased
      // metadata or retain its object.
      await this.storage.remove([objectPath])
      throw new Error('Community normalization ownership expired.')
    }
    return settled === 'owner' ? bytes : null
  }

  /**
   * Runs `write` if this generation still owns the post's image. `released` means nothing owns the
   * object any more; `superseded` means a newer generation or a moderator does.
   */
  private async withImageOwnership(
    post: LookbookPost,
    objectPath: string,
    generation: number,
    write: (tx: Prisma.TransactionClient) => Promise<void>
  ): Promise<'owner' | 'released' | 'superseded'> {
    return interactiveTransaction(this.prisma, async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('community_member:' || ${post.user_id}))`
      await tx.$queryRaw`SELECT id FROM "LookbookPost" WHERE id = ${post.id} FOR UPDATE`
      const owner = await this.holdsGeneration(tx, post.id, generation)
      const row = await tx.lookbookPost.findUnique({ where: { id: post.id } })
      if (
        !row ||
        row.user_id !== post.user_id ||
        row.image_object_path !== objectPath ||
        row.erasure_requested_at ||
        row.anonymized_at ||
        row.status === 'withdrawn'
      )
        return 'released' as const
      // A ban can hold the post mid-upload. It may return to screening, so its object and
      // declaration must keep describing the same bytes.
      const held =
        row.status === 'flagged' &&
        row.moderation_reason?.startsWith(COMMUNITY_BAN_MARKER_PREFIX)
      if (!owner || (row.status !== 'pending_review' && !held))
        return 'superseded' as const
      await write(tx)
      return 'owner' as const
    })
  }

  private async publishPost(params: {
    postId: string
    userId: string
    climateBand: ClimateBand | null
    challengeId: string | null
    engineVersion: string
    platform: 'web' | 'mobile' | undefined
    post: LookbookPost
    generation: number
  }): Promise<void> {
    const {
      postId,
      userId,
      climateBand,
      challengeId,
      engineVersion,
      platform,
      post,
      generation,
    } = params
    const canary = isCommunityCanaryUser(userId)
    if (!canary && !(await this.flags?.getFeatureFlag('community_write_enabled', userId)))
      throw new ServiceUnavailableException('Community publication is unavailable.')
    const publishedAt = new Date()
    const updated = await interactiveTransaction(this.prisma, async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('community_member:' || ${userId}))`
      await tx.$queryRaw`SELECT id FROM "LookbookPost" WHERE id = ${postId} FOR UPDATE`
      if (!(await this.holdsGeneration(tx, postId, generation))) return false
      if (!canary) {
        try {
          await assertCommunityDatabaseAccess(tx, userId)
        } catch (error) {
          if (!(error instanceof ForbiddenException)) throw error
          await tx.lookbookPost.updateMany({
            where: { id: postId, status: 'pending_review' },
            data: { status: 'consent_suspended' },
          })
          return false
        }
      }
      const updateResult = await tx.lookbookPost.updateMany({
        where: {
          id: postId,
          user_id: userId,
          status: 'pending_review',
          erasure_requested_at: null,
          anonymized_at: null,
        },
        data: {
          status: 'published',
          published_at: publishedAt,
          moderation_reason: null,
          moderation_engine_version: engineVersion,
        },
      })

      if (updateResult.count === 1) {
        // A PASSING VERDICT USED TO WRITE NO AUDIT ROW AT ALL. Only `flagPost`
        // and `recordReport` created `ModerationEvent`s, so the moderation trail
        // recorded refusals and nothing else: there was no way to answer "was
        // this post ever screened, by what, and when" for anything that
        // published, which is every post a reader can actually see. The row
        // carries the engine version so a later model regression can be scoped
        // to exactly the posts the bad version cleared.
        // NO `subject_alias` HERE, DELIBERATELY. The report path denormalizes the
        // author's pseudonym because a report is about someone's conduct and has
        // to stay attributable once erasure nulls `post_id`. A machine verdict is
        // about the CONTENT, and nothing queries these rows by author, so
        // resolving an alias would mean injecting the repository into the worker
        // composition to mint a pseudonym no reader ever asks for.
        await tx.moderationEvent.create({
          data: {
            post_id: postId,
            action: 'screening_passed',
            reason: engineVersion,
            image_object_path: post.image_object_path,
            content_snapshot: buildCommunityContentSnapshot(post, publishedAt),
            created_at: publishedAt,
          },
        })

        await tx.communityModerationOutbox.updateMany({
          where: { post_id: postId, generation },
          data: { dispatched_at: publishedAt },
        })
      }
      return updateResult.count === 1
    })

    if (!updated) {
      return
    }

    // This runs inside a BullMQ job that retries, so both events carry a
    // deterministic dedupe key derived from the post. A redelivery that
    // double-counted a publication would corrupt the beta gate's own inputs.
    await this.emit(userId, 'community_post_published', postId, {
      platform: platform ?? 'web',
      dedupeKey: postDedupeKey(postId, 'community_post_published'),
      climateBand,
    })

    if (challengeId) {
      // Keyed on the challenge and the author, so the sink counts unique
      // published participants no matter how many posts one author submits. The
      // author is the HMAC token, never the raw id: this event is pseudonymous
      // and `dedupe_key` travels to the sink as a plain property, so a raw id
      // would put the pseudonym and the identity beside each other on one row.
      await this.emit(userId, 'community_challenge_participated', postId, {
        platform: platform ?? 'web',
        dedupeKey: postDedupeKey(
          `${challengeId}:${communitySubjectToken(userId)}`,
          'community_challenge_participated'
        ),
        // The challenge as a first-class dimension. It used to be legible only
        // inside the dedupe key, which is opaque to the sink by design and free
        // to change shape -- and the key's shape has just changed, so without
        // this field the beta gate would have lost the ability to attribute
        // participation to a challenge at all.
        challengeId,
        climateBand,
      })
    }

    this.logger.log(
      { postId, publishedAt },
      'LookbookPost passed content screening and was published'
    )
  }

  private async flagPost(
    postId: string,
    userId: string,
    screeningResult: CommunityModerationResult,
    engineVersion: string,
    post: LookbookPost,
    generation: number
  ): Promise<void> {
    const reason = screeningResult.reasons.join(', ') || FLAGGED_BY_SCREENING_REASON
    const flaggedAt = new Date()

    const settled = await interactiveTransaction(this.prisma, async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('community_member:' || ${userId}))`
      await tx.$queryRaw`SELECT id FROM "LookbookPost" WHERE id = ${postId} FOR UPDATE`
      if (!(await this.holdsGeneration(tx, postId, generation))) return false
      const updateResult = await tx.lookbookPost.updateMany({
        where: {
          id: postId,
          user_id: userId,
          status: 'pending_review',
          erasure_requested_at: null,
          anonymized_at: null,
        },
        data: {
          status: 'flagged',
          moderation_reason: reason,
          moderation_engine_version: engineVersion,
        },
      })

      if (updateResult.count !== 1) {
        return false
      }

      await tx.moderationEvent.create({
        data: {
          post_id: postId,
          action: 'flagged',
          reason,
          image_object_path: post.image_object_path,
          content_snapshot: buildCommunityContentSnapshot(post, flaggedAt),
          created_at: flaggedAt,
        },
      })

      // Story 6.11 D11: the flagged post enters the moderator queue the way a held comment does,
      // as a null-reporter report with a real due time. The canary is not a member and never
      // reaches a human reviewer. An existing alias is copied and a read never creates one.
      if (!isCommunityCanaryUser(userId)) {
        const alias = await tx.communityAlias.findUnique({
          where: { user_id: userId },
          select: { alias: true },
        })
        await tx.communityPostReport.create({
          data: {
            post_id: postId,
            reason: 'inappropriate_content',
            origin: 'screening',
            content_snapshot: buildCommunityContentSnapshot(post, flaggedAt),
            subject_alias: alias?.alias ?? null,
            image_object_path: post.image_object_path,
            sla_due_at: new Date(flaggedAt.getTime() + SCREENING_HOLD_SLA_MS),
            created_at: flaggedAt,
          },
        })
      }

      // The outbox row is stamped on EVERY terminal branch, not only the
      // published one. Leaving it unstamped here meant the outbox dispatcher
      // re-enqueued every flagged post forever, because `dispatched_at IS NULL`
      // is the dispatcher's only claim predicate.
      await tx.communityModerationOutbox.updateMany({
        where: { post_id: postId, generation },
        data: { dispatched_at: flaggedAt },
      })
      return true
    })
    if (!settled) return

    this.logger.warn(
      {
        event: 'community_moderation_flagged_sla_alert',
        postId,
        userId,
        reasons: screeningResult.reasons,
        reason,
        textVerdict: {
          passed: screeningResult.text.passed,
          reasons: screeningResult.text.reasons,
          engineVersion: screeningResult.text.engineVersion,
        },
        imageVerdict: {
          passed: screeningResult.image.passed,
          reasons: screeningResult.image.reasons,
          engineVersion: screeningResult.image.engineVersion,
          score: screeningResult.image.score,
        },
        flaggedAt: flaggedAt.toISOString(),
        slaTargetMinutes: FLAGGED_ALERT_SLA_MINUTES,
        slaReviewDeadlineMinutes: FLAGGED_REVIEW_SLA_MINUTES,
      },
      'Post flagged by automated content screening; moderation queue 5-minute SLA alert recorded'
    )
  }

  /**
   * If retry attempts are exhausted, transitions status to review_failed with
   * reason. The outbox row is stamped here too, for the same reason it is
   * stamped on the flagged branch. Old work's failure changes nothing: it says nothing about the
   * generation that replaced it.
   */
  async markFailed(
    postId: string,
    reason: string,
    context: Partial<CommunityModerationAttemptContext> & { generation: number }
  ): Promise<void> {
    const { generation } = context
    const failedAt = new Date()
    const source = await this.prisma.lookbookPost.findUnique({ where: { id: postId } })
    if (!source) return
    const settled = await interactiveTransaction(this.prisma, async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('community_member:' || ${source.user_id}))`
      await tx.$queryRaw`SELECT id FROM "LookbookPost" WHERE id = ${postId} FOR UPDATE`
      if (!(await this.holdsGeneration(tx, postId, generation))) return false
      const updateResult = await tx.lookbookPost.updateMany({
        where: {
          id: postId,
          user_id: source.user_id,
          status: 'pending_review',
          erasure_requested_at: null,
          anonymized_at: null,
        },
        data: {
          status: 'review_failed',
          moderation_reason: reason,
        },
      })

      if (updateResult.count !== 1) {
        return false
      }

      await tx.communityModerationOutbox.updateMany({
        where: { post_id: postId, generation },
        data: { dispatched_at: failedAt },
      })
      return true
    })
    if (!settled) return

    this.logger.error(
      {
        event: 'community_moderation_review_failed',
        postId,
        reason,
        attempt: context.attempt ?? null,
        maxAttempts: context.maxAttempts ?? null,
      },
      'Post moderation retry attempts exhausted; status transitioned to review_failed'
    )
  }
}
