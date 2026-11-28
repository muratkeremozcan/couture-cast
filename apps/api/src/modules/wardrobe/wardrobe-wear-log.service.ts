import { createHash } from 'node:crypto'
import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common'
import { PrismaClient, type Prisma, type WearLogAction } from '@prisma/client'
import {
  wearLogSelectionKey,
  wearLogTimeZoneSchema,
  type ParsedWearLogSelection,
  type WearLogInput,
  type WearLogResponse,
  type WearLogStatusInput,
  type WearLogUndoInput,
} from '@couture/api-client/contracts/http'
import { todayLocalDate } from '@couture/utils'
import { interactiveTransaction } from '../../prisma/prisma-client.js'
import { GuardianConsentStateService } from '../auth/guardian-consent-state.service.js'
import type { RequestAuthContext } from '../auth/security.types.js'
import { lockGarments } from './wardrobe-capsule.locks.js'
import {
  collectGarmentIdsFromRow,
  WardrobeSavedLookService,
} from './wardrobe-saved-look.service.js'
import { lockWearLogOwner } from './wardrobe-wear-log-locks.js'

type TodaySelection = Extract<ParsedWearLogSelection, { kind: 'today' }>

function todaySourceKey(selection: TodaySelection): string {
  const hash = createHash('sha256').update(wearLogSelectionKey(selection)).digest('hex')
  return `today:${hash}`
}

function todayGarmentIds(selection: TodaySelection): string[] {
  return [
    ...new Set(
      selection.composition
        .filter((slot) => slot.kind === 'garment')
        .map((slot) => slot.itemId)
    ),
  ]
}

function wearState(
  wornOn: string,
  action: WearLogAction | null,
  savedLookId: string | null
): WearLogResponse {
  return {
    data: {
      wornOn,
      logged: action !== null,
      actionId: action?.id ?? null,
      savedLookId,
    },
  }
}

function requireCurrentDay(timeZone: string, wornOn: string): void {
  if (todayLocalDate(timeZone) !== wornOn) {
    throw new ConflictException('WEAR_LOG_STALE_DAY')
  }
}

@Injectable()
export class WardrobeWearLogService {
  constructor(
    @Inject(PrismaClient) private readonly prisma: PrismaClient,
    @Inject(WardrobeSavedLookService)
    private readonly savedLooks: WardrobeSavedLookService,
    @Inject(GuardianConsentStateService)
    private readonly guardianConsent: GuardianConsentStateService
  ) {}

  private async resolveTimeZone(
    db: Prisma.TransactionClient,
    userId: string,
    deviceTimeZone: string
  ): Promise<string> {
    const owner = await db.user.findUnique({
      where: { id: userId },
      select: {
        notification_preference: {
          select: { timezone: true, timezone_configured: true },
        },
        saved_locations: {
          where: { is_primary: true },
          take: 1,
          select: { timezone: true },
        },
      },
    })
    const preference = owner?.notification_preference
    for (const candidate of [
      preference?.timezone_configured ? preference.timezone : undefined,
      owner?.saved_locations[0]?.timezone,
    ]) {
      if (candidate && wearLogTimeZoneSchema.safeParse(candidate).success)
        return candidate
    }
    return deviceTimeZone
  }

  private async verifyConsent(
    db: Prisma.TransactionClient,
    actor: RequestAuthContext,
    garmentIds: string[]
  ): Promise<void> {
    if (
      actor.role === 'teen' &&
      garmentIds.length > 0 &&
      !(await this.guardianConsent.canTeenViewPrivateGarmentPhotos(actor.userId, db))
    ) {
      throw new ForbiddenException('Guardian consent required before continuing')
    }
  }

  private async resolveSelection(
    db: Prisma.TransactionClient,
    actor: RequestAuthContext,
    selection: ParsedWearLogSelection,
    date: Date,
    writing: boolean
  ) {
    const userId = actor.userId
    if (selection.kind === 'today') {
      const sourceKey = todaySourceKey(selection)
      const garmentIds = todayGarmentIds(selection)
      await this.verifyConsent(db, actor, garmentIds)
      const action = await db.wearLogAction.findUnique({
        where: {
          user_id_worn_on_source_key: {
            user_id: userId,
            worn_on: date,
            source_key: sourceKey,
          },
        },
        include: { saved_look: { select: { deleted_at: true } } },
      })
      const savedLookId =
        action?.saved_look.deleted_at === null ? action.saved_look_id : null
      return { action, garmentIds, savedLookId, sourceKey }
    }

    const savedLookId = selection.savedLookId
    if (writing) {
      await db.$queryRaw`SELECT 1 FROM "SavedLook" WHERE id = ${savedLookId} AND user_id = ${userId} FOR SHARE`
    }
    const look = await db.savedLook.findFirst({
      where: { id: savedLookId, user_id: userId, deleted_at: null },
      select: { anchor_garment_id: true, composition: true },
    })
    if (!look) throw new NotFoundException('SAVED_LOOK_NOT_FOUND')
    const garmentIds = collectGarmentIdsFromRow(look)
    await this.verifyConsent(db, actor, garmentIds)
    const action = await db.wearLogAction.findUnique({
      where: {
        user_id_saved_look_id_worn_on: {
          user_id: userId,
          saved_look_id: savedLookId,
          worn_on: date,
        },
      },
    })
    return {
      action,
      garmentIds,
      savedLookId,
      sourceKey: wearLogSelectionKey(selection),
    }
  }

