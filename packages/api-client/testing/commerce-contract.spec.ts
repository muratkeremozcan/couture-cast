// Learning path Step 33: Affiliate "Shop this look" CTA.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-33-affiliate-shop-this-look-cta
// Learning path Step 47: Sponsored community highlights.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-47-sponsored-community-highlights
// Learning path Step 107: Affiliate catalog validation and the neutral outfit card.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-107-affiliate-catalog-validation-and-the-neutral-outfit-card
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  affiliateClickRequestSchema,
  affiliateClickResponseSchema,
  affiliateSurfaceSchema,
  affiliateWebhookHeadersSchema,
  affiliateWebhookPayloadSchema,
  affiliateWebhookResponseSchema,
  badRequestHttpErrorSchema,
  commercePreferenceResponseSchema,
  commercePreferenceSchema,
  forbiddenHttpErrorSchema,
  internalServerErrorHttpErrorSchema,
  notFoundHttpErrorSchema,
  scenarioOutfitSchema,
  serviceUnavailableHttpErrorSchema,
  shopThisLookSchema,
  unauthorizedHttpErrorSchema,
  updateCommercePreferenceInputSchema,
  updateCommercePreferenceResponseSchema,
  COMMERCE_AUDIENCE_INELIGIBLE_MESSAGE,
  COMMERCE_DISABLED_MESSAGE,
  COMMERCE_OFFER_NOT_FOUND_MESSAGE,
  COMMERCE_OPTED_OUT_MESSAGE,
  WEBHOOK_SIGNATURE_INVALID_MESSAGE,
} from '../src/contracts/http'
import * as commerceContractExports from '../src/contracts/http/commerce'
import {
  affiliateConversionRecordedPropertiesSchema,
  affiliateCtaClickedPropertiesSchema,
  affiliateCtaShownPropertiesSchema,
  trackAffiliateCtaClicked,
  trackAffiliateCtaShown,
} from '../src/types/analytics-events'
import {
  createAffiliateClickRequestFixture,
  createAffiliateWebhookPayloadFixture,
  createCommercePreferenceFixture,
  createShopThisLookFixture,
  DISALLOWED_ANALYTICS_PROPERTY_FIXTURES,
} from '../src/testing/commerce-fixtures'

/**
 * Story 5.1 Task 8: the consumer-side contract for affiliate commerce.
 *
 * This suite asserts the PUBLISHED SHAPES only. Whether a user is eligible, when
 * a click dedupes, and which offer wins are business rules, proven in the API
 * unit and PostgreSQL integration suites. A green run here says nothing about
 * any of them.
 */

const baseOutfit = {
  id: 'rec-morning-1',
  scenario: 'morning' as const,
  garmentIds: ['garment-1'],
  reasoningBadges: [
    { key: 'wind_layer', label: 'Wind layer', bullets: ['Wind is high this morning.'] },
  ],
  comfortNotes: 'Layer up; it will feel cooler than it reads.',
}

describe('shopThisLook on a scenario outfit', () => {
  it('carries one partner, one offer, and the matched slot', () => {
    const parsed = scenarioOutfitSchema.parse({
      ...baseOutfit,
      shopThisLook: createShopThisLookFixture(),
    })

    expect(parsed.shopThisLook).toEqual({
      partnerId: 'sample-partner',
      partnerDisplayName: 'Sample Partner',
      offerId: 'offer-fixture-1',
      offerTitle: 'Everyday Layering Tee',
      garmentCategory: 'top',
    })
  })

  it('accepts an explicit null for an ineligible card', () => {
    const parsed = scenarioOutfitSchema.parse({ ...baseOutfit, shopThisLook: null })

    expect(parsed.shopThisLook).toBeNull()
  })

  /**
   * The field is `.nullable()` and deliberately NOT `.optional()`. An earlier
   * draft had both, which recreates the absent-versus-null ambiguity the design
   * exists to remove: a client would have to decide whether a missing key meant
   * "not eligible" or "this server is older than the feature".
   */
  it('rejects an outfit that omits the key entirely', () => {
    expect(() => scenarioOutfitSchema.parse(baseOutfit)).toThrow()
  })

  it('rejects an explicit undefined, for the same reason', () => {
    expect(() =>
      scenarioOutfitSchema.parse({ ...baseOutfit, shopThisLook: undefined })
    ).toThrow()
  })

  /**
   * The block is `.strict()` and carries no URL. The deep link is built
   * server-side at click time, which is what makes the outbound host validation
   * meaningful: a URL the client already held could be opened without ever
   * minting an attributed click.
   */
  it.each([
    { name: 'a redirect URL', extra: { redirectUrl: 'https://partner.test/shop' } },
    { name: 'a deep link template', extra: { deepLinkTemplate: 'https://p.test/{t}' } },
    { name: 'a click token', extra: { clickToken: 'tok-1' } },
    { name: 'a raw user id', extra: { userId: 'user-1' } },
  ])('rejects a block carrying $name', ({ extra }) => {
    expect(() =>
      shopThisLookSchema.parse({ ...createShopThisLookFixture(), ...extra })
    ).toThrow()
  })

  it.each([
    { name: 'an empty partner slug', overrides: { partnerId: '' } },
    { name: 'an empty display name', overrides: { partnerDisplayName: '' } },
    { name: 'an empty offer id', overrides: { offerId: '' } },
    { name: 'an empty offer title', overrides: { offerTitle: '' } },
    { name: 'an unknown garment category', overrides: { garmentCategory: 'hat' } },
  ])('rejects $name', ({ overrides }) => {
    expect(() =>
      shopThisLookSchema.parse({ ...createShopThisLookFixture(), ...overrides })
    ).toThrow()
  })
})

