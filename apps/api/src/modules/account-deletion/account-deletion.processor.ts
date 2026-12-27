// Story 8.17 owner: the worker half of account deletion, one persisted step at a time.
import {
  isWardrobePathSegment,
  parseWardrobeHeldObjectPath,
  parseWardrobeObjectPath,
  parseWardrobeStagingObjectPath,
} from '@couture/utils'
import {
  Prisma,
  type AccountDeletionRequest,
  type GarmentItem,
  type PrismaClient,
} from '@prisma/client'
import { createBaseLogger } from '../../logger/pino.config.js'
import { interactiveTransaction } from '../../prisma/prisma-client.js'
import type { SupabaseAuthAdmin } from '../auth/supabase-auth-admin.js'
import {
  lockPaletteProfile,
  selfieObjectsToRemove,
  selfieRemovalHorizon,
} from '../commerce/palette-selfie-lifecycle.js'
import { ACCOUNT_DELETED, withMemberBillingLock } from '../commerce/member-billing.js'
import { communityPrivacyTransaction } from '../community/community-privacy.js'
import {
  WardrobeObjectDeletionOutbox,
  type WardrobeDeletionReason,
} from '../wardrobe/wardrobe-object-deletion.outbox.js'
import {
  STAGED_UPLOAD_RETENTION_MS,
  type WardrobeRetentionService,
} from '../wardrobe/wardrobe-retention.service.js'
import {
  lockSilhouetteProfile,
  myFormObjectsToRemove,
  myFormRemovalHorizon,
} from '../wardrobe/wardrobe-silhouette.service.js'
import type { SupabaseWardrobeStorageAdapter } from '../wardrobe/wardrobe-storage.adapter.js'
import {
  DELETION_DEADLINE_MS,
  DELETION_RUN_BUDGET_MS,
  DELETION_STEPS,
  DELETION_STUCK_ATTEMPTS,
  REVOKED_IDENTITY_MS,
  deletionBackoffMs,
} from './account-deletion.policy.js'
import { removeRecentMentions, scanMentions } from './account-deletion-mentions.js'
import { deleteMemberRows, guardMemberDeletion } from './account-deletion-rows.js'

/** Many rows can go in one transaction; the community locks it holds bound how long it may take. */
const ROWS_TRANSACTION = { timeout: 60_000, maxWait: 5_000 }

export type AccountDeletionDeps = {
  prisma: PrismaClient
  authAdmin: Pick<SupabaseAuthAdmin, 'deleteUser'>
  /** Runs inside the member's billing lock and reads through that transaction alone. */
  billing: {
    eraseProcessorData(
      db: Pick<Prisma.TransactionClient, 'billingCustomer'>,
      userId: string
    ): Promise<void>
  }
  retention: Pick<WardrobeRetentionService, 'requestDeletion'>
  storage: Pick<SupabaseWardrobeStorageAdapter, 'listMemberObjects' | 'remove'>
  /** Measures how long a run has taken; a test sets it. */
  clock?: () => number
  /** Rows one step of the search through shared JSON reads; a test makes it small. */
  scanPageSize?: number
}

/** A photo could not be removed from storage. The outbox keeps the key and tries it again. */
class ObjectRemovalFailedError extends Error {
  constructor() {
    super('A member object could not be removed')
    this.name = 'ObjectRemovalFailedError'
  }
}

export type AccountDeletionRunResult = {
  completed: number
  waiting: number
  held: number
  failed: number
  overdue: number
}

/** `done`: go on to the next step. `waiting` and `held` are looked at again on the next run. */
type StepOutcome = 'done' | 'waiting' | 'held'
type OpenRequest = AccountDeletionRequest & { user_id: string }

/**
 * Finishes accepted deletions. The hosted wardrobe worker runs {@link run} every 15 minutes.
 *
 * Each step's work commits before the step advances, and each step is safe to repeat, so a stop at
 * any point repeats work and never skips it. The `User` row goes last, in the transaction that
 * completes the request, once the community sweep and the storage outbox have both finished.
 */
export class AccountDeletionProcessor {
  private readonly logger = createBaseLogger().child({ feature: 'account-deletion' })
  private readonly outbox: WardrobeObjectDeletionOutbox
  private readonly clock: () => number
  private runEndsAt = Infinity