  async status(
    actor: RequestAuthContext,
    input: WearLogStatusInput
  ): Promise<WearLogResponse> {
    return interactiveTransaction(this.prisma, async (db) => {
      const userId = actor.userId
      await db.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtext('wear_log:' || ${userId}))`
      const timeZone = await this.resolveTimeZone(db, userId, input.timeZone)
      const wornOn = todayLocalDate(timeZone)
      const selection = input.selection
      const result = await this.resolveSelection(
        db,
        actor,
        selection,
        new Date(`${wornOn}T00:00:00Z`),
        false
      )
      if (selection.kind === 'today' && !result.action) {
        await this.savedLooks.validateTodayWearSelection(
          userId,
          selection,
          result.garmentIds,
          db
        )
      }
      return wearState(wornOn, result.action, result.savedLookId)
    })
  }

  private async mutate(
    actor: RequestAuthContext,
    input: WearLogInput,
    work: (db: Prisma.TransactionClient, date: Date) => Promise<WearLogResponse>
  ): Promise<WearLogResponse> {
    return interactiveTransaction(this.prisma, async (db) => {
      const userId = actor.userId
      if (actor.role === 'teen') {
        // Guardian revocation holds this lock before updating the profile and its garments.
        await db.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtext('community_member:' || ${userId}))`
      }
      await lockWearLogOwner(db, userId)
      const timeZone = await this.resolveTimeZone(db, userId, input.timeZone)
      requireCurrentDay(timeZone, input.wornOn)
      const result = await work(db, new Date(`${input.wornOn}T00:00:00Z`))
      requireCurrentDay(timeZone, input.wornOn)
      return result
    })
  }

  private async prepareNewWear(
    db: Prisma.TransactionClient,
    actor: RequestAuthContext,
    { wornOn, selection }: WearLogInput,
    garmentIds: string[]
  ): Promise<string> {
    await lockGarments(db, actor.userId, garmentIds)
    if (selection.kind === 'saved-look') {
      await this.savedLooks.getAvailableOwnedGarments(actor.userId, garmentIds, db)
      return selection.savedLookId
    }
    const data = await this.savedLooks.prepareTodayWearSnapshot(
      actor,
      {
        source: 'today',
        lookId: `today:${wornOn}:${selection.outfitId}`.slice(0, 64),
        weather: selection.weather,
        title: selection.title,
        wornOn,
        composition: selection.composition,
        swaps: {},
      },
      garmentIds,
      db
    )
    const snapshot = await db.savedLook.create({ data, select: { id: true } })
    return snapshot.id
  }

  async log(actor: RequestAuthContext, input: WearLogInput): Promise<WearLogResponse> {
    return this.mutate(actor, input, async (db, date) => {
      const scope = { user_id: actor.userId, worn_on: date }
      const { action, garmentIds, savedLookId, sourceKey } = await this.resolveSelection(
        db,
        actor,
        input.selection,
        date,
        true
      )
      if (action) return wearState(input.wornOn, action, savedLookId)

      const lookId = await this.prepareNewWear(db, actor, input, garmentIds)
      const receipt = await db.wearLogAction.create({
        data: { ...scope, source_key: sourceKey, saved_look_id: lookId },
      })
      if (garmentIds.length > 0) {
        const rows = garmentIds.map((garmentId) => ({ ...scope, garment_id: garmentId }))
        await db.wearLog.createMany({ data: rows, skipDuplicates: true })
        await db.wearLogSource.createMany({
          data: rows.map((row) => ({ ...row, source_key: sourceKey })),
        })
      }
      return wearState(input.wornOn, receipt, lookId)
    })
  }

  async undo(
    actor: RequestAuthContext,
    input: WearLogUndoInput
  ): Promise<WearLogResponse> {
    return this.mutate(actor, input, async (db, date) => {
      const scope = { user_id: actor.userId, worn_on: date }
      const selection = input.selection
      const receipt = await db.wearLogAction.findUnique({
        where: { id: input.actionId, ...scope },
        include: {
          saved_look: { select: { anchor_garment_id: true, composition: true } },
          sources: { select: { garment_id: true } },
        },
      })
      const matches =
        receipt &&
        (selection.kind === 'today'
          ? receipt.source_key === todaySourceKey(selection)
          : receipt.saved_look_id === selection.savedLookId)
      if (!receipt || !matches) throw new ConflictException('WEAR_LOG_STALE_ACTION')
      await this.verifyConsent(db, actor, collectGarmentIdsFromRow(receipt.saved_look))

      await db.wearLogAction.delete({ where: { id: receipt.id, ...scope } })
      const garmentIds = receipt.sources.map(({ garment_id }) => garment_id)
      if (garmentIds.length > 0) {
        await db.wearLog.deleteMany({
          where: { ...scope, garment_id: { in: garmentIds }, sources: { none: {} } },
        })
      }

      const lookId = receipt.saved_look_id
      if (!receipt.source_key.startsWith('today:')) {
        return wearState(input.wornOn, null, lookId)
      }
      // A different day can hold its own action for this look. Removing the bookmark keeps that history.
      await db.savedLook.updateMany({
        where: { id: lookId, user_id: actor.userId, deleted_at: null },
        data: { deleted_at: new Date(), revision: { increment: 1 } },
      })
      return wearState(input.wornOn, null, null)
    })
  }
}