describe('commerce preferences', () => {
  it('reads as a single boolean under data', () => {
    const parsed = commercePreferenceResponseSchema.parse({
      data: createCommercePreferenceFixture(),
    })

    expect(parsed.data.affiliateCtasEnabled).toBe(true)
  })

  it('accepts an opt-out write and echoes the resulting state', () => {
    const input = updateCommercePreferenceInputSchema.parse({
      affiliateCtasEnabled: false,
    })
    const parsed = updateCommercePreferenceResponseSchema.parse({ data: input })

    expect(parsed.data.affiliateCtasEnabled).toBe(false)
  })

  /**
   * The request and response bodies are the same shape on purpose: an unchanged
   * PUT still answers 200 with the current state, so a client has exactly one
   * body to handle whether or not its write moved anything.
   *
   * Asserted behaviourally, because the contract property is that the two accept
   * and reject the same values. A structurally identical redefinition passes; a
   * drifting one fails.
   */
  it.each([
    { name: 'an enabled write', body: { affiliateCtasEnabled: true }, accepted: true },
    { name: 'a disabled write', body: { affiliateCtasEnabled: false }, accepted: true },
    { name: 'a missing field', body: {}, accepted: false },
    {
      name: 'a non-boolean value',
      body: { affiliateCtasEnabled: 'yes' },
      accepted: false,
    },
    {
      name: 'a stringly-typed false',
      body: { affiliateCtasEnabled: 'false' },
      accepted: false,
    },
    {
      name: 'an unknown sibling key',
      body: { affiliateCtasEnabled: true, partnerId: 'x' },
      accepted: false,
    },
  ])('treats $name identically on the write and its echo', ({ body, accepted }) => {
    const writeResult = updateCommercePreferenceInputSchema.safeParse(body)
    const echoResult = commercePreferenceSchema.safeParse(body)

    expect(writeResult.success).toBe(accepted)
    expect(echoResult.success).toBe(accepted)
  })
})

