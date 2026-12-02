// Story 6.7b eligibility owner: the batched query in `apps/api/src/modules/commerce/commerce.repository.ts` and the per-viewer chain in `apps/api/src/modules/commerce/community-sponsorship.service.ts`
import { Inject, Injectable } from '@nestjs/common'
import {
  Prisma,
  PrismaClient,
  type AdvisorSlot,
  type GarmentCategory,
  type GarmentComfortRange,
  type SkinUndertone,
} from '@prisma/client'
import { publiclyVisiblePostSql } from '../community/community.repository.js'
import { interactiveTransaction } from '../../prisma/prisma-client.js'

/**
 * Story 5.1: every database access the commerce module makes.
 *
 * Two of these queries are raw SQL rather than Prisma delegates, and both for
 * reasons the query builder cannot express:
 *
 *   * Offer selection orders by `(comfort_range IS NULL) ASC` so an exact
 *     comfort-range match beats a wildcard row regardless of priority. Prisma's
 *     `orderBy` has no expression form, and dropping that leg would silently
 *     turn "exactness beats priority" into "priority wins", which no unit test
 *     of the delegate call would catch.
 *   * Both the offer window and the click dedupe window read the database's own
 *     `now()` inside the same statement. Comparing against a JavaScript `new
 *     Date()` would put the boundary on the API process's clock, so the 59-second
 *     and 60.000-second dedupe cases would be decided by clock skew rather than
 *     by the rule.
 *
 * EVERY CLOCK COMPARISON BELOW IS `now() AT TIME ZONE 'UTC'`, NEVER BARE `now()`.
 *
 * `effective_from`, `effective_to`, and `created_at` are all
 * `timestamp without time zone`, and Prisma writes them as UTC instants. `now()`
 * returns `timestamptz`. PostgreSQL resolves a comparison between the two by
 * reading the naive side in the SESSION time zone, so on any server whose
 * TimeZone is not UTC every window boundary silently shifts by that offset. On
 * the local Supabase container, whose session TimeZone is America/Chicago, that
 * is five to six hours: a partner window scheduled to open at midnight UTC would
 * open five hours late, and the 60-second dedupe window would never match.
 *
 * `now() AT TIME ZONE 'UTC'` yields a naive timestamp whose wall-clock reading
 * IS the UTC instant, which is the same frame the columns were written in. Do not
 * simplify these back to bare `now()`.
 */

/** One `(category, comfortRange)` pair derived from an outfit's garment list. */
export type CommerceOfferSlot = {
  readonly category: GarmentCategory
  readonly comfortRange: GarmentComfortRange | null
}

/** The profile facts the eligibility chain and the click endpoint read. */
export type CommerceUserContext = {
  readonly birthdate: Date | null
  readonly locale: string | undefined
}

export type CommerceGarmentRow = {
  readonly id: string
  readonly category: GarmentCategory | null
  readonly comfort_range: GarmentComfortRange | null
}

/** The winning offer for one outfit, joined to the partner that owns it. */
export type CommerceOfferMatch = {
  readonly offer_id: string
  readonly offer_title: string
  readonly garment_category: GarmentCategory
  readonly partner_slug: string
  readonly partner_display_name: string
}

/**
 * Story 5.4: the winning advisor offer for one (slot, undertone), joined to
 * the partner that owns it. The garment and advisor selections can never
 * cross: this query filters on `advisor_slot` equality, so a garment row's
 * NULL `advisor_slot` never matches it (Decision 7).
 */
export type CommerceAdvisorOfferMatch = {
  readonly offer_id: string
  readonly offer_title: string
  readonly advisor_slot: AdvisorSlot
  readonly partner_slug: string
  readonly partner_display_name: string
}

/**
 * Everything the click endpoint needs to build and validate an outbound URL.
 * `allowed_host` and `deep_link_template` are loaded together because
 * validating one without the other is meaningless. `advisor_slot` is what the
 * click path branches on (Decision 7) -- never the client-supplied `surface`,
 * which a caller controls.
 */
export type CommerceClickOffer = {
  readonly offer_id: string
  readonly partner_id: string
  readonly partner_slug: string
  readonly partner_display_name: string
  readonly allowed_host: string
  readonly deep_link_template: string
  readonly advisor_slot: AdvisorSlot | null
}

