import { Inject, Injectable } from '@nestjs/common'
import { createBaseLogger } from '../../logger/pino.config.js'
import { buildAffiliateRedirectUrl } from './affiliate-deep-link.js'
import {
  CommerceRepository,
  type CatalogHealthResult,
  type CatalogValidationSnapshot,
  type OfferHealthResult,
  type PartnerHealthResult,
} from './commerce.repository.js'

/**
 * Story 8.4: the weekly affiliate catalog validation (PRD NFR Integration 2).
 *
 * Every offer is checked with the SAME `buildAffiliateRedirectUrl` the click
 * endpoint runs per request, so a row cannot pass here and fail at click time
 * or the reverse. The check is string rules only: no request reaches a partner
 * host, so there is no outbound traffic to rate-limit, leak or flake on.
 *
 * The worker runs `validateCatalog` as the `affiliate-catalog-validation` Job
 * Scheduler on the `billing-reconciliation` queue
 * (`billing-reconciliation.scheduler.ts`); `workers/bootstrap.ts` constructs
 * this service by hand like every other worker dependency.
 */

/**
 * Stands in for the minted click token. It has the base64url alphabet a real
 * HMAC token has, so substitution cannot change the parse, and it is not a
 * secret: it never reaches a client, a row or a log.
 */
export const CATALOG_VALIDATION_PROBE_TOKEN = 'catalogValidationProbe'

export type PartnerFailureReason = 'invalid_allowed_host' | 'all_entries_failed'

/**
 * An `allowed_host` is usable only when it is a bare hostname: what the URL
 * parser reads back as the hostname of `https://<host>/` must be the value
 * itself. That rejects an empty value, a scheme, a port, a path, userinfo and
 * embedded spaces, each of which would make the dot-suffix rule compare
 * against something that is not a host.
 */
export function isUsableAllowedHost(allowedHost: string): boolean {
  const host = allowedHost.trim().toLowerCase()
  if (host.length === 0) {
    return false
  }
  try {
    return new URL(`https://${host}/`).hostname === host
  } catch {
    return false
  }
}

/**
 * Pure: the whole run's verdict from one catalog snapshot.
 *
 * Offer rule (Decision 2): unavailable when the shared validator rejects the
 * template against its partner's `allowed_host`, with the validator's reason.
 * Partner rule (Decision 3): unavailable with `invalid_allowed_host` when the
 * host is not a bare hostname, otherwise with `all_entries_failed` when it has
 * at least one active entry and every active entry failed. One failing entry
 * never hides a healthy sibling.
 */
export function evaluateCatalog(
  snapshot: CatalogValidationSnapshot
): CatalogHealthResult {
  const hostByPartner = new Map(
    snapshot.partners.map((partner) => [partner.id, partner.allowed_host])
  )

  const offers: OfferHealthResult[] = snapshot.offers.map((offer) => {
    const verdict = buildAffiliateRedirectUrl(
      offer.deep_link_template,
      hostByPartner.get(offer.partner_id) ?? '',
      CATALOG_VALIDATION_PROBE_TOKEN
    )
    return verdict.ok
      ? { offerId: offer.id, available: true, failureReason: null }
      : { offerId: offer.id, available: false, failureReason: verdict.reason }
  })

  const availableByOffer = new Map(
    offers.map((offer) => [offer.offerId, offer.available])
  )

  const partners: PartnerHealthResult[] = snapshot.partners.map((partner) => {
    const owned = snapshot.offers.filter((offer) => offer.partner_id === partner.id)
    const failed = owned.filter((offer) => availableByOffer.get(offer.id) === false)
    const active = owned.filter((offer) => offer.status === 'active')
    const activeFailed = active.filter(
      (offer) => availableByOffer.get(offer.id) === false
    )

    let failureReason: PartnerFailureReason | null = null
    if (!isUsableAllowedHost(partner.allowed_host)) {
      failureReason = 'invalid_allowed_host'
    } else if (active.length > 0 && activeFailed.length === active.length) {
      failureReason = 'all_entries_failed'
    }

    return {
      partnerId: partner.id,
      available: failureReason === null,
      failureReason,
      entriesChecked: owned.length,
      entriesFailed: failed.length,
    }
  })

  return { offers, partners }
}

export type CatalogValidationSummary = {
  readonly partnersChecked: number
  readonly partnersUnavailable: number
  readonly offersChecked: number
  readonly offersUnavailable: number
}

@Injectable()
export class AffiliateCatalogValidationService {
  private readonly logger = createBaseLogger().child({
    feature: 'commerce-catalog-validation',
  })

  constructor(
    @Inject(CommerceRepository)
    private readonly repository: CommerceRepository
  ) {}

  /**
   * Reads the catalog, evaluates it and saves every result in one
   * transaction. A failure logs and rethrows so BullMQ retries the job; the
   * previous run's results stay in place, and the catalog is never marked
   * all-healthy or all-down by accident. Logs carry counts and ids only.
   */
  async validateCatalog(): Promise<CatalogValidationSummary> {
    try {
      const result = evaluateCatalog(await this.repository.listCatalogForValidation())
      await this.repository.saveCatalogHealth(result)

      const summary: CatalogValidationSummary = {
        partnersChecked: result.partners.length,
        partnersUnavailable: result.partners.filter((partner) => !partner.available)
          .length,
        offersChecked: result.offers.length,
        offersUnavailable: result.offers.filter((offer) => !offer.available).length,
      }
      this.logger.info(
        {
          ...summary,
          unavailableOffers: result.offers
            .filter((offer) => !offer.available)
            .map(({ offerId, failureReason }) => ({ offerId, failureReason })),
          unavailablePartners: result.partners
            .filter((partner) => !partner.available)
            .map(({ partnerId, failureReason }) => ({ partnerId, failureReason })),
        },
        'affiliate_catalog_validated'
      )
      return summary
    } catch (error) {
      this.logger.error({ error }, 'affiliate_catalog_validation_failed')
      throw error
    }
  }
}