describe('attributed click request', () => {
  it('accepts the three fields a client is allowed to send', () => {
    const parsed = affiliateClickRequestSchema.parse(createAffiliateClickRequestFixture())

    expect(parsed).toEqual({
      offerId: 'offer-fixture-1',
      recommendationId: 'recommendation-fixture-1',
      surface: 'mobile_hero',
    })
  })

  /**
   * `scenario` and `localeRegion` are derived server-side from the
   * recommendation and the resolved locale. Accepting them here would create a
   * spoofable path into a durable attribution record, so `.strict()` is the
   * enforcement and this is the proof.
   */
  it.each([
    { name: 'a scenario', extra: { scenario: 'morning' } },
    { name: 'a locale region', extra: { localeRegion: 'US' } },
    { name: 'a partner id', extra: { partnerId: 'sample-partner' } },
    { name: 'a click token', extra: { clickToken: 'tok-1' } },
  ])('rejects a request that also sends $name', ({ extra }) => {
    expect(() =>
      affiliateClickRequestSchema.parse({
        ...createAffiliateClickRequestFixture(),
        ...extra,
      })
    ).toThrow()
  })

  it('closes the surface enum so it cannot become free text', () => {
    // Story 5.4 adds palette_advisor deliberately (Decision 7), and Story 6.7b
    // the three community surfaces. The enum stays closed: a new surface has
    // to be added here on purpose.
    expect(affiliateSurfaceSchema.options).toEqual([
      'mobile_hero',
      'web_hero',
      'palette_advisor',
      'community_feed',
      'community_spotlight',
      'home_teaser',
    ])
    const webHero = createAffiliateClickRequestFixture({ surface: 'web_hero' })
    expect(affiliateClickRequestSchema.parse(webHero)).toEqual(webHero)
    expect(
      affiliateClickRequestSchema.safeParse({ ...webHero, surface: 'other_hero' }).success
    ).toBe(false)
  })

  it.each([
    { name: 'an over-long offer id', overrides: { offerId: 'o'.repeat(65) } },
    {
      name: 'an over-long recommendation id',
      overrides: { recommendationId: 'r'.repeat(129) },
    },
    { name: 'an empty offer id', overrides: { offerId: '' } },
    { name: 'an empty recommendation id', overrides: { recommendationId: '' } },
  ])('rejects $name', ({ overrides }) => {
    expect(() =>
      affiliateClickRequestSchema.parse(createAffiliateClickRequestFixture(overrides))
    ).toThrow()
  })
})

describe('attributed click response', () => {
  /**
   * 201 on a fresh mint and 200 on a deduped replay share one body, so the
   * STATUS is the only thing that distinguishes them.
   *
   * That distinction cannot be asserted here: a schema has no status. It is
   * asserted over real HTTP in `affiliate-click.controller.spec.ts` and in
   * `commerce-affiliate-clicks.integration.spec.ts`, and pinned per status in
   * both Pact consumer suites. What this asserts is the premise those rest on,
   * which is that the two bodies are genuinely one shape: a client that branched
   * on a body difference instead of the status would be reading a difference
   * that does not exist.
   */
  it('publishes one body shape for both success codes', () => {
    const mintBody = { data: { redirectUrl: 'https://partner.couturecast.test/a?cc=t1' } }
    const dedupeBody = {
      data: { redirectUrl: 'https://partner.couturecast.test/a?cc=t1' },
    }

    expect(affiliateClickResponseSchema.parse(mintBody)).toEqual(
      affiliateClickResponseSchema.parse(dedupeBody)
    )
    /**
     * Read off the SCHEMA, not off a parsed instance. An optional `created` or
     * `deduped` discriminator would be absent from a parsed body that never sent
     * it, so an instance-level key check passes while the contract has already
     * grown the field a client could branch on.
     */
    expect(Object.keys(affiliateClickResponseSchema.shape.data.shape)).toEqual([
      'redirectUrl',
    ])
  })

  it.each([
    { name: 'a relative URL', redirectUrl: '/shop?cc=tok-1' },
    { name: 'a non-URL string', redirectUrl: 'not a url' },
  ])('rejects $name', ({ redirectUrl }) => {
    expect(() => affiliateClickResponseSchema.parse({ data: { redirectUrl } })).toThrow()
  })

  it('rejects a body that leaks the click token alongside the URL', () => {
    expect(() =>
      affiliateClickResponseSchema.parse({
        data: {
          redirectUrl: 'https://partner.couturecast.test/shop?cc=tok-1',
          clickToken: 'tok-1',
        },
      })
    ).toThrow()
  })
})