/**
 * Story 6.7b: one eligible sponsorship for one community post, joined to its
 * offer and partner. The window, the reason and the agreement reference are
 * never selected, so they cannot reach a response by accident.
 */
export type CommunitySponsorshipMatch = {
  readonly post_id: string
  readonly offer_id: string
  readonly offer_title: string
  readonly partner_slug: string
  readonly partner_display_name: string
}

export type CommerceClickRow = {
  readonly id: string
  readonly token: string
  readonly offer_id: string
}

export type CreateAffiliateClickInput = {
  readonly id: string
  readonly token: string
  readonly userId: string
  readonly offerId: string
  readonly partnerId: string
  readonly recommendationId: string
  readonly scenario: string
  readonly surface: string
  readonly localeRegion: string
}

/**
 * Story 8.4: every catalog row the validation job reads, any status, because
 * AC 1 validates the whole catalog.
 */
export type CatalogValidationPartner = {
  readonly id: string
  readonly allowed_host: string
}

export type CatalogValidationOffer = {
  readonly id: string
  readonly partner_id: string
  readonly deep_link_template: string
}

export type CatalogValidationSnapshot = {
  readonly partners: readonly CatalogValidationPartner[]
  readonly offers: readonly CatalogValidationOffer[]
}

/**
 * One verdict plus the exact inputs it was computed from. The write is
 * conditioned on those inputs still being the catalog's (Story 8.4 review), so
 * a verdict computed from a row an operator has since changed is dropped
 * rather than overwriting a newer result.
 */
export type OfferHealthResult = {
  readonly offerId: string
  readonly available: boolean
  readonly failureReason: string | null
  readonly deepLinkTemplate: string
  readonly allowedHost: string
}

export type PartnerHealthResult = {
  readonly partnerId: string
  readonly available: boolean
  readonly failureReason: string | null
  readonly entriesChecked: number
  readonly entriesFailed: number
  readonly allowedHost: string
}

export type CatalogHealthResult = {
  readonly offers: readonly OfferHealthResult[]
  readonly partners: readonly PartnerHealthResult[]
}

/**
 * Story 8.4 Decision 4: the one health predicate every catalog read carries.
 *
 * An offer or partner whose LATEST validation result is unavailable is
 * skipped, so the card falls back to its neutral state (`shopThisLook: null`,
 * no advisor offer, no sponsored block) and a click on an offer id a client
 * still holds answers 404 through `findActiveClickOffer`. A subject with no
 * health row has not been validated yet and counts as available; the
 * click-time guard still protects it. Both lookups are primary-key probes.
 */
function catalogHealthGateSql(offerAlias: string, partnerAlias: string): Prisma.Sql {
  const offerId = Prisma.raw(`${offerAlias}."id"`)
  const partnerId = Prisma.raw(`${partnerAlias}."id"`)
  return Prisma.sql`
        AND NOT EXISTS (
          SELECT 1 FROM "AffiliateOfferHealth" oh
          WHERE oh."offer_id" = ${offerId} AND oh."available" = false
        )
        AND NOT EXISTS (
          SELECT 1 FROM "CommercePartnerHealth" ph
          WHERE ph."partner_id" = ${partnerId} AND ph."available" = false
        )`
}

@Injectable()
export class CommerceRepository {
  constructor(@Inject(PrismaClient) private readonly prisma: PrismaClient) {}

  // --- Preferences ---------------------------------------------------------

  async findAffiliateCtasEnabled(userId: string): Promise<boolean | null> {
    const row = await this.prisma.commercePreference.findUnique({
      where: { user_id: userId },
      select: { affiliate_ctas_enabled: true },
    })
    // Null means "no stored row", which the caller reads as the default `true`.
    // Returning `true` here instead would erase the distinction the audit path
    // needs to decide whether a value actually changed.
    return row?.affiliate_ctas_enabled ?? null
  }

