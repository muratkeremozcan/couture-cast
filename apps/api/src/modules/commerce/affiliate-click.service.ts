// Story 5.1 Task 4 step 1 owner: deduplicate clicks and mint attribution in `apps/api/src/modules/commerce/affiliate-click.service.ts`
// Story 6.7b click owner: the community branch and re-check in `apps/api/src/modules/commerce/affiliate-click.service.ts`
import { randomUUID } from 'node:crypto'
import {
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common'
import { Prisma } from '@prisma/client'
import {
  COMMERCE_AUDIENCE_INELIGIBLE_MESSAGE,
  COMMERCE_DISABLED_MESSAGE,
  COMMERCE_OFFER_NOT_FOUND_MESSAGE,
  COMMERCE_OPTED_OUT_MESSAGE,
  COMMERCE_SPONSORSHIP_NOT_FOUND_MESSAGE,
  PALETTE_CONSENT_REQUIRED_MESSAGE,
  isAffiliateCommunitySurface,
  scenarioNameSchema,
  type AffiliateClickRequest,
  type AffiliateCommunitySurface,
} from '../../contracts/http.js'
import { createBaseLogger } from '../../logger/pino.config.js'
import { FeatureFlagsService } from '../feature-flags/feature-flags.service.js'
import {
  isAffiliateAudienceEligible,
  resolveLocaleRegion,
} from './affiliate-offer.service.js'
import { buildAffiliateRedirectUrl } from './affiliate-deep-link.js'
import { AffiliateClickTelemetry } from './affiliate-click.telemetry.js'
import { mintClickToken, requireClickTokenSecret } from './commerce-click-token.js'
import {
  CommerceRepository,
  type CommerceClickOffer,
  type CommerceClickRow,
  type CommerceUserContext,
} from './commerce.repository.js'
import { COMMUNITY_SCENARIO } from './community-sponsorship.constants.js'
import { CommunitySponsorshipService } from './community-sponsorship.service.js'

export type RecordAffiliateClickInput = AffiliateClickRequest & {
  readonly userId: string
  readonly acceptLanguage?: string | undefined
}

export type RecordAffiliateClickResult = {
  readonly redirectUrl: string
  /** True on a fresh mint (201), false on a deduped replay (200). */
  readonly created: boolean
}

/**
 * The scenario stored on a click whose recommendation could not be resolved.
 *
 * Decision 7 forbids failing a click because the recommendation rotated behind
 * the cache, and `AffiliateClick.scenario` is a non-null column, so the row
 * still has to say something. It says this, and the analytics event is skipped
 * for that click rather than being emitted with an invented scenario: the click
 * record is the commercial fact and must survive, while the event is a reporting
 * convenience whose `scenario` property is a closed enum.
 */
const UNRESOLVED_SCENARIO = 'unknown'

/**
 * Story 5.4 Decision 7: an advisor click has no `ScenarioOutfit`, so without
 * a dedicated sentinel every advisor click would fall into the
 * `UNRESOLVED_SCENARIO` path meant for a genuinely-missing garment
 * recommendation and emit nothing. This sentinel is stored on the click row
 * (never trusted from the client) and is what the advisor branch below emits
 * `advisor_offer_clicked` instead of running the garment scenario lookup at
 * all.
 */
const ADVISOR_SCENARIO = 'advisor'

/**
 * The `recommendation_id` stored on a garment click whose recommendation the
 * acting user does not own, or which no longer exists.
 *
 * WHAT THIS CLOSES. The 60-second dedupe index is
 * `(user_id, offer_id, recommendation_id, minute)`, so it is a rate limit only
 * while the client cannot choose the third column. Story 5.4 established that
 * for the advisor path by deriving the value from the session; the garment path
 * kept taking `input.recommendationId` verbatim, so a caller sending a fresh
 * random string per request minted unlimited attributed clicks for one offer
 * inside one minute, on the index meant to prevent exactly that.
 *
 * WHY A SENTINEL RATHER THAN A REJECTION. `findRecommendationScenario` already
 * scopes its lookup to `user_id`, so an unresolvable id is either forged or
 * rotated -- and the two are indistinguishable from here. Rejecting would
 * punish the rotated case, which Decision 7 forbids on purpose: the ritual
 * response is cached in Redis and again on the device, so a genuine tap can
 * legitimately carry an id whose `OutfitRecommendation` row is gone. Collapsing
 * every unresolvable id onto one value keeps that tap working while giving a
 * forger a single dedupe bucket instead of an unbounded supply of them.
 *
 * A caller who sends this string literally lands in the same bucket, which is
 * the intended outcome rather than a bypass.
 */
const UNRESOLVED_RECOMMENDATION_ID = 'unresolved'

/**
 * Story 5.1 Task 4: the attributed click endpoint's rules.
 *
 * The evaluation order below is fixed by decision 9 and is the reason status
 * assertions in this feature are deterministic: 503 (feature disabled), then 403
 * (audience), then 403 (opted out), then 404 (unknown, inactive, out-of-window
 * or unavailable offer, Story 8.4), then 404 again when the resolved URL fails
 * the per-request guard (which also marks the offer unavailable). The kill switch
 * outranks everything, because a disabled feature must report as disabled rather
 * than as a permission problem the user could try to fix.
 */
@Injectable()
export class AffiliateClickService {
  private readonly logger = createBaseLogger().child({ feature: 'commerce-clicks' })
  private cachedClickTokenSecret: string | undefined

  constructor(
    @Inject(FeatureFlagsService)
    private readonly featureFlags: FeatureFlagsService,
    @Inject(CommerceRepository)
    private readonly repository: CommerceRepository,
    @Inject(AffiliateClickTelemetry)
    private readonly telemetry: AffiliateClickTelemetry,
    @Inject(CommunitySponsorshipService)
    private readonly sponsorships: CommunitySponsorshipService
  ) {}

  /**
   * Resolved on first use and memoised, NOT in the constructor.
   *
   * An earlier version resolved it at construction, reasoning that a missing
   * production secret should fail at boot rather than on the first click. That
   * is the right instinct for a mandatory secret and the wrong one here. Nest
   * instantiates every provider while the application bootstraps, so a throw in
   * this constructor takes down the ENTIRE API: health, ritual, wardrobe, and
   * everything else, with `FUNCTION_INVOCATION_FAILED` on every route. It did
   * exactly that on the first preview deployment of this story.
   *
   * Affiliate commerce sits behind a kill switch that defaults to false, so an
   * environment that has not configured it is a normal, expected environment.
   * The blast radius of a missing secret has to be the click endpoint alone.
   */
  private getClickTokenSecret(): string {
    this.cachedClickTokenSecret ??= requireClickTokenSecret()
    return this.cachedClickTokenSecret
  }

  async recordClick(
    input: RecordAffiliateClickInput
  ): Promise<RecordAffiliateClickResult> {
    // A truthiness check rather than `!== true`: `FeatureFlagValue` resolves to
    // the literal type of the flag's `defaultValue`, so this key is statically
    // `false` even though it is `boolean` at runtime.
    const flagEnabled = await this.featureFlags.getFeatureFlag(
      'commerce_affiliate_enabled',
      input.userId
    )
    if (!flagEnabled) {
      throw new ServiceUnavailableException(COMMERCE_DISABLED_MESSAGE)
    }

    const [userContext, storedPreference] = await Promise.all([
      this.repository.findUserCommerceContext(input.userId),
      this.repository.findAffiliateCtasEnabled(input.userId),
    ])

    if (!isAffiliateAudienceEligible(userContext)) {
      throw new ForbiddenException(COMMERCE_AUDIENCE_INELIGIBLE_MESSAGE)
    }

    if (storedPreference === false) {
      throw new ForbiddenException(COMMERCE_OPTED_OUT_MESSAGE)
    }

    // Story 6.7b: a community surface is decided by the post's sponsorship
    // link, re-checked here in full before the dedupe lookup and before the
    // offer-row branch below. The surface only selects which rule applies;
    // the rule itself reads server data, so a caller cannot reach a garment or
    // advisor offer through it.
    if (isAffiliateCommunitySurface(input.surface)) {
      return this.recordCommunityClick(input, input.surface, userContext)
    }

    /**
     * The offer is re-checked for status and window; the outfit is deliberately
     * NOT re-derived. The recommendation the CTA was rendered on may be minutes
     * old and served from a device cache, so re-running slot matching would
     * reject a genuine tap because the server rotated the outfit behind it.
     */
    const offer = await this.repository.findActiveClickOffer(input.offerId)
    if (!offer) {
      throw new NotFoundException(COMMERCE_OFFER_NOT_FOUND_MESSAGE)
    }

    // Decision 7: branch on the OFFER ROW's advisor_slot, never on the
    // client-supplied `input.surface`. Keying on the client-supplied surface
    // would let a caller mint `advisor_offer_clicked` for a garment offer, or
    // route a real advisor click down the scenario-lookup path by sending
    // `mobile_hero`.
    const isAdvisorClick = offer.advisor_slot !== null

    /*
     * NEITHER BRANCH TRUSTS THE CLIENT'S `recommendationId` FOR THE DEDUPE KEY.
     *
     * An advisor click's is the acting user's own `PaletteProfile.id`, read
     * from the session. A garment click's is the id the client sent, but only
     * once `findRecommendationScenario` has confirmed it names a row that user
     * owns -- the same lookup that was already being made for `scenario`,
     * hoisted above the dedupe check so its answer can gate the key as well.
     * Anything it cannot resolve collapses onto `UNRESOLVED_RECOMMENDATION_ID`.
     *
     * The lookup moving earlier is the whole change on the garment side. It was
     * already running on every click; it just ran after the dedupe check had
     * already used the untrusted value.
     */
    const scenario = isAdvisorClick
      ? ADVISOR_SCENARIO
      : await this.repository.findRecommendationScenario(
          input.userId,
          input.recommendationId
        )

    let recommendationId: string
    if (isAdvisorClick) {
      recommendationId = await this.resolveAdvisorRecommendationId(input.userId)
    } else {
      recommendationId =
        scenario === null ? UNRESOLVED_RECOMMENDATION_ID : input.recommendationId
    }

    const localeRegion = resolveLocaleRegion({
      savedLocale: userContext.locale,
      acceptLanguage: input.acceptLanguage,
    })
    const minted = await this.mintOrReplay({
      userId: input.userId,
      offer,
      recommendationId,
      scenario: scenario ?? UNRESOLVED_SCENARIO,
      surface: input.surface,
      localeRegion,
    })
    if (!minted.created) {
      return minted
    }

    // After the row commits, and fail-open: a degraded PostHog must never drop a
    // commercial click record. There is no telemetry-claim row here and no
    // rollback on telemetry failure.
    if (isAdvisorClick && offer.advisor_slot) {
      await this.telemetry.recordAdvisorOfferClicked({
        userId: input.userId,
        partnerId: offer.partner_slug,
        offerId: offer.offer_id,
        advisorSlot: offer.advisor_slot,
        platform: input.platform ?? 'web',
      })
    } else {
      const analyticsScenario = scenarioNameSchema.safeParse(scenario)
      if (analyticsScenario.success) {
        await this.telemetry.recordCtaClicked({
          userId: input.userId,
          partnerId: offer.partner_slug,
          offerId: offer.offer_id,
          scenario: analyticsScenario.data,
          surface: input.surface,
          localeRegion,
          // The value that was STORED, so the event and the click row can be
          // joined. They differed the moment an unresolvable id started
          // collapsing onto the sentinel, and an analytics id that no click row
          // carries is worse than no id at all.
          recommendationId,
        })
      } else {
        this.logger.warn(
          { recommendationId: input.recommendationId },
          'affiliate_cta_clicked_scenario_unresolved'
        )
      }
    }

    return minted
  }

  /**
   * Story 6.7b: a click from a community card, the City Spotlight or the Home
   * teaser. `recommendationId` is the post id. The full eligibility rule runs
   * first (link, window, offer, partner, region, public post), so a link that
   * ended between the read and the tap, or a replay inside 60 seconds after it
   * ended, is a 404 with no redirect and no row. The stored row carries the
   * post id and `scenario = 'community'`; the event carries neither.
   */
  private async recordCommunityClick(
    input: RecordAffiliateClickInput,
    surface: AffiliateCommunitySurface,
    userContext: CommerceUserContext
  ): Promise<RecordAffiliateClickResult> {
    const clickable = await this.sponsorships.isClickable({
      postId: input.recommendationId,
      offerId: input.offerId,
      locale: userContext.locale,
      acceptLanguage: input.acceptLanguage,
    })
    if (!clickable) {
      throw new NotFoundException(COMMERCE_SPONSORSHIP_NOT_FOUND_MESSAGE)
    }

    // The eligibility query already proved the offer active, in window and a
    // garment offer; this read fetches what building the URL needs.
    const offer = await this.repository.findActiveClickOffer(input.offerId)
    if (!offer || offer.advisor_slot !== null) {
      throw new NotFoundException(COMMERCE_SPONSORSHIP_NOT_FOUND_MESSAGE)
    }

    const localeRegion = resolveLocaleRegion({
      savedLocale: userContext.locale,
      acceptLanguage: input.acceptLanguage,
    })
    const minted = await this.mintOrReplay({
      userId: input.userId,
      offer,
      recommendationId: input.recommendationId,
      scenario: COMMUNITY_SCENARIO,
      surface,
      localeRegion,
    })

    // After the row commits, and fail-open, exactly like the hero event.
    if (minted.created) {
      await this.telemetry.recordCtaClicked({
        userId: input.userId,
        partnerId: offer.partner_slug,
        offerId: offer.offer_id,
        surface,
        localeRegion,
      })
    }

    return minted
  }

  /**
   * The 60-second dedupe, then a fresh mint. A deduped replay emits no second
   * analytics event, by design: two taps inside a minute are one intent, and
   * double-counting them would inflate the PRD's click-through metric. Callers
   * emit on `created` only.
   */
  private async mintOrReplay(input: {
    readonly userId: string
    readonly offer: CommerceClickOffer
    readonly recommendationId: string
    readonly scenario: string
    readonly surface: string
    readonly localeRegion: string
  }): Promise<RecordAffiliateClickResult> {
    const existing = await this.repository.findRecentClick(
      input.userId,
      input.offer.offer_id,
      input.recommendationId
    )
    if (existing) {
      return {
        redirectUrl: await this.resolveRedirectUrl(input.offer, existing.token),
        created: false,
      }
    }

    const clickId = randomUUID()
    const token = mintClickToken(clickId, this.getClickTokenSecret())
    // Built and validated BEFORE the insert. An offer whose resolved URL fails
    // validation must create no click row at all, so the check cannot come after
    // the write.
    const redirectUrl = await this.resolveRedirectUrl(input.offer, token)

    const click = await this.insertClick({
      id: clickId,
      token,
      userId: input.userId,
      offerId: input.offer.offer_id,
      partnerId: input.offer.partner_id,
      recommendationId: input.recommendationId,
      scenario: input.scenario,
      surface: input.surface,
      localeRegion: input.localeRegion,
    })

    if (click.id !== clickId) {
      // The unique dedupe index rejected this insert and the winner's row was
      // re-read. That is a deduped replay, not a fresh mint.
      return {
        redirectUrl: await this.resolveRedirectUrl(input.offer, click.token),
        created: false,
      }
    }

    return { redirectUrl, created: true }
  }

  /**
   * Story 8.4 Decision 5: the per-request guard, kept as defence in depth.
   *
   * The weekly `affiliate-catalog-validation` job marks a bad row unavailable,
   * and every catalog read (this endpoint's `findActiveClickOffer` included)
   * then skips it, so the card renders neutral and a held offer id answers
   * 404. This guard catches a row that broke after the last run: it records
   * the offer unavailable with the same rejection reason, so the next ritual
   * drops the shop action, and answers the same 404 an unavailable offer gets.
   * No request answers 500 for bad catalog data. A failed health write is
   * logged and still answers 404; the next weekly run records the result.
   */
  private async resolveRedirectUrl(
    offer: CommerceClickOffer,
    token: string
  ): Promise<string> {
    const result = buildAffiliateRedirectUrl(
      offer.deep_link_template,
      offer.allowed_host,
      token
    )

    if (!result.ok) {
      // The rejection reason is logged; the template, the resolved URL, and the
      // token are not. A click token in a log line is a bearer credential for
      // conversion attribution.
      this.logger.error(
        {
          offerId: offer.offer_id,
          partnerId: offer.partner_slug,
          reason: result.reason,
        },
        'affiliate_offer_redirect_invalid'
      )
      try {
        await this.repository.recordOfferUnavailable({
          offerId: offer.offer_id,
          deepLinkTemplate: offer.deep_link_template,
          allowedHost: offer.allowed_host,
          failureReason: result.reason,
        })
      } catch (error) {
        this.logger.error(
          { error, offerId: offer.offer_id },
          'affiliate_offer_health_write_failed'
        )
      }
      throw new NotFoundException(COMMERCE_OFFER_NOT_FOUND_MESSAGE)
    }

    return result.url
  }

  /**
   * The acting user's own `PaletteProfile.id` for an advisor click.
   *
   * `findPaletteProfileId` answers only for a user whose consent is CURRENT, so
   * this refuses two cases with one message: a caller who never granted consent
   * (no advisor card was ever rendered for them, so there is nothing to
   * attribute) and one who granted it and then erased their palette, whose row
   * survives with `consent_revoked_at` stamped by design. Refusing with the
   * consent message is accurate for both, and is the same 403 the advisor's own
   * routes answer, rather than inventing a second vocabulary for one edge.
   */
  private async resolveAdvisorRecommendationId(userId: string): Promise<string> {
    const profileId = await this.repository.findPaletteProfileId(userId)
    if (!profileId) {
      throw new ForbiddenException(PALETTE_CONSENT_REQUIRED_MESSAGE)
    }
    return profileId
  }

  /**
   * Inserts the click, and on a lost race against
   * `AffiliateClick_dedupe_minute_key` re-reads the row that won.
   *
   * The index is a concurrency backstop rather than the product rule: it buckets
   * by minute, so 10:00:59 and 10:01:01 land in different buckets and both
   * insert, which is correct because the service's own 60-second check is what
   * decides the window. What the index guarantees is that two simultaneous taps
   * cannot both create a row.
   */
  private async insertClick(
    input: Parameters<CommerceRepository['createClick']>[0]
  ): Promise<CommerceClickRow> {
    try {
      return await this.repository.createClick(input)
    } catch (error: unknown) {
      if (
        !(error instanceof Prisma.PrismaClientKnownRequestError) ||
        error.code !== 'P2002'
      ) {
        throw error
      }

      const winner = await this.repository.findLatestClick(
        input.userId,
        input.offerId,
        input.recommendationId
      )
      if (!winner) {
        // The conflict was real but the winning row is gone. Rethrowing is the
        // honest outcome: inventing a second row would defeat the index.
        throw error
      }
      return winner
    }
  }
}
