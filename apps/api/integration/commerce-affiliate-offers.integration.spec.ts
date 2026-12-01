// Learning path Step 33: Affiliate "Shop this look" CTA.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-33-affiliate-shop-this-look-cta
// Learning path Step 107: Affiliate catalog validation and the neutral outfit card.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-107-affiliate-catalog-validation-and-the-neutral-outfit-card
import 'reflect-metadata'
import { randomUUID } from 'node:crypto'
import { PrismaClient } from '@prisma/client'
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from 'vitest'
import {
  AffiliateOfferService,
  type AffiliateOutfitSlot,
} from '../src/modules/commerce/affiliate-offer.service.js'
import { CommerceRepository } from '../src/modules/commerce/commerce.repository.js'
import type { FeatureFlagsService } from '../src/modules/feature-flags/feature-flags.service.js'
import { deleteMembers } from './helpers/privacy-guards.js'

/**
 * Real-PostgreSQL coverage for offer selection.
 *
 * The ordering rule and both window boundaries are SQL semantics. A mocked
 * Prisma can only prove that the statement contains the right text, which is
 * worth having (see `commerce.repository.spec.ts`) and is not the same thing as
 * proving the database returns the row the story says it should. Story failure
 * mode 5, a selection that is not totally ordered, produces a green suite and a
 * flaky product, so it is discharged here.
 */

const databaseUrl =
  process.env.INTEGRATION_TEST_DATABASE_URL ??
  process.env.DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:54322/postgres'

const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } })

/**
 * Probed in `beforeAll` rather than at module scope: these specs compile as
 * CommonJS, where top-level await is not permitted.
 */
let schemaReady = false

async function probeSchema(): Promise<void> {
  try {
    await prisma.$queryRaw`SELECT 1 FROM "AffiliateOffer" LIMIT 1`
    await prisma.$queryRaw`SELECT 1 FROM "CommercePartner" LIMIT 1`
    schemaReady = true
  } catch {
    schemaReady = false
    // eslint-disable-next-line no-console
    console.warn(
      '[commerce-affiliate-offers.integration] Skipped: PostgreSQL is missing the Story 5.1 commerce schema. ' +
        'Run `npm run db:migrate` to execute this suite.'
    )
  }
}

function requireSchema(context: { skip: () => void }): boolean {
  if (!schemaReady) {
    context.skip()
    return false
  }
  return true
}