  /**
   * Writes the preference and its audit row in one transaction, and only when
   * the effective value actually changes.
   *
   * The read happens inside the transaction so two concurrent toggles cannot
   * both observe the old value and both write an audit row for the same
   * transition.
   */
  async setAffiliateCtasEnabled(
    userId: string,
    enabled: boolean,
    ipAddress: string | undefined
  ): Promise<{ affiliateCtasEnabled: boolean; auditWritten: boolean }> {
    return interactiveTransaction(this.prisma, async (tx) => {
      const existing = await tx.commercePreference.findUnique({
        where: { user_id: userId },
        select: { affiliate_ctas_enabled: true },
      })
      const current = existing?.affiliate_ctas_enabled ?? true

      if (current === enabled) {
        // Unchanged: no preference row, no audit row, still a 200 carrying the
        // current state. Materializing a row that merely restates the column
        // default would add a write and change nothing observable.
        return { affiliateCtasEnabled: current, auditWritten: false }
      }

      await tx.commercePreference.upsert({
        where: { user_id: userId },
        create: { user_id: userId, affiliate_ctas_enabled: enabled },
        update: { affiliate_ctas_enabled: enabled },
      })

      await tx.auditLog.create({
        data: {
          user_id: userId,
          event_type: 'commerce_affiliate_opt_out_changed',
          event_data: { enabled },
          ip_address: ipAddress ?? null,
        },
      })

      return { affiliateCtasEnabled: enabled, auditWritten: true }
    })
  }

  // --- Slot derivation -----------------------------------------------------

  /**
   * One batched read for every real garment id across all three scenario
   * outfits. Scoped to the acting user so a caller cannot learn another user's
   * garment categories by pasting their ids into a recommendation.
   */
  async findGarmentSlots(
    userId: string,
    garmentIds: readonly string[]
  ): Promise<readonly CommerceGarmentRow[]> {
    if (garmentIds.length === 0) {
      return []
    }
    return this.prisma.garmentItem.findMany({
      where: { id: { in: [...garmentIds] }, user_id: userId },
      select: { id: true, category: true, comfort_range: true },
    })
  }

  /**
   * The two profile facts commerce reads, in one query.
   *
   * `birthdate` is loaded for {@link isAffiliateAudienceEligible}, which always
   * returns true today. It is read anyway so that reversing decision 1 stays a
   * change to that one predicate rather than a change to the query, the
   * repository interface, and every call site.
   */
  async findUserCommerceContext(userId: string): Promise<CommerceUserContext> {
    const profile = await this.prisma.userProfile.findUnique({
      where: { user_id: userId },
      select: { preferences: true, birthdate: true },
    })
    const preferences = profile?.preferences
    const locale =
      preferences &&
      typeof preferences === 'object' &&
      !Array.isArray(preferences) &&
      'locale' in preferences &&
      typeof preferences.locale === 'string'
        ? preferences.locale
        : undefined

    return { birthdate: profile?.birthdate ?? null, locale }
  }

  /**
   * The scenario the CTA was rendered under, scoped to the acting user so a
   * caller cannot read another user's recommendation by pasting its id.
   *
   * `ScenarioOutfit.id` is `OutfitRecommendation.id`, which is why this resolves
   * at all. It returns null rather than throwing for a recommendation that has
   * since been replaced: decision 7 is explicit that a click must not fail
   * because the recommendation rotated behind the cache.
   */
  async findRecommendationScenario(
    userId: string,
    recommendationId: string
  ): Promise<string | null> {
    const recommendation = await this.prisma.outfitRecommendation.findFirst({
      where: { id: recommendationId, user_id: userId },
      select: { scenario: true },
    })
    return recommendation?.scenario ?? null
  }