  constructor(private readonly deps: AccountDeletionDeps) {
    this.clock = deps.clock ?? Date.now
    this.outbox = new WardrobeObjectDeletionOutbox(deps.prisma, deps.storage)
  }

  async run(now = new Date()): Promise<AccountDeletionRunResult> {
    const result = { completed: 0, waiting: 0, held: 0, failed: 0, overdue: 0 }
    this.runEndsAt = this.clock() + DELETION_RUN_BUDGET_MS
    await this.deps.prisma.revokedAuthIdentity.deleteMany({
      where: { expires_at: { lte: now } },
    })
    const due = { completed_at: null, next_attempt_at: { lte: now } }
    // The longest-waiting first. Each one that is looked at is due later than those left over, so
    // neither a stuck request nor a run cut short ever hides the ones behind it.
    const queue = await this.deps.prisma.accountDeletionRequest.findMany({
      where: due,
      orderBy: [{ next_attempt_at: 'asc' }, { id: 'asc' }],
      select: { id: true },
    })
    for (const [index, { id }] of queue.entries()) {
      if (this.outOfTime()) {
        this.logger.warn({ left: queue.length - index }, 'account_deletion_run_cut_short')
        break
      }
      const request = await this.deps.prisma.accountDeletionRequest.findFirst({
        where: { id, ...due },
      })
      if (request) result[await this.process(request, now)] += 1
    }
    result.overdue = await this.reportOverdue(now)
    return result
  }

  private outOfTime = () => this.clock() >= this.runEndsAt

  private async process(
    request: AccountDeletionRequest,
    now: Date
  ): Promise<'completed' | 'waiting' | 'held' | 'failed'> {
    let current = request
    try {
      for (;;) {
        if (!current.user_id) throw new Error('Open deletion names no member')
        const open = { ...current, user_id: current.user_id }
        // A saved account step says storage was empty when it was saved. A hold may have ended since.
        const settled =
          current === request && request.step === 'account'
            ? await this.settleStorage(open, now)
            : 'done'
        const outcome = settled === 'done' ? await this.runStep(open, now) : settled
        if (current.step === 'account' && outcome === 'done') return 'completed'
        if (outcome !== 'done') {
          await this.pause(current, outcome, now)
          return outcome
        }
        const next = await this.advance(current, now)
        // Another copy of the worker moved this request on, and owns the rest of this run; or the
        // time is up, and the next run starts at the saved step.
        if (!next || this.outOfTime()) return 'waiting'
        current = next
      }
    } catch (error) {
      await this.recordFailure(current, error, now)
      return 'failed'
    }
  }

  private runStep(request: OpenRequest, now: Date): Promise<StepOutcome> {
    switch (request.step) {
      case 'identity':
        return this.deleteIdentity(request)
      case 'billing':
        return this.eraseBilling(request)
      case 'content':
        return this.deleteContent(request)
      case 'storage':
        return this.settleStorage(request, now)
      case 'account':
        return this.deleteAccount(request, now)
      case 'done':
        throw new Error('A finished deletion was selected')
    }
  }

  /** AC7: an identity Supabase has already deleted counts as deleted. */
  private async deleteIdentity(request: OpenRequest): Promise<StepOutcome> {
    if (request.auth_user_id) await this.deps.authAdmin.deleteUser(request.auth_user_id)
    return 'done'
  }

  /**
   * AC5: receipts that were never forwarded are closed first, because the billing sweep would
   * otherwise forward one and recreate the RevenueCat customer. The entitlement goes right after,
   * because the drift sweep's read recreates that customer too. The member's billing lock makes
   * work already at a provider finish first, and later work find the account closed.
   */
  private async eraseBilling(request: OpenRequest): Promise<StepOutcome> {
    const where = { user_id: request.user_id }
    await withMemberBillingLock(this.deps.prisma, request.user_id, async (tx) => {
      await tx.billingEvent.updateMany({
        where: { ...where, forward_due: true, forwarded_at: null },
        data: { forward_due: false, forward_last_error: ACCOUNT_DELETED },
      })
      await this.deps.billing.eraseProcessorData(tx, request.user_id)
      await tx.premiumEntitlement.deleteMany({ where })
      await tx.billingCustomer.deleteMany({ where })
    })
    this.logger.info({ requestId: request.id }, 'account_deletion_billing_erased')
    return 'done'
  }