describe('conversion webhook', () => {
  it('accepts the canonical signed payload', () => {
    const parsed = affiliateWebhookPayloadSchema.parse(
      createAffiliateWebhookPayloadFixture()
    )

    expect(parsed.orderValueMinorUnits).toBe(12_900)
    expect(parsed.currency).toBe('USD')
  })

  it('answers a recorded conversion with the literal received flag', () => {
    expect(affiliateWebhookResponseSchema.parse({ data: { received: true } })).toEqual({
      data: { received: true },
    })
    expect(() =>
      affiliateWebhookResponseSchema.parse({ data: { received: false } })
    ).toThrow()
  })

  it('requires all three signature headers', () => {
    const headers = {
      'x-couture-partner-id': 'sample-partner',
      'x-couture-timestamp': '1786550400',
      'x-couture-signature': 'a'.repeat(64),
    }

    expect(affiliateWebhookHeadersSchema.parse(headers)).toEqual(headers)
    for (const key of Object.keys(headers)) {
      const withoutOne = { ...headers } as Record<string, string>
      delete withoutOne[key]
      expect(() => affiliateWebhookHeadersSchema.parse(withoutOne)).toThrow()
    }
  })

  it.each([
    { name: 'a non-integer timestamp', headers: { 'x-couture-timestamp': '17865.5' } },
    { name: 'a negative timestamp', headers: { 'x-couture-timestamp': '-1' } },
    {
      name: 'an uppercase hex signature',
      headers: { 'x-couture-signature': 'A'.repeat(64) },
    },
    { name: 'a truncated signature', headers: { 'x-couture-signature': 'a'.repeat(63) } },
  ])('rejects $name', ({ headers }) => {
    expect(() =>
      affiliateWebhookHeadersSchema.parse({
        'x-couture-partner-id': 'sample-partner',
        'x-couture-timestamp': '1786550400',
        'x-couture-signature': 'a'.repeat(64),
        ...headers,
      })
    ).toThrow()
  })

  it.each([
    { name: 'floating-point money', overrides: { orderValueMinorUnits: 129.5 } },
    { name: 'negative money', overrides: { orderValueMinorUnits: -1 } },
    { name: 'a lowercase currency', overrides: { currency: 'usd' } },
    { name: 'a non-ISO currency', overrides: { currency: 'DOLLAR' } },
    { name: 'an unknown status', overrides: { status: 'refunded' } },
    { name: 'a non-ISO occurredAt', overrides: { occurredAt: '2026-08-11 10:00:00' } },
    { name: 'an empty event id', overrides: { eventId: '' } },
    { name: 'an over-long event id', overrides: { eventId: 'e'.repeat(129) } },
  ])('rejects $name', ({ overrides }) => {
    expect(() =>
      affiliateWebhookPayloadSchema.parse(
        createAffiliateWebhookPayloadFixture(overrides as never)
      )
    ).toThrow()
  })

  it('rejects an unknown extra field, so a partner cannot widen the payload', () => {
    expect(() =>
      affiliateWebhookPayloadSchema.parse({
        ...createAffiliateWebhookPayloadFixture(),
        commissionMinorUnits: 100,
      })
    ).toThrow()
  })

  /**
   * The endpoint must not be a partner-enumeration oracle: a missing header, an
   * unknown or inactive partner, an unresolvable secret, a stale timestamp, and
   * a forged HMAC all answer with one identical 401.
   *
   * WHICH CAUSES PRODUCE A 401 IS NOT TESTABLE HERE. Causes need a request, a
   * clock, and a secret, none of which exist at the contract layer;
   * `affiliate-webhook.service.spec.ts` and the webhook integration spec own
   * that. What IS testable here, and what an enumeration oracle would break, is
   * that the published contract offers exactly ONE 401 message to say them all.
   * A future draft that adds a second, more specific webhook 401 constant fails
   * this test, which is the regression worth catching at this level.
   */
  /**
   * Story 8.4 decision 5: bad catalog data answers 404, never 500. The click
   * operation keeps a generic 500 for unexpected server errors (Optic treats
   * removing a documented response as breaking), but no 500 names an invalid
   * offer, and the 404 names rejected catalog URLs.
   */
  it('8.4-CONTRACT-001 documents bad catalog URLs as 404 and keeps only a generic 500 on the click operation', () => {
    expect(Object.keys(commerceContractExports)).not.toContain(
      'COMMERCE_OFFER_INVALID_MESSAGE'
    )
    const committed = JSON.parse(
      readFileSync(resolve(__dirname, '../docs/http.openapi.json'), 'utf8')
    ) as {
      paths: Record<
        string,
        {
          post?: {
            description?: string
            responses: Record<string, { description: string }>
          }
        }
      >
    }
    const operation = committed.paths['/api/v1/commerce/affiliate/clicks']?.post
    const responses = operation?.responses
    expect(responses).toBeDefined()
    expect(responses?.['404']?.description).toMatch(/unavailable/i)
    expect(responses?.['404']?.description).toMatch(/URL/)
    expect(responses?.['500']).toBeDefined()
    expect(responses?.['500']?.description).not.toMatch(/offer|URL|catalog|valid/i)
    // The precedence prose states the rule and no longer lists a 500 step.
    expect(operation?.description).toContain('Bad catalog data never answers 500.')
    expect(operation?.description).not.toMatch(/\b500 \(/)
    expect(JSON.stringify(committed)).not.toContain(
      'Affiliate offer is not configured correctly.'
    )
  })

  it('publishes exactly one webhook rejection message', () => {
    const webhookErrorMessages = Object.entries(commerceContractExports)
      .filter(([name]) => name.startsWith('WEBHOOK_') && name.endsWith('_MESSAGE'))
      .map(([, value]) => value)

    expect(webhookErrorMessages).toEqual([WEBHOOK_SIGNATURE_INVALID_MESSAGE])
  })

  it('names no cause in the 401 body, so the message cannot leak which check failed', () => {
    const envelope = unauthorizedHttpErrorSchema.parse({
      statusCode: 401,
      message: WEBHOOK_SIGNATURE_INVALID_MESSAGE,
      error: 'Unauthorized',
    })

    for (const leak of ['partner', 'secret', 'timestamp', 'expired', 'unknown', 'hmac']) {
      expect(envelope.message.toLowerCase()).not.toContain(leak)
    }
  })

  it('rejects a 401 envelope that describes the specific failure', () => {
    // The shape below is what a well-meaning future change looks like, and it is
    // exactly the oracle this design forbids.
    expect(() =>
      unauthorizedHttpErrorSchema.parse({
        statusCode: 401,
        message: WEBHOOK_SIGNATURE_INVALID_MESSAGE,
        error: 'Unauthorized',
        failedCheck: 'timestamp_out_of_window',
      })
    ).toThrow()
  })

  it('carries the standard validation envelope on a schema rejection', () => {
    expect(
      badRequestHttpErrorSchema.parse({
        statusCode: 400,
        message: 'Invalid affiliate webhook payload',
        error: 'Bad Request',
      })
    ).toMatchObject({ statusCode: 400, error: 'Bad Request' })
  })
})

describe('commerce error envelopes', () => {
  /**
   * Decision 9 exists because of this. Every shared error schema is `.strict()`
   * over exactly `{ statusCode, message, error }`, so there is nowhere to put a
   * `COMMERCE_*` code and a client has to branch on status plus message. The
   * only error-code concept in this repo feeds telemetry and stays out of
   * response bodies.
   */
  it.each([
    {
      name: '400',
      schema: badRequestHttpErrorSchema,
      statusCode: 400,
      error: 'Bad Request',
    },
    {
      name: '401',
      schema: unauthorizedHttpErrorSchema,
      statusCode: 401,
      error: 'Unauthorized',
    },
    {
      name: '403',
      schema: forbiddenHttpErrorSchema,
      statusCode: 403,
      error: 'Forbidden',
    },
    { name: '404', schema: notFoundHttpErrorSchema, statusCode: 404, error: 'Not Found' },
    {
      name: '500',
      schema: internalServerErrorHttpErrorSchema,
      statusCode: 500,
      error: 'Internal Server Error',
    },
    {
      name: '503',
      schema: serviceUnavailableHttpErrorSchema,
      statusCode: 503,
      error: 'Service Unavailable',
    },
  ])(
    'rejects a $name envelope carrying a code field',
    ({ schema, statusCode, error }) => {
      expect(schema.parse({ statusCode, message: 'A message.', error })).toMatchObject({
        statusCode,
      })
      expect(() =>
        schema.parse({
          statusCode,
          message: 'A message.',
          error,
          code: 'COMMERCE_DISABLED',
        })
      ).toThrow()
    }
  )

  it.each([
    {
      name: 'the click kill switch',
      schema: serviceUnavailableHttpErrorSchema,
      statusCode: 503,
      error: 'Service Unavailable',
      message: COMMERCE_DISABLED_MESSAGE,
    },
    {
      name: 'an audience-ineligible actor',
      schema: forbiddenHttpErrorSchema,
      statusCode: 403,
      error: 'Forbidden',
      message: COMMERCE_AUDIENCE_INELIGIBLE_MESSAGE,
    },
    {
      name: 'an opted-out actor',
      schema: forbiddenHttpErrorSchema,
      statusCode: 403,
      error: 'Forbidden',
      message: COMMERCE_OPTED_OUT_MESSAGE,
    },
    {
      // Story 8.4: an unavailable offer, and one whose URL fails the click-time
      // guard, answer this same 404. There is no 500 for bad catalog data.
      name: 'an unknown, inactive, out-of-window, or unavailable offer',
      schema: notFoundHttpErrorSchema,
      statusCode: 404,
      error: 'Not Found',
      message: COMMERCE_OFFER_NOT_FOUND_MESSAGE,
    },
  ])(
    'carries $name as status plus an exported message',
    ({ schema, statusCode, error, message }) => {
      expect(schema.parse({ statusCode, message, error })).toEqual({
        statusCode,
        message,
        error,
      })
    }
  )

  /**
   * The two 403s are distinguished only by their message, so a client that wants
   * to tell "you turned this off" from "this is not available to you" has to
   * compare against these constants. They must therefore never collide.
   */
  it('keeps the two 403 messages distinct', () => {
    expect(COMMERCE_OPTED_OUT_MESSAGE).not.toBe(COMMERCE_AUDIENCE_INELIGIBLE_MESSAGE)
  })
})

describe('analytics property allowlists', () => {
  const propertySchemas = [
    { name: 'affiliate_cta_shown', schema: affiliateCtaShownPropertiesSchema },
    { name: 'affiliate_cta_clicked', schema: affiliateCtaClickedPropertiesSchema },
    {
      name: 'affiliate_conversion_recorded',
      schema: affiliateConversionRecordedPropertiesSchema,
    },
  ]

  const validProperties = {
    affiliate_cta_shown: {
      partner_id: 'sample-partner',
      scenario: 'morning',
      surface: 'mobile_hero',
      locale_region: 'US',
      recommendation_id: 'rec-morning-1',
    },
    affiliate_cta_clicked: {
      partner_id: 'sample-partner',
      offer_id: 'offer-fixture-1',
      scenario: 'morning',
      surface: 'mobile_hero',
      locale_region: 'US',
      recommendation_id: 'rec-morning-1',
    },
    affiliate_conversion_recorded: {
      partner_id: 'sample-partner',
      status: 'confirmed',
      currency: 'USD',
      order_value_minor_units: 12_900,
      matched: true,
    },
  } as const

  it.each(propertySchemas)(
    'accepts the documented properties of $name',
    ({ name, schema }) => {
      expect(
        schema.parse(validProperties[name as keyof typeof validProperties])
      ).toBeDefined()
    }
  )

  /**
   * The story forbids any URL, product title, garment id, raw user id, or free
   * text from reaching an analytics property. The allowlists are `.strict()`, so
   * this is enforcement. Every disallowed fixture is checked against all three
   * schemas so a future event cannot ship with a weaker list.
   */
  for (const { name, schema } of propertySchemas) {
    it.each(DISALLOWED_ANALYTICS_PROPERTY_FIXTURES)(
      `rejects %o on ${name}`,
      (disallowed) => {
        expect(() =>
          schema.parse({
            ...validProperties[name as keyof typeof validProperties],
            ...disallowed,
          })
        ).toThrow()
      }
    )
  }

  it('never accepts a raw user id in place of the pseudonymous subject', () => {
    // The subject travels as PostHog's `distinctId`, computed as an HMAC of the
    // user id. No property carries identity, which is what lets these rows be
    // persisted with `user_id: null`.
    for (const { schema } of propertySchemas) {
      expect(() => schema.parse({ user_id: 'user-1' })).toThrow()
      expect(() => schema.parse({ analytics_subject_id: 'hmac' })).toThrow()
    }
  })

  it.each([
    { name: 'the global sentinel', localeRegion: '*' },
    { name: 'a country subtag', localeRegion: 'US' },
    { name: 'a UN M.49 macro-region', localeRegion: '419' },
  ])('accepts $name as a locale region', ({ localeRegion }) => {
    expect(
      affiliateCtaShownPropertiesSchema.parse({
        ...validProperties.affiliate_cta_shown,
        locale_region: localeRegion,
      })
    ).toBeDefined()
  })

  it.each([
    { name: 'a lowercase region', localeRegion: 'us' },
    { name: 'a full locale tag', localeRegion: 'en-US' },
    { name: 'an over-long region', localeRegion: 'USAA' },
  ])('rejects $name as a locale region', ({ localeRegion }) => {
    expect(() =>
      affiliateCtaShownPropertiesSchema.parse({
        ...validProperties.affiliate_cta_shown,
        locale_region: localeRegion,
      })
    ).toThrow()
  })
  describe('Story 6.7b community member', () => {
    const communityProperties = {
      partner_id: 'sample-partner',
      offer_id: 'offer-fixture-1',
      surface: 'community_feed',
      locale_region: 'US',
    } as const

    it.each(['community_feed', 'community_spotlight', 'home_teaser'] as const)(
      '6.7b-CON-001 accepts the %s member on both CTA events',
      (surface) => {
        for (const schema of [
          affiliateCtaShownPropertiesSchema,
          affiliateCtaClickedPropertiesSchema,
        ]) {
          expect(schema.parse({ ...communityProperties, surface })).toEqual({
            ...communityProperties,
            surface,
          })
        }
      }
    )

    it.each([
      { name: 'a scenario', extra: { scenario: 'morning' } },
      { name: 'a recommendation id', extra: { recommendation_id: 'post-1' } },
      { name: 'a post id', extra: { post_id: 'post-1' } },
      { name: 'an author id', extra: { author_id: 'user-2' } },
      { name: 'an author name', extra: { author_name: 'Style Explorer' } },
      { name: 'a caption', extra: { caption: 'Autumn layers' } },
      { name: 'a user id', extra: { user_id: 'user-1' } },
      { name: 'an offer URL', extra: { offer_url: 'https://partner.example/x' } },
    ])('6.7b-CON-002 the community member rejects $name', ({ extra }) => {
      for (const schema of [
        affiliateCtaShownPropertiesSchema,
        affiliateCtaClickedPropertiesSchema,
      ]) {
        expect(() => schema.parse({ ...communityProperties, ...extra })).toThrow()
      }
    })

    it.each(DISALLOWED_ANALYTICS_PROPERTY_FIXTURES)(
      '6.7b-CON-003 the community member rejects %o',
      (disallowed) => {
        for (const schema of [
          affiliateCtaShownPropertiesSchema,
          affiliateCtaClickedPropertiesSchema,
        ]) {
          expect(() => schema.parse({ ...communityProperties, ...disallowed })).toThrow()
        }
      }
    )

    it('6.7b-CON-004 a hero surface cannot drop its scenario or recommendation id', () => {
      expect(() =>
        affiliateCtaShownPropertiesSchema.parse({
          ...communityProperties,
          surface: 'mobile_hero',
        })
      ).toThrow()
      expect(() =>
        affiliateCtaClickedPropertiesSchema.parse({
          ...communityProperties,
          surface: 'palette_advisor',
        })
      ).toThrow()
    })

    // The union split must leave both recommendation members intact: a garment
    // offer clicked on the advisor surface carries a scenario and a
    // recommendation id exactly like the hero click.
    it.each(['mobile_hero', 'web_hero', 'palette_advisor'] as const)(
      '6.7b-CON-006 the %s recommendation click parses through the schema and the event wrapper',
      (surface) => {
        const properties = { ...validProperties.affiliate_cta_clicked, surface }
        expect(affiliateCtaClickedPropertiesSchema.parse(properties)).toEqual(properties)
        expect(
          trackAffiliateCtaClicked({
            analyticsSubjectId: 'hmac-subject',
            partnerId: properties.partner_id,
            offerId: properties.offer_id,
            scenario: properties.scenario,
            surface,
            localeRegion: properties.locale_region,
            recommendationId: properties.recommendation_id,
          })
        ).toEqual({
          distinctId: 'hmac-subject',
          event: 'affiliate_cta_clicked',
          properties,
        })
      }
    )

    it('6.7b-CON-005 the event wrappers refuse identifiers before a payload exists', () => {
      expect(() =>
        trackAffiliateCtaShown(
          {
            partnerId: 'sample-partner',
            offerId: 'offer-fixture-1',
            surface: 'home_teaser',
            localeRegion: 'US',
            recommendationId: 'post-1',
          } as never,
          'distinct-1'
        )
      ).toThrow()
      expect(() =>
        trackAffiliateCtaClicked({
          analyticsSubjectId: 'hmac',
          partnerId: 'sample-partner',
          offerId: 'offer-fixture-1',
          surface: 'community_spotlight',
          localeRegion: 'US',
          scenario: 'morning',
        } as never)
      ).toThrow()
      expect(
        trackAffiliateCtaShown(
          {
            partnerId: 'sample-partner',
            offerId: 'offer-fixture-1',
            surface: 'home_teaser',
            localeRegion: '*',
          },
          'distinct-1'
        ).properties
      ).toEqual({
        partner_id: 'sample-partner',
        offer_id: 'offer-fixture-1',
        surface: 'home_teaser',
        locale_region: '*',
      })
    })
  })
})