  /**
   * Story 5.4 Decision 7: the acting user's own `PaletteProfile.id`, or null
   * when they have none or their consent is not current.
   *
   * An advisor click stores this as `AffiliateClick.recommendation_id`, and it
   * is read here rather than trusted from the request body for the same reason
   * `scenario` and `locale_region` are derived server-side: the dedupe index
   * `(user_id, offer_id, recommendation_id, minute)` is only a rate limit while
   * the client cannot choose the third column.
   *
   * CONSENT is part of the lookup, not merely row existence, and the
   * distinction is real because `erase()` does not delete the row: it nulls the
   * derived scalars and stamps `consent_revoked_at`, deliberately, so that a
   * revocation is a fact rather than an absence (Decision 9). An existence-only
   * check therefore kept minting attributed advisor clicks for a user who had
   * erased their palette, and answered a caller with
   * `PALETTE_CONSENT_REQUIRED_MESSAGE` while enforcing something else. The
   * currency rule is `consentIsCurrent`'s, restated in SQL terms: granted, and
   * not revoked after that grant.
   */
  async findPaletteProfileId(userId: string): Promise<string | null> {
    const profile = await this.prisma.paletteProfile.findUnique({
      where: { user_id: userId },
      select: { id: true, consent_granted_at: true, consent_revoked_at: true },
    })
    if (!profile?.consent_granted_at) {
      return null
    }
    if (
      profile.consent_revoked_at &&
      profile.consent_revoked_at.getTime() >= profile.consent_granted_at.getTime()
    ) {
      return null
    }
    return profile.id
  }

  // --- Offer selection -----------------------------------------------------

  /**
   * The single offer for one outfit, or null.
   *
   * The ordering is total on purpose. `(comfort_range IS NULL) ASC` puts exact
   * matches first, `priority DESC` ranks within each group, and `id ASC` breaks
   * every remaining tie. Without that last leg two equally ranked rows return in
   * whatever order the plan happens to produce, which makes attribution
   * incomparable between two requests for the same outfit and makes every E2E
   * assertion on `offerId` flaky.
   */
  async findBestOffer(
    slots: readonly CommerceOfferSlot[],
    localeRegion: string
  ): Promise<CommerceOfferMatch | null> {
    if (slots.length === 0) {
      return null
    }

    const slotClauses = slots.map(
      (slot) => Prisma.sql`(
        o."garment_category" = ${slot.category}::"GarmentCategory"
        AND (
          o."comfort_range" = ${slot.comfortRange}::"GarmentComfortRange"
          OR o."comfort_range" IS NULL
        )
      )`
    )

    const rows = await this.prisma.$queryRaw<CommerceOfferMatch[]>(Prisma.sql`
      SELECT o."id"             AS offer_id,
             o."title"          AS offer_title,
             o."garment_category" AS garment_category,
             p."slug"           AS partner_slug,
             p."display_name"   AS partner_display_name
      FROM "AffiliateOffer" o
      JOIN "CommercePartner" p ON p."id" = o."partner_id"
      WHERE o."status" = 'active'::"AffiliateOfferStatus"
        -- The PARTNER must be active too, not only the offer.
        --
        -- Decision 4 enumerates the offer-level predicate and says nothing about
        -- partner status, but leaving it out makes CommercePartner.status
        -- mean one thing on the webhook (decision 8 rejects an inactive partner
        -- outright) and nothing at all on the CTA path. The operator runbook
        -- deactivates a partner by setting exactly this column, so without this
        -- line pausing a partner keeps serving its CTAs until someone remembers
        -- to deactivate every offer row by hand.
        AND p."status" = 'active'::"CommercePartnerStatus"
        -- Story 5.1 decision 4: '*' on a CATALOG ROW means "published globally"
        -- and matches every request region. Matching only exactly would make the
        -- entire seeded catalog from decision 14 unreachable, because it is
        -- published at '*' while any real user resolves to a country subtag, and
        -- that would leave AC 1's positive path undemonstrable anywhere.
        --
        -- '*' also arrives as the REQUEST region when no locale resolves, which
        -- the first branch already covers.
        AND (o."locale_region" = ${localeRegion} OR o."locale_region" = '*')
        AND o."effective_from" <= (now() AT TIME ZONE 'UTC')
        AND (o."effective_to" IS NULL OR (now() AT TIME ZONE 'UTC') < o."effective_to")
        AND (${Prisma.join(slotClauses, ' OR ')})
        ${catalogHealthGateSql('o', 'p')}
      ORDER BY (o."comfort_range" IS NULL) ASC,
               o."priority" DESC,
               o."id" ASC
      LIMIT 1
    `)

    return rows[0] ?? null
  }