  /** AC10: garments and photos hand their keys to the outbox before their rows go. */
  private async deleteContent(request: OpenRequest): Promise<StepOutcome> {
    const userId = request.user_id
    await this.purgeGarments(userId)
    await this.deletePhotoRows(userId)
    await interactiveTransaction(
      this.deps.prisma,
      async (tx) => {
        await guardMemberDeletion(tx, userId)
        await deleteMemberRows(tx, userId)
      },
      ROWS_TRANSACTION
    )
    return (await this.scanSharedRows(request)) ? 'done' : 'waiting'
  }

  private scanSharedRows(request: OpenRequest): Promise<boolean> {
    return scanMentions(this.deps.prisma, {
      requestId: request.id,
      userId: request.user_id,
      outOfTime: this.outOfTime,
      pageSize: this.deps.scanPageSize,
    })
  }

  /**
   * Sends every garment through the retention purge. One under legal hold only records the
   * request, which its release honours. A purge that fails is logged there and stays pending, so
   * the storage step waits for it.
   */
  private async purgeGarments(userId: string): Promise<void> {
    const garments = await this.deps.prisma.garmentItem.findMany({
      where: {
        user_id: userId,
        retention_purged_at: null,
        NOT: { retention_status: 'legal_hold', deletion_requested_at: { not: null } },
      },
      select: { id: true },
      orderBy: { id: 'asc' },
    })
    for (const { id } of garments) {
      // The storage step sends the rest on a later run, and waits until every one is purged.
      if (this.outOfTime()) return
      await this.deps.retention.requestDeletion(userId, id, 'account_deleted')
    }
  }

  private async deletePhotoRows(userId: string): Promise<void> {
    const paths = await interactiveTransaction(this.deps.prisma, async (tx) => {
      await lockSilhouetteProfile(tx, userId)
      const myForm = await tx.silhouetteProfile.findUnique({ where: { user_id: userId } })
      await lockPaletteProfile(tx, userId)
      const palette = await tx.paletteProfile.findUnique({ where: { user_id: userId } })
      const removals: readonly {
        paths: string[]
        reason: WardrobeDeletionReason
        until: Date | null
      }[] = [
        {
          paths: myFormObjectsToRemove(myForm),
          reason: 'my_form_deleted',
          until: myFormRemovalHorizon(myForm),
        },
        {
          paths: selfieObjectsToRemove(palette),
          reason: 'selfie_erased',
          until: selfieRemovalHorizon(palette),
        },
      ]
      for (const { paths: keys, reason, until } of removals)
        if (until) await this.outbox.recordRepeating(tx, keys, reason, until)
        else await this.outbox.record(tx, keys, reason)
      await tx.silhouetteProfile.deleteMany({ where: { user_id: userId } })
      await tx.paletteProfile.deleteMany({ where: { user_id: userId } })
      return removals.flatMap((removal) => removal.paths)
    })
    await this.outbox.removeNow(paths)
  }

  /**
   * AC10: the account waits here until nothing of the member is left in either bucket: the community
   * sweep has completed, every garment is purged or held, the outbox owes nothing, and a listing
   * of the member's folders finds nothing that a hold does not keep.
   */
  private async settleStorage(request: OpenRequest, now: Date): Promise<StepOutcome> {
    const { prisma, storage } = this.deps
    const userId = request.user_id
    await this.purgeGarments(userId)
    await this.deletePhotoRows(userId)

    const garments = await prisma.garmentItem.findMany({ where: { user_id: userId } })
    const held = garments.filter((garment) => garment.retention_status === 'legal_hold')
    // A listing cut short by the budget still names objects to remove, so the next one is shorter.
    const listing = await storage.listMemberObjects(userId, this.outOfTime)
    const leftover = listing.paths.filter(
      (path) => !held.some((garment) => keepsObject(garment, path))
    )
    if (leftover.length > 0) {
      await this.outbox.record(prisma, leftover, 'account_deleted')
      for (const path of leftover) {
        if (this.outOfTime()) break
        await this.outbox.removeNow([path])
      }
    }
    // AC13: waiting for a time or a sweep is normal; a removal that failed is an error to count.
    if ((await this.outboxDebt(prisma, userId)).failed)
      throw new ObjectRemovalFailedError()

    const community = await prisma.moderationErasureRequest.findUnique({
      where: { member_id: userId },
      select: { completed_at: true },
    })
    const settled =
      listing.complete &&
      leftover.length === 0 &&
      community?.completed_at != null &&
      garments.every(
        (garment) => garment.retention_purged_at ?? held.includes(garment)
      ) &&
      // An upload URL signed just before the request can still write until then (decision P4).
      now.getTime() >= request.requested_at.getTime() + STAGED_UPLOAD_RETENTION_MS &&
      !(await this.outboxDebt(prisma, userId)).owes
    return settled ? 'done' : 'waiting'
  }

