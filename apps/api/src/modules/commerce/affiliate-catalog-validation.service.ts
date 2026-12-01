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
 * host is not a bare hostname. A failing offer hides only itself, so every
 * verdict depends on its own row's inputs alone and none can go stale through
 * an edit to a sibling. Each result carries those inputs for the conditioned
 * write.
 */
export function evaluateCatalog(
  snapshot: CatalogValidationSnapshot
): CatalogHealthResult {
  const hostByPartner = new Map(
    snapshot.partners.map((partner) => [partner.id, partner.allowed_host])
  )
  const countsByPartner = new Map<string, { checked: number; failed: number }>()

  const offers: OfferHealthResult[] = snapshot.offers.map((offer) => {
    const allowedHost = hostByPartner.get(offer.partner_id) ?? ''
    const verdict = buildAffiliateRedirectUrl(
      offer.deep_link_template,
      allowedHost,
      CATALOG_VALIDATION_PROBE_TOKEN
    )
    const counts = countsByPartner.get(offer.partner_id) ?? { checked: 0, failed: 0 }
    counts.checked += 1
    if (!verdict.ok) counts.failed += 1
    countsByPartner.set(offer.partner_id, counts)
    return {
      offerId: offer.id,
      available: verdict.ok,
      failureReason: verdict.ok ? null : verdict.reason,
      deepLinkTemplate: offer.deep_link_template,
      allowedHost,
    }
  })

  const partners: PartnerHealthResult[] = snapshot.partners.map((partner) => {
    const usable = isUsableAllowedHost(partner.allowed_host)
    const counts = countsByPartner.get(partner.id) ?? { checked: 0, failed: 0 }
    return {
      partnerId: partner.id,
      available: usable,
      failureReason: usable ? null : 'invalid_allowed_host',
      entriesChecked: counts.checked,
      entriesFailed: counts.failed,
      allowedHost: partner.allowed_host,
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
   * Reads the catalog, evaluates it and saves every result atomically. A
   * failure rejects to the caller (the hosted maintenance loop logs
   * `affiliate_catalog_validation_failed` and retries next tick; BullMQ retries
   * the general worker's job); the previous run's results stay in place, so
   * the catalog is never marked all-healthy or all-down by accident. The log
   * carries counts, ids and reasons only.
   */
  async validateCatalog(): Promise<CatalogValidationSummary> {
    const result = evaluateCatalog(await this.repository.listCatalogForValidation())
    await this.repository.saveCatalogHealth(result)

    const summary: CatalogValidationSummary = {
      partnersChecked: result.partners.length,
      partnersUnavailable: result.partners.filter((partner) => !partner.available).length,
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
  }
}
