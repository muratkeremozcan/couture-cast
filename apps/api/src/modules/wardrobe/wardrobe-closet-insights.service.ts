import { ForbiddenException, Inject, Injectable } from '@nestjs/common'
import {
  defaultSupportedLocale,
  resolveAcceptLanguage,
  type ClosetInsightsResponse,
} from '@couture/api-client/contracts/http'
import { formatGarmentAlt, formatGarmentTagLabels, todayLocalDate } from '@couture/utils'
import { PrismaClient } from '@prisma/client'
import { interactiveTransaction } from '../../prisma/prisma-client.js'
import { GuardianConsentStateService } from '../auth/guardian-consent-state.service.js'
import type { RequestAuthContext } from '../auth/security.types.js'
import { activeGarmentFilter } from './wardrobe-active-garment.js'
import { resolveWearTimeZone } from './wardrobe-wear-time-zone.js'

@Injectable()
export class WardrobeClosetInsightsService {
  constructor(
    @Inject(PrismaClient) private readonly prisma: PrismaClient,
    @Inject(GuardianConsentStateService)
    private readonly guardianConsent: GuardianConsentStateService
  ) {}

  async read(
    { userId, role }: RequestAuthContext,
    deviceTimeZone: string,
    acceptLanguage?: string
  ): Promise<ClosetInsightsResponse> {
    const garments = await interactiveTransaction(this.prisma, async (db) => {
      if (role === 'teen') {
        // Revocation takes this lock exclusively before changing consent and garment retention.
        await db.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtext('community_member:' || ${userId}))`
        if (!(await this.guardianConsent.canTeenAccessActiveSurface(userId, db))) {
          throw new ForbiddenException('Guardian consent required before continuing')
        }
      }
      const timeZone = await resolveWearTimeZone(db, userId, deviceTimeZone)
      // UTC timestamps here represent date-only values in PostgreSQL, including across DST.
      const today = new Date(`${todayLocalDate(timeZone)}T00:00:00Z`)
      const firstDay = new Date(today)
      firstDay.setUTCDate(firstDay.getUTCDate() - 29)

      return db.garmentItem.findMany({
        where: { user_id: userId, ...activeGarmentFilter },
        orderBy: { id: 'asc' },
        select: {
          id: true,
          category: true,
          material: true,
          _count: {
            select: {
              // The WearLog primary key permits one row per owner, garment and calendar date.
              wear_logs: {
                where: { user_id: userId, worn_on: { gte: firstDay, lte: today } },
              },
            },
          },
        },
      })
    })

    const locale = resolveAcceptLanguage(acceptLanguage) ?? defaultSupportedLocale
    const mostWorn: ClosetInsightsResponse['data']['mostWorn'] = []
    const notWorn: ClosetInsightsResponse['data']['notWorn'] = []
    for (const garment of garments) {
      const { category, material } = formatGarmentTagLabels(locale, garment)
      const label = category
        ? [category, material].filter(Boolean).join(' · ')
        : formatGarmentAlt(locale, { category: null })
      const item = { garmentId: garment.id, label }
      const wearCount = garment._count.wear_logs
      if (wearCount > 0) mostWorn.push({ ...item, wearCount })
      else notWorn.push(item)
    }
    // The input is ordered by garment ID, which stable sort preserves on ties.
    mostWorn.sort((left, right) => right.wearCount - left.wearCount)

    const activeGarmentCount = garments.length
    const wornGarmentCount = mostWorn.length
    return {
      data: {
        activeGarmentCount,
        wornGarmentCount,
        usagePercent:
          activeGarmentCount === 0
            ? null
            : Math.round((wornGarmentCount / activeGarmentCount) * 100),
        mostWorn,
        notWorn,
      },
    }
  }
}