  /** Whether the outbox still has this member's objects to remove, and whether one of them failed. */
  private async outboxDebt(
    db: Pick<Prisma.TransactionClient, '$queryRaw'>,
    userId: string
  ): Promise<{ owes: boolean; failed: boolean }> {
    if (!isWardrobePathSegment(userId)) return { owes: false, failed: false }
    // `starts_with`, not LIKE: an id may hold `_`, which LIKE reads as any character.
    const [row] = await db.$queryRaw<{ owed: number; failed: number }[]>`
      SELECT count(*)::int AS owed, count(last_error)::int AS failed
        FROM "WardrobeObjectDeletion"
       WHERE starts_with(object_path, ${`wardrobe/${userId}/`})
          OR starts_with(object_path, ${`staging/${userId}/`})
          OR starts_with(object_path, ${`held/${userId}/`})`
    return { owes: (row?.owed ?? 0) > 0, failed: (row?.failed ?? 0) > 0 }
  }

  /**
   * A provider can finish a call after the operation that made it was given up, and Stripe's search
   * can miss a customer for a while. The storage step took hours, so a second erasure finds both.
   * A held account waits with this until the hold ends.
   */
  private async eraseLateBilling(userId: string): Promise<void> {
    const held = await this.deps.prisma.garmentItem.count({
      where: { user_id: userId, retention_status: 'legal_hold' },
    })
    if (held > 0) return
    await withMemberBillingLock(this.deps.prisma, userId, (tx) =>
      this.deps.billing.eraseProcessorData(tx, userId)
    )
  }

  /**
   * The last transaction. It repeats the row deletion, because a late garment purge recreates an
   * empty profile, then removes the purged garments. With nothing held, the `User` row goes and the
   * request forgets whom it was about, together. AC11: a held garment keeps itself and the bare
   * `User` row, and the request goes back to the storage step for when the hold ends.
   */
  private async deleteAccount(request: OpenRequest, now: Date): Promise<StepOutcome> {
    const userId = request.user_id
    await this.eraseLateBilling(userId)
    if (!(await this.scanSharedRows(request))) return 'waiting'
    const work = async (tx: Prisma.TransactionClient): Promise<StepOutcome> => {
      await guardMemberDeletion(tx, userId)
      await tx.$queryRaw`SELECT 1 FROM "AccountDeletionRequest" WHERE id = ${request.id} FOR UPDATE`
      await tx.$queryRaw`SELECT 1 FROM "GarmentItem" WHERE user_id = ${userId} ORDER BY id FOR UPDATE`
      // With the garments locked no purge can start. One that finished since the storage step may
      // still owe its photo, and the garment row must outlive that debt.
      if ((await this.outboxDebt(tx, userId)).owes) return 'waiting'
      await deleteMemberRows(tx, userId)
      await removeRecentMentions(tx, request.id, userId)
      await tx.garmentItem.deleteMany({
        where: {
          user_id: userId,
          retention_purged_at: { not: null },
          retention_status: { not: 'legal_hold' },
        },
      })
      const kept = await tx.garmentItem.findMany({
        where: { user_id: userId },
        select: { retention_status: true },
      })
      if (kept.length > 0)
        return kept.every((garment) => garment.retention_status === 'legal_hold')
          ? 'held'
          : 'waiting'

      if (request.auth_user_id) {
        const expires_at = new Date(now.getTime() + REVOKED_IDENTITY_MS)
        await tx.revokedAuthIdentity.upsert({
          where: { auth_user_id: request.auth_user_id },
          create: { auth_user_id: request.auth_user_id, expires_at },
          update: { expires_at },
        })
      }
      await tx.accountDeletionRequest.update({
        where: { id: request.id },
        data: {
          step: 'done',
          state: 'complete',
          completed_at: now,
          user_id: null,
          auth_user_id: null,
          mention_scan: Prisma.DbNull,
          attempts: 0,
          last_error_class: null,
        },
      })
      await tx.user.delete({ where: { id: userId } })
      return 'done'
    }
    return communityPrivacyTransaction(this.deps.prisma, work, ROWS_TRANSACTION)
  }