describe('5.1 affiliate offer selection against real PostgreSQL', () => {
  const namespace = `commerce-offers-${randomUUID().slice(0, 8)}`
  let repository: CommerceRepository
  let service: AffiliateOfferService
  let userId: string
  let partnerId: string

  const featureFlags = { getFeatureFlag: vi.fn().mockResolvedValue(true) }

  /**
   * Cleanup is registered BEFORE the assertions in each test, so a real failure
   * cannot manufacture a second one in a sibling test by leaving catalog rows
   * behind. Deletes are scoped to ids this run created; this database is shared
   * with other sessions and an unscoped delete would destroy their fixtures.
   */
  function cleanupOffers(offerIds: readonly string[]): void {
    onTestFinished(async () => {
      // Story 6.7b: a sponsorship link holds its offer with ON DELETE RESTRICT.
      await prisma.communityPostSponsorship.deleteMany({
        where: { offer_id: { in: [...offerIds] } },
      })
      await prisma.affiliateOffer.deleteMany({ where: { id: { in: [...offerIds] } } })
    })
  }

  async function seedOffer(overrides: {
    id: string
    garmentCategory?: 'accessory' | 'outerwear'
    comfortRange?: 'cold' | 'mild' | null
    localeRegion?: string
    priority?: number
    status?: 'active' | 'inactive'
    effectiveFrom?: Date
    effectiveTo?: Date | null
  }): Promise<string> {
    const offer = await prisma.affiliateOffer.create({
      data: {
        id: `${namespace}-${overrides.id}`,
        partner_id: partnerId,
        garment_category: overrides.garmentCategory ?? 'accessory',
        comfort_range: overrides.comfortRange ?? null,
        locale_region: overrides.localeRegion ?? 'US',
        title: `Offer ${overrides.id}`,
        deep_link_template: 'https://partner.couturecast.test/shop?cc={clickToken}',
        priority: overrides.priority ?? 0,
        status: overrides.status ?? 'active',
        effective_from: overrides.effectiveFrom ?? new Date('2020-01-01T00:00:00.000Z'),
        effective_to: overrides.effectiveTo ?? null,
      },
    })
    return offer.id
  }

  /**
   * The database clock, truncated to the precision of the columns it is compared
   * against.
   *
   * `now()` carries microseconds while `effective_from` and `effective_to` are
   * `TIMESTAMP(3)`, so an untruncated reading is ROUNDED on write, and roughly
   * half the time it rounds UP. A value rounded up by a few hundred microseconds
   * lands in the future relative to the `now()` the select reads a moment later,
   * which silently inverts both window assertions below. That made these two
   * tests a coin flip rather than a boundary check.
   */
  async function databaseNow(): Promise<Date> {
    const rows = await prisma.$queryRaw<{ now: Date }[]>`
      SELECT date_trunc('milliseconds', now()) AS now
    `
    const now = rows[0]?.now
    if (!now) {
      throw new Error('Could not read the database clock')
    }
    return now
  }

  function outfit(garmentIds: readonly string[]): AffiliateOutfitSlot {
    return { id: 'outfit-morning', scenario: 'morning', garmentIds }
  }

  beforeAll(async () => {
    await probeSchema()
    if (!schemaReady) {
      return
    }

    repository = new CommerceRepository(prisma)
    service = new AffiliateOfferService(
      featureFlags as unknown as FeatureFlagsService,
      repository
    )

    const user = await prisma.user.create({
      data: { email: `${namespace}@synthetic.test` },
    })
    userId = user.id

    const partner = await prisma.commercePartner.create({
      data: {
        slug: `${namespace}-partner`,
        display_name: 'Integration Partner',
        allowed_host: 'partner.couturecast.test',
        status: 'active',
        webhook_secret_ref: 'COMMERCE_PARTNER_INTEGRATION_WEBHOOK_SECRET',
      },
    })
    partnerId = partner.id

    /*
     * NO SHARED STATE IS TOUCHED HERE, and that is the point.
     *
     * An earlier version parked the seeded catalog, switching every active
     * `locale_region: '*'` offer inactive for the duration of this file and
     * restoring it afterwards. It had to: decision 4 makes '*' on a catalog row
     * match EVERY request region, so the seed satisfied every query and
     * "no offer was selected" was not a statement this suite could make.
     *
     * That approach could not be made correct. `vitest` runs integration files
     * in parallel against one database, so the snapshot had to reach forward to
     * catch rows created after it ran, and reaching forward switched off catalog
     * rows a sibling file needed live. Bounding it by `created_at` fixed the
     * sibling and reopened the original hole, because
     * `commerce-affiliate-webhook.integration.spec.ts` creates fresh '*' offers
     * throughout its run through `persistCommerceCatalog`, whose factory default
     * `localeRegion` is '*'. Both settings flaked, in opposite directions.
     *
     * Isolation is by GARMENT CATEGORY instead, which no amount of concurrency
     * can perturb. Decision 14 seeds `top`, `bottom`, `dress`, and `shoes`; this
     * file publishes and queries only `accessory` and `outerwear`, and the
     * selection SQL filters on `garment_category`, so no row this file did not
     * create can satisfy its queries whatever else is running. If a future seed
     * publishes an `accessory` offer, move this file to another free category
     * rather than reintroducing parking.
     */
  })

  beforeEach(() => {
    featureFlags.getFeatureFlag.mockResolvedValue(true)
  })

  afterAll(async () => {
    if (schemaReady) {
      // Reverse dependency order: clicks and offers before partners and users.
      await prisma.affiliateClick.deleteMany({ where: { user_id: userId } })
      await prisma.communityPostSponsorship.deleteMany({
        where: { offer: { partner_id: partnerId } },
      })
      await prisma.affiliateOffer.deleteMany({ where: { partner_id: partnerId } })
      await prisma.commercePreference.deleteMany({ where: { user_id: userId } })
      await prisma.garmentItem.deleteMany({ where: { user_id: userId } })
      await prisma.commercePartner.deleteMany({ where: { id: partnerId } })
      await deleteMembers(prisma, { id: userId })
    }
    await prisma.$disconnect()
  })

  describe('total ordering', () => {
    it('prefers an exact comfort range over a wildcard carrying higher priority', async (context) => {
      if (!requireSchema(context)) return

      const wildcard = await seedOffer({ id: 'wildcard', priority: 99 })
      const exact = await seedOffer({ id: 'exact', comfortRange: 'cold', priority: 0 })
      cleanupOffers([wildcard, exact])

      const match = await repository.findBestOffer(
        [{ category: 'accessory', comfortRange: 'cold' }],
        'US'
      )

      expect(match?.offer_id).toBe(exact)
    })

    it('ranks by priority within the same exactness group', async (context) => {
      if (!requireSchema(context)) return

      const low = await seedOffer({ id: 'low', priority: 1 })
      const high = await seedOffer({ id: 'high', priority: 5 })
      cleanupOffers([low, high])

      const match = await repository.findBestOffer(
        [{ category: 'accessory', comfortRange: null }],
        'US'
      )

      expect(match?.offer_id).toBe(high)
    })

    it('breaks a remaining tie on id ASC, which is what makes the result total', async (context) => {
      if (!requireSchema(context)) return

      // Seeded in reverse id order so a plan that returns insertion order would
      // pick the wrong row.
      const later = await seedOffer({ id: 'zzz-tie', priority: 7 })
      const earlier = await seedOffer({ id: 'aaa-tie', priority: 7 })
      cleanupOffers([later, earlier])

      const first = await repository.findBestOffer(
        [{ category: 'accessory', comfortRange: null }],
        'US'
      )
      const second = await repository.findBestOffer(
        [{ category: 'accessory', comfortRange: null }],
        'US'
      )

      expect(first?.offer_id).toBe(earlier)
      expect(second?.offer_id).toBe(earlier)
    })
  })

  describe('publication window, on the database clock', () => {
    it('excludes an offer whose effective_from has not arrived', async (context) => {
      if (!requireSchema(context)) return

      const now = await databaseNow()
      const future = await seedOffer({
        id: 'future',
        effectiveFrom: new Date(now.getTime() + 60_000),
      })
      cleanupOffers([future])

      const match = await repository.findBestOffer(
        [{ category: 'accessory', comfortRange: null }],
        'US'
      )

      expect(match).toBeNull()
    })

    it('includes an offer whose effective_from is the database clock reading', async (context) => {
      if (!requireSchema(context)) return

      // `effective_from <= now()` is inclusive; by the time the select runs the
      // clock has advanced past this instant, so this exercises the open side of
      // the boundary rather than an unreachable exact equality.
      const started = await seedOffer({
        id: 'started',
        effectiveFrom: await databaseNow(),
      })
      cleanupOffers([started])

      const match = await repository.findBestOffer(
        [{ category: 'accessory', comfortRange: null }],
        'US'
      )

      expect(match?.offer_id).toBe(started)
    })

    it('excludes an offer whose effective_to has already passed, exclusively', async (context) => {
      if (!requireSchema(context)) return

      const ended = await seedOffer({ id: 'ended', effectiveTo: await databaseNow() })
      cleanupOffers([ended])

      const match = await repository.findBestOffer(
        [{ category: 'accessory', comfortRange: null }],
        'US'
      )

      expect(match).toBeNull()
    })

    it('treats a null effective_to as open-ended', async (context) => {
      if (!requireSchema(context)) return

      const open = await seedOffer({ id: 'open', effectiveTo: null })
      cleanupOffers([open])

      const match = await repository.findBestOffer(
        [{ category: 'accessory', comfortRange: null }],
        'US'
      )

      expect(match?.offer_id).toBe(open)
    })
  })

  describe('predicate', () => {
    it('excludes an inactive offer', async (context) => {
      if (!requireSchema(context)) return

      const inactive = await seedOffer({ id: 'inactive', status: 'inactive' })
      cleanupOffers([inactive])

      const match = await repository.findBestOffer(
        [{ category: 'accessory', comfortRange: null }],
        'US'
      )

      expect(match).toBeNull()
    })

    it('excludes an offer published to a different locale region', async (context) => {
      if (!requireSchema(context)) return

      const canadian = await seedOffer({ id: 'ca', localeRegion: 'CA' })
      cleanupOffers([canadian])

      expect(
        await repository.findBestOffer(
          [{ category: 'accessory', comfortRange: null }],
          'US'
        )
      ).toBeNull()
      expect(
        (
          await repository.findBestOffer(
            [{ category: 'accessory', comfortRange: null }],
            'CA'
          )
        )?.offer_id
      ).toBe(canadian)
    })

    it('excludes an active offer whose partner has been deactivated', async (context) => {
      if (!requireSchema(context)) return

      // The operator runbook pauses a partner by setting exactly this column.
      // Without a partner-status predicate that pause is silent: the offers stay
      // active and keep serving CTAs for a partner the operator believes is off.
      const offer = await seedOffer({ id: 'orphaned' })
      cleanupOffers([offer])

      await prisma.commercePartner.update({
        where: { id: partnerId },
        data: { status: 'inactive' },
      })
      onTestFinished(async () => {
        await prisma.commercePartner.update({
          where: { id: partnerId },
          data: { status: 'active' },
        })
      })

      const match = await repository.findBestOffer(
        [{ category: 'accessory', comfortRange: null }],
        'US'
      )
      expect(match).toBeNull()

      // And the same offer cannot be clicked through either, even by an id a
      // client is still holding from a payload rendered before the pause.
      await expect(repository.findActiveClickOffer(offer)).resolves.toBeNull()
    })

    it('publishes a globally published offer to every request region', async (context) => {
      if (!requireSchema(context)) return

      // Decision 4: '*' on a catalog row means "published globally". This is the
      // property decision 14's seeded catalog depends on, and it was absent from
      // the first implementation: `locale_region` was compared for exact
      // equality only, so every seeded offer was unreachable to any real user
      // and AC 1's positive path could not be demonstrated anywhere.
      const global = await seedOffer({ id: 'global', localeRegion: '*' })
      cleanupOffers([global])

      for (const region of ['US', 'CA', '419']) {
        const match = await repository.findBestOffer(
          [{ category: 'accessory', comfortRange: null }],
          region
        )
        expect(match?.offer_id).toBe(global)
      }
    })

    it('matches a request with no resolvable locale against globally published rows', async (context) => {
      if (!requireSchema(context)) return

      // The other direction of the same sentinel: a request that resolves to no
      // region at all also arrives as '*'.
      const global = await seedOffer({ id: 'global-request', localeRegion: '*' })
      const regional = await seedOffer({ id: 'regional', localeRegion: 'US' })
      cleanupOffers([global, regional])

      const match = await repository.findBestOffer(
        [{ category: 'accessory', comfortRange: null }],
        '*'
      )

      expect(match?.offer_id).toBe(global)
    })

    it('matches a placeholder slot against wildcard rows only', async (context) => {
      if (!requireSchema(context)) return

      const exact = await seedOffer({
        id: 'exact-only',
        comfortRange: 'mild',
        priority: 99,
      })
      cleanupOffers([exact])

      // A `default-{category}` slot carries a null comfort range, and
      // `comfort_range = NULL` is never true, so an exact row cannot match it
      // however high its priority.
      expect(
        await repository.findBestOffer(
          [{ category: 'accessory', comfortRange: null }],
          'US'
        )
      ).toBeNull()
    })

    it('excludes an offer for a garment category the outfit has no slot for', async (context) => {
      if (!requireSchema(context)) return

      const wrongCategory = await seedOffer({
        id: 'wrong-category',
        garmentCategory: 'outerwear',
      })
      cleanupOffers([wrongCategory])

      expect(
        await repository.findBestOffer(
          [{ category: 'accessory', comfortRange: null }],
          'US'
        )
      ).toBeNull()
    })
  })

  /*
   * Story 8.4 decision 4: the weekly validation run's latest result gates every
   * catalog read. A recorded `available = false` on the entry or on its partner
   * hides the row; a missing health row counts as available so a fresh deploy
   * keeps serving until the first run.
   */
  describe('8.4 catalog health gate', () => {
    function markOfferHealth(
      offerId: string,
      available: boolean,
      reason: 'host_not_allowed' | null = available ? null : 'host_not_allowed'
    ): Promise<unknown> {
      return prisma.affiliateOfferHealth.upsert({
        where: { offer_id: offerId },
        create: {
          offer_id: offerId,
          available,
          failure_reason: reason,
          checked_at: new Date(),
        },
        update: { available, failure_reason: reason, checked_at: new Date() },
      })
    }

    function markPartnerHealth(available: boolean): Promise<unknown> {
      const data = {
        available,
        failure_reason: available ? null : 'all_entries_failed',
        entries_checked: 1,
        entries_failed: available ? 0 : 1,
        checked_at: new Date(),
      }
      return prisma.commercePartnerHealth.upsert({
        where: { partner_id: partnerId },
        create: { partner_id: partnerId, ...data },
        update: data,
      })
    }

    function clearPartnerHealthAfterTest(): void {
      onTestFinished(async () => {
        await prisma.commercePartnerHealth.deleteMany({
          where: { partner_id: partnerId },
        })
      })
    }

    async function seedAdvisorOffer(id: string): Promise<string> {
      // Priority far above the seeded advisor catalog (priority 10 at '*'), so
      // this row wins whenever it is visible and the assertion can be "not
      // mine" rather than "null", which the shared seed would make false.
      const offer = await prisma.affiliateOffer.create({
        data: {
          id: `${namespace}-${id}`,
          partner_id: partnerId,
          advisor_slot: 'jewelry',
          advisor_undertone: null,
          locale_region: 'US',
          title: `Advisor offer ${id}`,
          deep_link_template: 'https://partner.couturecast.test/shop?cc={clickToken}',
          priority: 10_000,
          status: 'active',
          effective_from: new Date('2020-01-01T00:00:00.000Z'),
          effective_to: null,
        },
      })
      return offer.id
    }

    const accessorySlot = [{ category: 'accessory' as const, comfortRange: null }]

    it('8.4-INT-013 still serves a never-validated active offer', async (context) => {
      if (!requireSchema(context)) return
      const offer = await seedOffer({ id: 'never-validated' })
      cleanupOffers([offer])

      await expect(
        prisma.affiliateOfferHealth.count({ where: { offer_id: offer } })
      ).resolves.toBe(0)
      await expect(repository.findBestOffer(accessorySlot, 'US')).resolves.toMatchObject({
        offer_id: offer,
      })
      await expect(repository.findActiveClickOffer(offer)).resolves.toMatchObject({
        offer_id: offer,
      })
    })

    it('8.4-INT-010 skips an unavailable entry and falls to the next available one by priority', async (context) => {
      if (!requireSchema(context)) return
      const broken = await seedOffer({ id: 'gate-broken', priority: 50 })
      const healthy = await seedOffer({ id: 'gate-healthy', priority: 10 })
      cleanupOffers([broken, healthy])
      await markOfferHealth(broken, false)
      await markOfferHealth(healthy, true)

      await expect(repository.findBestOffer(accessorySlot, 'US')).resolves.toMatchObject({
        offer_id: healthy,
      })
      await expect(repository.findActiveClickOffer(broken)).resolves.toBeNull()
      await expect(repository.findActiveClickOffer(healthy)).resolves.toMatchObject({
        offer_id: healthy,
      })
    })

    it('8.4-INT-010b emits a null block, never an error, when the only matching entry is unavailable', async (context) => {
      if (!requireSchema(context)) return
      const garment = await prisma.garmentItem.create({
        data: {
          user_id: userId,
          object_path: `${namespace}/${randomUUID()}.png`,
          category: 'accessory',
          material: 'leather',
          comfort_range: 'mild',
          upload_status: 'ready',
          retention_status: 'active',
        },
      })
      onTestFinished(async () => {
        await prisma.garmentItem.deleteMany({ where: { id: garment.id } })
      })
      const onlyOffer = await seedOffer({ id: 'gate-only' })
      cleanupOffers([onlyOffer])
      const resolve = () =>
        service.resolveShopThisLook({
          userId,
          outfits: [outfit([garment.id])],
          requestedLocale: 'en-US',
        })

      // Proves the fixture reaches the offer at all, so the null below is the
      // gate and not a slot or region mismatch.
      expect((await resolve()).get('outfit-morning')).toMatchObject({
        offerId: onlyOffer,
      })

      await markOfferHealth(onlyOffer, false)

      expect((await resolve()).get('outfit-morning')).toBeNull()
    })

    it('8.4-INT-011 hides every entry of an unavailable partner on the outfit, advisor and click reads', async (context) => {
      if (!requireSchema(context)) return
      const outfitOffer = await seedOffer({ id: 'gate-partner-outfit' })
      const advisorOffer = await seedAdvisorOffer('gate-partner-advisor')
      cleanupOffers([outfitOffer, advisorOffer])
      clearPartnerHealthAfterTest()

      await expect(repository.findBestOffer(accessorySlot, 'US')).resolves.toMatchObject({
        offer_id: outfitOffer,
      })
      await expect(
        repository.findBestAdvisorOffer('jewelry', 'warm', 'US')
      ).resolves.toMatchObject({ offer_id: advisorOffer })

      await markPartnerHealth(false)
      // Entry health is deliberately untouched (no row): the partner verdict
      // alone must hide its entries.

      await expect(repository.findBestOffer(accessorySlot, 'US')).resolves.toBeNull()
      const advisorMatch = await repository.findBestAdvisorOffer('jewelry', 'warm', 'US')
      expect(advisorMatch?.offer_id).not.toBe(advisorOffer)
      await expect(repository.findActiveClickOffer(outfitOffer)).resolves.toBeNull()
      await expect(repository.findActiveClickOffer(advisorOffer)).resolves.toBeNull()
    })

    it('8.4-INT-011b hides an unavailable advisor entry while its partner stays available', async (context) => {
      if (!requireSchema(context)) return
      const advisorOffer = await seedAdvisorOffer('gate-advisor-entry')
      cleanupOffers([advisorOffer])
      await markOfferHealth(advisorOffer, false)

      const advisorMatch = await repository.findBestAdvisorOffer('jewelry', 'warm', 'US')
      expect(advisorMatch?.offer_id).not.toBe(advisorOffer)
    })

    it('8.4-INT-012 serves the entry again once the next run records it available', async (context) => {
      if (!requireSchema(context)) return
      const offer = await seedOffer({ id: 'gate-recovered' })
      cleanupOffers([offer])
      clearPartnerHealthAfterTest()
      await markOfferHealth(offer, false)
      await markPartnerHealth(false)
      await expect(repository.findBestOffer(accessorySlot, 'US')).resolves.toBeNull()

      await markOfferHealth(offer, true)
      await markPartnerHealth(true)

      await expect(repository.findBestOffer(accessorySlot, 'US')).resolves.toMatchObject({
        offer_id: offer,
      })
      await expect(repository.findActiveClickOffer(offer)).resolves.toMatchObject({
        offer_id: offer,
      })
    })
  })

  describe('end to end through the eligibility chain', () => {
    it('derives a slot from a real garment row and resolves its offer', async (context) => {
      if (!requireSchema(context)) return

      const garment = await prisma.garmentItem.create({
        data: {
          user_id: userId,
          object_path: `${namespace}/${randomUUID()}.png`,
          category: 'outerwear',
          material: 'denim',
          comfort_range: 'cold',
          upload_status: 'ready',
          retention_status: 'active',
        },
      })
      onTestFinished(async () => {
        await prisma.garmentItem.deleteMany({ where: { id: garment.id } })
      })
      const offerId = await seedOffer({
        id: 'outerwear-cold',
        garmentCategory: 'outerwear',
        comfortRange: 'cold',
      })
      cleanupOffers([offerId])

      const resolved = await service.resolveShopThisLook({
        userId,
        outfits: [outfit([garment.id])],
        requestedLocale: 'en-US',
      })

      expect(resolved.get('outfit-morning')).toMatchObject({
        offerId,
        garmentCategory: 'outerwear',
        partnerId: `${namespace}-partner`,
      })
    })

    it('emits null for every outfit once the user has opted out', async (context) => {
      if (!requireSchema(context)) return

      const offerId = await seedOffer({ id: 'opted-out' })
      cleanupOffers([offerId])
      await prisma.commercePreference.create({
        data: { user_id: userId, affiliate_ctas_enabled: false },
      })
      onTestFinished(async () => {
        await prisma.commercePreference.deleteMany({ where: { user_id: userId } })
      })

      const resolved = await service.resolveShopThisLook({
        userId,
        outfits: [outfit(['default-top'])],
        requestedLocale: 'en-US',
      })

      expect(resolved.get('outfit-morning')).toBeNull()
    })

    it('emits null for every outfit while the kill switch is off', async (context) => {
      if (!requireSchema(context)) return

      const offerId = await seedOffer({ id: 'flag-off' })
      cleanupOffers([offerId])
      featureFlags.getFeatureFlag.mockResolvedValue(false)

      const resolved = await service.resolveShopThisLook({
        userId,
        outfits: [outfit(['default-top'])],
        requestedLocale: 'en-US',
      })

      expect(resolved.get('outfit-morning')).toBeNull()
    })
  })
})