  /**
   * Story 5.4 Decision 7: the advisor's own offer lookup, parallel to
   * `findBestOffer` above. `advisor_undertone IS NULL` is the wildcard,
   * exactly like `comfort_range`, with the identical `ORDER BY` shape: an
   * exact undertone match outranks a wildcard regardless of priority, and
   * `id ASC` is the total tie-break. This query filters on `advisor_slot`
   * equality, so a garment row (whose `advisor_slot` is always NULL) can
   * never be selected here -- the two selections cannot cross by construction.
   */
  async findBestAdvisorOffer(
    slot: AdvisorSlot,
    undertone: SkinUndertone,
    localeRegion: string
  ): Promise<CommerceAdvisorOfferMatch | null> {
    const rows = await this.prisma.$queryRaw<CommerceAdvisorOfferMatch[]>(Prisma.sql`
      SELECT o."id"             AS offer_id,
             o."title"          AS offer_title,
             o."advisor_slot"   AS advisor_slot,
             p."slug"           AS partner_slug,
             p."display_name"   AS partner_display_name
      FROM "AffiliateOffer" o
      JOIN "CommercePartner" p ON p."id" = o."partner_id"
      WHERE o."status" = 'active'::"AffiliateOfferStatus"
        AND p."status" = 'active'::"CommercePartnerStatus"
        AND o."advisor_slot" = ${slot}::"AdvisorSlot"
        AND (
          o."advisor_undertone" = ${undertone}::"SkinUndertone"
          OR o."advisor_undertone" IS NULL
        )
        AND (o."locale_region" = ${localeRegion} OR o."locale_region" = '*')
        AND o."effective_from" <= (now() AT TIME ZONE 'UTC')
        AND (o."effective_to" IS NULL OR (now() AT TIME ZONE 'UTC') < o."effective_to")
        ${catalogHealthGateSql('o', 'p')}
      ORDER BY (o."advisor_undertone" IS NULL) ASC,
               o."priority" DESC,
               o."id" ASC
      LIMIT 1
    `)

    return rows[0] ?? null
  }

  /**
   * The click endpoint's own offer lookup. It re-checks status and window
   * because the recommendation the CTA was rendered on may be minutes old and
   * served from a cache, so the offer that was live at render time may not be
   * live now.
   *
   * It deliberately does NOT re-derive the outfit or re-check the slot match:
   * the recommendation may have rotated behind the cache, and failing a click
   * for that would punish a user for a server-side rotation they cannot see.
   *
   * `advisor_slot` rides along so the caller can branch the advisor case on
   * SERVER data (Decision 7), never on the client-supplied `surface`.
   */
  async findActiveClickOffer(offerId: string): Promise<CommerceClickOffer | null> {
    const rows = await this.prisma.$queryRaw<CommerceClickOffer[]>(Prisma.sql`
      SELECT o."id"             AS offer_id,
             p."id"             AS partner_id,
             p."slug"           AS partner_slug,
             p."display_name"   AS partner_display_name,
             p."allowed_host"   AS allowed_host,
             o."deep_link_template" AS deep_link_template,
             o."advisor_slot"   AS advisor_slot
      FROM "AffiliateOffer" o
      JOIN "CommercePartner" p ON p."id" = o."partner_id"
      WHERE o."id" = ${offerId}
        AND o."status" = 'active'::"AffiliateOfferStatus"
        -- Same rule as offer selection: a deactivated partner cannot be clicked
        -- through to, even via an offer id a client is still holding.
        AND p."status" = 'active'::"CommercePartnerStatus"
        AND o."effective_from" <= (now() AT TIME ZONE 'UTC')
        AND (o."effective_to" IS NULL OR (now() AT TIME ZONE 'UTC') < o."effective_to")
        ${catalogHealthGateSql('o', 'p')}
      LIMIT 1
    `)

    return rows[0] ?? null
  }

  // --- Community sponsorships (Story 6.7b) ----------------------------------

