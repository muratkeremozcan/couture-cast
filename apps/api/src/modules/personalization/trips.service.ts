import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common'
import { savedLookCompositionSlotInputSchema } from '@couture/api-client/contracts/http'
import { Prisma, PrismaClient, type Trip } from '@prisma/client'
import { z } from 'zod'
import {
  PREMIUM_PLANNER_DISABLED_MESSAGE,
  TRIP_PAGE_SIZE,
  tripDateTimestamp,
  type CreateTripInput,
  type TripForecast,
  type TripListResponse,
  type TripPackingItem,
  type TripPackingResponse,
  type TripResponse,
  type TripSummary,
  type UpdateTripPackingInput,
} from '../../contracts/http.js'
import { createBaseLogger } from '../../logger/pino.config.js'
import { interactiveTransaction } from '../../prisma/prisma-client.js'
import { GuardianConsentStateService } from '../auth/guardian-consent-state.service.js'
import type { RequestAuthContext } from '../auth/security.types.js'
import { FeatureFlagsService } from '../feature-flags/feature-flags.service.js'
import { activeGarmentFilter } from '../wardrobe/wardrobe-active-garment.js'
import { WeatherQueryService } from '../weather/weather-query.service.js'
import { parseDailySummaries } from '../weather/weather.repository.js'

const selectedDays = {
  where: { saved_look: { deleted_at: null } },
  select: {
    date: true,
    saved_look_id: true,
    saved_look: { select: { look_id: true, title: true } },
  },
} satisfies Prisma.TripDaySelectionFindManyArgs

type TripWithDays = Prisma.TripGetPayload<{ include: { days: typeof selectedDays } }>

const compositionSchema = z.array(savedLookCompositionSlotInputSchema)

function dateString(date: Date): string {
  return date.toISOString().slice(0, 10)
}

function summarize(trip: Trip): TripSummary {
  return {
    id: trip.id,
    destination: { label: trip.destination_label, timeZone: trip.time_zone },
    startDate: dateString(trip.start_date),
    endDate: dateString(trip.end_date),
  }
}

@Injectable()
export class TripsService {
  private readonly logger = createBaseLogger().child({ feature: 'trips' })

  constructor(
    @Inject(PrismaClient) private readonly prisma: PrismaClient,
    @Inject(GuardianConsentStateService)
    private readonly consent: GuardianConsentStateService,
    @Inject(FeatureFlagsService) private readonly flags: FeatureFlagsService,
    @Inject(WeatherQueryService) private readonly weather: WeatherQueryService
  ) {}