  /** Null when the request is no longer at this step: another copy of the worker advanced it. */
  private async advance(
    request: AccountDeletionRequest,
    now: Date
  ): Promise<AccountDeletionRequest | null> {
    const step = DELETION_STEPS[DELETION_STEPS.indexOf(request.step) + 1]
    if (!step) throw new Error('No step follows this one')
    const data = { step, attempts: 0, last_error_class: null, next_attempt_at: now }
    const { count } = await this.deps.prisma.accountDeletionRequest.updateMany({
      where: { id: request.id, step: request.step, completed_at: null },
      data,
    })
    return count === 1 ? { ...request, ...data } : null
  }

  /** Waiting is not a failure: no attempt is counted, and the next run looks again. */
  private async pause(
    request: AccountDeletionRequest,
    outcome: 'waiting' | 'held',
    now: Date
  ): Promise<void> {
    await this.deps.prisma.accountDeletionRequest.updateMany({
      where: { id: request.id, step: request.step, completed_at: null },
      data: {
        // Both outcomes of the account step need the storage checks again before the next try.
        step: request.step === 'account' ? 'storage' : request.step,
        state: outcome === 'held' ? 'held' : 'in_progress',
        attempts: 0,
        last_error_class: null,
        next_attempt_at: now,
      },
    })
  }

  /** AC13. Never throws, so one request's failure cannot stop the others. */
  private async recordFailure(
    request: AccountDeletionRequest,
    error: unknown,
    now: Date
  ): Promise<void> {
    const attempts = request.attempts + 1
    const errorClass = error instanceof Error ? error.constructor.name : typeof error
    const context = { requestId: request.id, step: request.step, attempts, errorClass }
    if (attempts >= DELETION_STUCK_ATTEMPTS)
      this.logger.error(context, 'account_deletion_stuck')
    else this.logger.warn(context, 'account_deletion_step_failed')
    try {
      await this.deps.prisma.accountDeletionRequest.updateMany({
        where: { id: request.id, step: request.step, completed_at: null },
        data: {
          attempts,
          last_error_class: errorClass,
          next_attempt_at: new Date(now.getTime() + deletionBackoffMs(attempts)),
        },
      })
    } catch (writeError) {
      this.logger.error(
        {
          requestId: request.id,
          errorClass:
            writeError instanceof Error ? writeError.constructor.name : typeof writeError,
        },
        'account_deletion_failure_not_recorded'
      )
    }
  }

  private async reportOverdue(now: Date): Promise<number> {
    const count = await this.deps.prisma.accountDeletionRequest.count({
      where: {
        completed_at: null,
        state: { not: 'held' },
        requested_at: { lt: new Date(now.getTime() - DELETION_DEADLINE_MS) },
      },
    })
    if (count > 0) this.logger.error({ count }, 'account_deletion_overdue')
    return count
  }
}

/** Whether a legal hold on this garment keeps the object: its photo, held copy or staged source. */
function keepsObject(
  garment: Pick<GarmentItem, 'id' | 'user_id' | 'upload_session_id'>,
  path: string
): boolean {
  const final = parseWardrobeObjectPath(path)
  if (final) return final.kind === 'garment' && final.objectId === garment.id
  const copy = parseWardrobeHeldObjectPath(path)
  if (copy) return copy.garmentId === garment.id
  const staged = parseWardrobeStagingObjectPath(path)
  return (
    staged?.kind === 'garment' && staged.uploadSessionId === garment.upload_session_id
  )
}