  /**
   * Every eligible sponsorship among `postIds`, in one statement.
   *
   * The link must be open and inside its window; the offer active, a garment
   * offer and inside its window; the partner active; the offer region equal to
   * the viewer's region or `'*'`; and the post publicly visible by the same rule
   * as every other public read. An author reading their own withdrawn or
   * moderated post therefore gets no row, whatever their read authorization.
   *
   * `offerId`, when given, narrows the match to that offer: the click re-check
   * asks "is THIS offer still sponsored on THIS post for THIS viewer".
   *
   * The partial unique index on open links means at most one row per post.
   */
  async findEligibleCommunitySponsorships(
    postIds: readonly string[],
    localeRegion: string,
    offerId?: string
  ): Promise<readonly CommunitySponsorshipMatch[]> {
    if (postIds.length === 0) {
      return []
    }

    return this.prisma.$queryRaw<CommunitySponsorshipMatch[]>(Prisma.sql`
      SELECT s."post_id"        AS post_id,
             o."id"             AS offer_id,
             o."title"          AS offer_title,
             p."slug"           AS partner_slug,
             p."display_name"   AS partner_display_name
      FROM "CommunityPostSponsorship" s
      JOIN "LookbookPost" lp ON lp."id" = s."post_id"
      JOIN "AffiliateOffer" o ON o."id" = s."offer_id"
      JOIN "CommercePartner" p ON p."id" = o."partner_id"
      WHERE s."post_id" IN (${Prisma.join([...postIds])})
        ${offerId === undefined ? Prisma.empty : Prisma.sql`AND s."offer_id" = ${offerId}`}
        AND s."ended_at" IS NULL
        AND s."starts_at" <= (now() AT TIME ZONE 'UTC')
        AND (s."ends_at" IS NULL OR (now() AT TIME ZONE 'UTC') < s."ends_at")
        AND o."status" = 'active'::"AffiliateOfferStatus"
        AND o."advisor_slot" IS NULL
        AND o."garment_category" IS NOT NULL
        AND o."effective_from" <= (now() AT TIME ZONE 'UTC')
        AND (o."effective_to" IS NULL OR (now() AT TIME ZONE 'UTC') < o."effective_to")
        AND p."status" = 'active'::"CommercePartnerStatus"
        AND (o."locale_region" = ${localeRegion} OR o."locale_region" = '*')
        ${catalogHealthGateSql('o', 'p')}
        AND ${publiclyVisiblePostSql('lp')}
    `)
  }

  // --- Catalog health (Story 8.4) ------------------------------------------

  /** Every partner and every offer, any status: AC 1 validates the whole catalog. */
  async listCatalogForValidation(): Promise<CatalogValidationSnapshot> {
    const [partners, offers] = await Promise.all([
      this.prisma.commercePartner.findMany({
        select: { id: true, allowed_host: true },
        orderBy: { id: 'asc' },
      }),
      this.prisma.affiliateOffer.findMany({
        select: { id: true, partner_id: true, deep_link_template: true },
        orderBy: { id: 'asc' },
      }),
    ])
    return { partners, offers }
  }