  private async withAccess<T>(
    { userId, role }: RequestAuthContext,
    operation: (db: Prisma.TransactionClient) => Promise<T>
  ): Promise<T> {
    if (!(await this.flags.getFeatureFlag('premium_planner_enabled', userId))) {
      throw new ServiceUnavailableException(PREMIUM_PLANNER_DISABLED_MESSAGE)
    }
    return interactiveTransaction(this.prisma, async (db) => {
      if (role === 'teen') {
        await db.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtext('community_member:' || ${userId}))`
        if (!(await this.consent.canTeenAccessActiveSurface(userId, db))) {
          throw new ForbiddenException('Guardian consent required before continuing')
        }
      }
      return operation(db)
    })
  }

  private async findTrip(db: Prisma.TransactionClient, userId: string, tripId: string) {
    const trip = await db.trip.findUnique({
      where: { id_user_id: { id: tripId, user_id: userId } },
      include: { days: selectedDays },
    })
    if (!trip) throw new NotFoundException('Trip not found')
    return trip
  }

  private async lockTrip(
    db: Prisma.TransactionClient,
    userId: string,
    tripId: string,
    writing: boolean
  ) {
    const lock = writing ? Prisma.sql`FOR NO KEY UPDATE` : Prisma.sql`FOR SHARE`
    const trips = await db.$queryRaw<{ id: string }[]>`
      SELECT id FROM "Trip" WHERE id = ${tripId} AND user_id = ${userId} ${lock}
    `
    if (trips.length === 0) throw new NotFoundException('Trip not found')
  }

  private async packingItems(
    db: Prisma.TransactionClient,
    userId: string,
    tripId: string
  ): Promise<TripPackingItem[]> {
    // The trip lock orders day changes and checks. These shared locks order availability changes.
    const looks = await db.$queryRaw<{ composition: Prisma.JsonValue }[]>`
      SELECT look.composition
      FROM "TripDaySelection" day
      JOIN "SavedLook" look ON look.id = day.saved_look_id AND look.user_id = day.user_id
      WHERE day.trip_id = ${tripId} AND day.user_id = ${userId} AND look.deleted_at IS NULL
      ORDER BY day.date
      FOR SHARE OF look
    `
    const slots = new Map<string, z.infer<typeof savedLookCompositionSlotInputSchema>>()
    for (const { composition } of looks) {
      const ordered = compositionSchema
        .parse(composition)
        .sort((a, b) => a.slotIndex - b.slotIndex)
      for (const slot of ordered) {
        const key = `${slot.kind}:${slot.itemId}`
        if (!slots.has(key)) slots.set(key, slot)
      }
    }
    if (slots.size === 0) return []

    const garmentIds = [...slots.values()]
      .filter(({ kind }) => kind === 'garment')
      .map(({ itemId }) => itemId)
    const available = new Set<string>()
    if (garmentIds.length) {
      await db.$queryRaw`
        SELECT id FROM "GarmentItem" WHERE user_id = ${userId} AND id IN (${Prisma.join(garmentIds)})
        ORDER BY id FOR SHARE
      `
      const garments = await db.garmentItem.findMany({
        where: { ...activeGarmentFilter, user_id: userId, id: { in: garmentIds } },
        select: { id: true },
      })
      for (const { id } of garments) available.add(id)
    }
    const currentSlots = [...slots.values()].filter(
      ({ kind, itemId }) => kind === 'catalog' || available.has(itemId)
    )
    if (currentSlots.length === 0) return []

    const checks = await db.tripPackingCheck.findMany({
      where: {
        trip_id: tripId,
        user_id: userId,
        OR: (['garment', 'catalog'] as const).map((kind) => ({
          kind,
          item_id: {
            in: currentSlots
              .filter((slot) => slot.kind === kind)
              .map(({ itemId }) => itemId),
          },
        })),
      },
      select: { kind: true, item_id: true, checked: true, revision: true },
    })
    const checkByItem = new Map(
      checks.map((check) => [`${check.kind}:${check.item_id}`, check])
    )
    return currentSlots.map(({ kind, itemId, category, label }) => {
      const check = checkByItem.get(`${kind}:${itemId}`)
      return {
        kind,
        itemId,
        category,
        label: label ?? null,
        checked: check?.checked ?? false,
        revision: check?.revision ?? 0,
      }
    })
  }

  private async forecasts(locationKey: string): Promise<Map<string, TripForecast>> {
    const forecasts = new Map<string, TripForecast>()
    try {
      const { data } = await this.weather.getLatestWeather(locationKey)
      for (const entry of parseDailySummaries(data?.daily_summaries, this.logger)) {
        forecasts.set(entry.localDate, {
          condition: entry.condition,
          highC: entry.temperatureMax,
          lowC: entry.temperatureMin,
        })
      }
    } catch {
      this.logger.warn('Trip forecast read failed')
    }
    return forecasts
  }

  private async detail(trip: TripWithDays): Promise<TripResponse> {
    const forecasts = await this.forecasts(trip.location_key)
    const lookByDate = new Map(trip.days.map((day) => [dateString(day.date), day]))
    const days: TripResponse['data']['days'] = []
    const day = new Date(trip.start_date)
    while (day <= trip.end_date) {
      const date = dateString(day)
      const selected = lookByDate.get(date)
      days.push({
        date,
        forecast: forecasts.get(date) ?? null,
        savedLookId: selected?.saved_look_id ?? null,
        ...(selected && {
          savedLook: {
            lookId: selected.saved_look.look_id,
            title: selected.saved_look.title,
          },
        }),
      })
      day.setUTCDate(day.getUTCDate() + 1)
    }
    return { data: { ...summarize(trip), days } }
  }

  async list(actor: RequestAuthContext, cursor?: string): Promise<TripListResponse> {
    const trips = await this.withAccess(actor, (db) =>
      db.trip.findMany({
        where: { user_id: actor.userId },
        orderBy: [{ start_date: 'desc' }, { id: 'asc' }],
        take: TRIP_PAGE_SIZE + 1,
        ...(cursor && {
          cursor: { id_user_id: { id: cursor, user_id: actor.userId } },
          skip: 1,
        }),
      })
    )
    const data = trips.slice(0, TRIP_PAGE_SIZE).map(summarize)
    const nextCursor = trips.length > TRIP_PAGE_SIZE ? data.at(-1)?.id : undefined
    return { data, ...(nextCursor && { nextCursor }) }
  }

  async create(actor: RequestAuthContext, input: CreateTripInput): Promise<TripResponse> {
    const trip = await this.withAccess(actor, async (db) => {
      const location = await db.savedLocation.findUnique({
        where: { id_user_id: { id: input.locationId, user_id: actor.userId } },
        select: { label: true, location_key: true, timezone: true },
      })
      if (!location) throw new NotFoundException('Destination not found')
      const identity = {
        user_id: actor.userId,
        location_key: location.location_key,
        start_date: new Date(tripDateTimestamp(input.startDate)),
        end_date: new Date(tripDateTimestamp(input.endDate)),
      }
      // A retry after a lost response reopens the same itinerary, keeping any chosen looks.
      await db.trip.createMany({
        data: {
          ...identity,
          destination_label: location.label,
          time_zone: location.timezone,
        },
        skipDuplicates: true,
      })
      return db.trip.findUniqueOrThrow({
        where: { user_id_location_key_start_date_end_date: identity },
        include: { days: selectedDays },
      })
    })
    return this.detail(trip)
  }

  async read(actor: RequestAuthContext, tripId: string): Promise<TripResponse> {
    const trip = await this.withAccess(actor, (db) =>
      this.findTrip(db, actor.userId, tripId)
    )
    return this.detail(trip)
  }

  async readPacking(
    actor: RequestAuthContext,
    tripId: string
  ): Promise<TripPackingResponse> {
    return this.withAccess(actor, async (db) => {
      await this.lockTrip(db, actor.userId, tripId, false)
      return { data: { items: await this.packingItems(db, actor.userId, tripId) } }
    })
  }

  async updatePacking(
    actor: RequestAuthContext,
    tripId: string,
    { kind, itemId, checked, revision }: UpdateTripPackingInput
  ): Promise<TripPackingResponse> {
    return this.withAccess(actor, async (db) => {
      await this.lockTrip(db, actor.userId, tripId, true)
      const items = await this.packingItems(db, actor.userId, tripId)
      const item = items.find((item) => item.kind === kind && item.itemId === itemId)
      if (!item || item.revision !== revision) {
        throw new ConflictException('Packing item is unavailable or has changed')
      }
      const id = { trip_id: tripId, kind, item_id: itemId }
      const next = { checked, revision: revision + 1 }
      await db.tripPackingCheck.upsert({
        where: { trip_id_kind_item_id: id, user_id: actor.userId },
        create: { ...id, user_id: actor.userId, ...next },
        update: next,
      })
      Object.assign(item, next)
      return { data: { items } }
    })
  }

  async chooseLook(
    actor: RequestAuthContext,
    tripId: string,
    date: string,
    savedLookId: string
  ): Promise<TripResponse> {
    const trip = await this.withAccess(actor, async (db) => {
      await this.lockTrip(db, actor.userId, tripId, true)
      const current = await this.findTrip(db, actor.userId, tripId)
      const timestamp = tripDateTimestamp(date)
      if (
        timestamp < current.start_date.getTime() ||
        timestamp > current.end_date.getTime()
      ) {
        throw new BadRequestException('Date is outside this trip')
      }
      const look = await db.savedLook.findUnique({
        where: {
          id_user_id: { id: savedLookId, user_id: actor.userId },
          deleted_at: null,
        },
        select: { id: true },
      })
      if (!look) throw new NotFoundException('Saved look not found')
      await db.$executeRaw`
        INSERT INTO "TripDaySelection" (trip_id, user_id, date, saved_look_id)
        VALUES (${tripId}, ${actor.userId}, ${date}::date, ${look.id})
        ON CONFLICT (trip_id, date) DO UPDATE SET saved_look_id = EXCLUDED.saved_look_id
      `
      return this.findTrip(db, actor.userId, tripId)
    })
    return this.detail(trip)
  }
}