  /**
   * Writes one run's results atomically: two set-based statements in one
   * transaction, so a failure leaves the previous run's results untouched and
   * the statement count stays at two whatever the catalog size. Both are
   * idempotent upserts with no effect outside the transaction, so it runs
   * through interactiveTransaction, which repeats it after a pldbgapi2 abort.
   *
   * Each row is written only when the catalog still holds the inputs its
   * verdict was computed from: the offer's `deep_link_template` and its
   * partner's `allowed_host` for an offer, the `allowed_host` for a partner.
   * A row changed since the read is skipped, so a slow run never restores an
   * offer an operator or a click marked broken after the read, and the next
   * run decides it. `ON CONFLICT` keeps two overlapping runs from colliding on
   * the primary key. `checked_at` is the database clock in the UTC frame the
   * other commerce timestamps use.
   */
  async saveCatalogHealth(result: CatalogHealthResult): Promise<void> {
    const partners = result.partners
    const offers = result.offers
    await interactiveTransaction(this.prisma, async (tx) => {
      await tx.$executeRaw(Prisma.sql`
        INSERT INTO "CommercePartnerHealth"
          ("partner_id", "available", "failure_reason", "entries_checked", "entries_failed", "checked_at")
        SELECT v."partner_id", v."available", v."failure_reason", v."entries_checked",
               v."entries_failed", (now() AT TIME ZONE 'UTC')
        FROM unnest(
          ${partners.map((row) => row.partnerId)}::text[],
          ${partners.map((row) => row.available)}::boolean[],
          ${partners.map((row) => row.failureReason)}::text[],
          ${partners.map((row) => row.entriesChecked)}::int[],
          ${partners.map((row) => row.entriesFailed)}::int[],
          ${partners.map((row) => row.allowedHost)}::text[]
        ) AS v("partner_id", "available", "failure_reason", "entries_checked", "entries_failed", "allowed_host")
        JOIN "CommercePartner" p
          ON p."id" = v."partner_id" AND p."allowed_host" = v."allowed_host"
        ON CONFLICT ("partner_id") DO UPDATE SET
          "available" = EXCLUDED."available",
          "failure_reason" = EXCLUDED."failure_reason",
          "entries_checked" = EXCLUDED."entries_checked",
          "entries_failed" = EXCLUDED."entries_failed",
          "checked_at" = EXCLUDED."checked_at"
      `)
      await tx.$executeRaw(Prisma.sql`
        INSERT INTO "AffiliateOfferHealth" ("offer_id", "available", "failure_reason", "checked_at")
        SELECT v."offer_id", v."available", v."failure_reason", (now() AT TIME ZONE 'UTC')
        FROM unnest(
          ${offers.map((row) => row.offerId)}::text[],
          ${offers.map((row) => row.available)}::boolean[],
          ${offers.map((row) => row.failureReason)}::text[],
          ${offers.map((row) => row.deepLinkTemplate)}::text[],
          ${offers.map((row) => row.allowedHost)}::text[]
        ) AS v("offer_id", "available", "failure_reason", "deep_link_template", "allowed_host")
        JOIN "AffiliateOffer" o
          ON o."id" = v."offer_id" AND o."deep_link_template" = v."deep_link_template"
        JOIN "CommercePartner" p
          ON p."id" = o."partner_id" AND p."allowed_host" = v."allowed_host"
        ON CONFLICT ("offer_id") DO UPDATE SET
          "available" = EXCLUDED."available",
          "failure_reason" = EXCLUDED."failure_reason",
          "checked_at" = EXCLUDED."checked_at"
      `)
    })
  }

  /**
   * Story 8.4 Decision 5: the click-time guard rejected this offer's resolved
   * URL, so it is marked unavailable until the next passing validation run.
   * Conditioned on the template and host the guard checked, like the weekly
   * write, so a click that read a row before its repair cannot hide the
   * repaired offer. Only the rejection reason is stored, never the template,
   * URL or token.
   */
  async recordOfferUnavailable(input: {
    readonly offerId: string
    readonly deepLinkTemplate: string
    readonly allowedHost: string
    readonly failureReason: string
  }): Promise<void> {
    await this.prisma.$executeRaw(Prisma.sql`
      INSERT INTO "AffiliateOfferHealth" ("offer_id", "available", "failure_reason", "checked_at")
      SELECT o."id", false, ${input.failureReason}, (now() AT TIME ZONE 'UTC')
      FROM "AffiliateOffer" o
      JOIN "CommercePartner" p ON p."id" = o."partner_id"
      WHERE o."id" = ${input.offerId}
        AND o."deep_link_template" = ${input.deepLinkTemplate}
        AND p."allowed_host" = ${input.allowedHost}
      ON CONFLICT ("offer_id") DO UPDATE SET
        "available" = false,
        "failure_reason" = EXCLUDED."failure_reason",
        "checked_at" = EXCLUDED."checked_at"
    `)
  }

  // --- Clicks --------------------------------------------------------------

  /**
   * The 60-second product rule, evaluated on the database clock.
   *
   * `created_at > now() - interval '60 seconds'` is strictly greater, so a click
   * at exactly 60.000 seconds is a miss and mints a fresh row. That boundary is
   * asserted on both sides, which is why it is stated as an interval here rather
   * than as a JavaScript timestamp computed by the caller.
   */
  async findRecentClick(
    userId: string,
    offerId: string,
    recommendationId: string
  ): Promise<CommerceClickRow | null> {
    const rows = await this.prisma.$queryRaw<CommerceClickRow[]>(Prisma.sql`
      SELECT "id", "token", "offer_id"
      FROM "AffiliateClick"
      WHERE "user_id" = ${userId}
        AND "offer_id" = ${offerId}
        AND "recommendation_id" = ${recommendationId}
        AND "created_at" > (now() AT TIME ZONE 'UTC') - interval '60 seconds'
      ORDER BY "created_at" DESC
      LIMIT 1
    `)

    return rows[0] ?? null
  }

  /**
   * Re-read after an insert lost the race on `AffiliateClick_dedupe_minute_key`.
   *
   * This ignores the 60-second window and takes the newest row for the triple,
   * because the only way to reach it is a unique-index conflict, and the row
   * that caused the conflict is by definition in the same minute bucket and
   * therefore under a minute old.
   */
  async findLatestClick(
    userId: string,
    offerId: string,
    recommendationId: string
  ): Promise<CommerceClickRow | null> {
    const row = await this.prisma.affiliateClick.findFirst({
      where: {
        user_id: userId,
        offer_id: offerId,
        recommendation_id: recommendationId,
      },
      orderBy: { created_at: 'desc' },
      select: { id: true, token: true, offer_id: true },
    })
    return row
  }

  /**
   * The id and its token are both supplied by the caller rather than defaulted
   * by the database, because the token is an HMAC over the id: computing it
   * requires knowing the id first, and a create-then-update would leave a
   * tokenless row visible to a concurrent reader.
   */
  async createClick(input: CreateAffiliateClickInput): Promise<CommerceClickRow> {
    const click = await this.prisma.affiliateClick.create({
      data: {
        id: input.id,
        token: input.token,
        user_id: input.userId,
        offer_id: input.offerId,
        partner_id: input.partnerId,
        recommendation_id: input.recommendationId,
        scenario: input.scenario,
        surface: input.surface,
        locale_region: input.localeRegion,
      },
      select: { id: true, token: true, offer_id: true },
    })
    return click
  }

  // --- Retention -----------------------------------------------------------

  async findExpiredConversionIds(
    cutoff: Date,
    limit: number
  ): Promise<readonly string[]> {
    const rows = await this.prisma.affiliateConversion.findMany({
      where: { received_at: { lt: cutoff } },
      select: { id: true },
      orderBy: { received_at: 'asc' },
      take: limit,
    })
    return rows.map((row) => row.id)
  }

  async deleteConversionsByIds(ids: readonly string[]): Promise<number> {
    if (ids.length === 0) {
      return 0
    }
    const result = await this.prisma.affiliateConversion.deleteMany({
      where: { id: { in: [...ids] } },
    })
    return result.count
  }

  async findExpiredClickIds(cutoff: Date, limit: number): Promise<readonly string[]> {
    const rows = await this.prisma.affiliateClick.findMany({
      where: { created_at: { lt: cutoff } },
      select: { id: true },
      orderBy: { created_at: 'asc' },
      take: limit,
    })
    return rows.map((row) => row.id)
  }

  async deleteClicksByIds(ids: readonly string[]): Promise<number> {
    if (ids.length === 0) {
      return 0
    }
    const result = await this.prisma.affiliateClick.deleteMany({
      where: { id: { in: [...ids] } },
    })
    return result.count
  }

  /**
   * Story 5.2: BillingEvent shares the 24-month commerce horizon (Open
   * question 4's sign-off). The append-only trigger blocks UPDATE, not DELETE
   * — deliberately, exactly so this pruner can run. Rows still owing a
   * forward (`forward_due` unmet) are never pruned regardless of age: an
   * unmet payment obligation must not age out of existence.
   */
  async findExpiredBillingEventIds(
    cutoff: Date,
    limit: number
  ): Promise<readonly string[]> {
    const rows = await this.prisma.billingEvent.findMany({
      where: {
        received_at: { lt: cutoff },
        NOT: { forward_due: true, forwarded_at: null },
      },
      select: { id: true },
      orderBy: { received_at: 'asc' },
      take: limit,
    })
    return rows.map((row) => row.id)
  }

  async deleteBillingEventsByIds(ids: readonly string[]): Promise<number> {
    if (ids.length === 0) {
      return 0
    }
    const result = await this.prisma.billingEvent.deleteMany({
      where: { id: { in: [...ids] } },
    })
    return result.count
  }
}
