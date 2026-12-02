// Learning path Step 107: Affiliate catalog validation and the neutral outfit card.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-107-affiliate-catalog-validation-and-the-neutral-outfit-card
import 'reflect-metadata'
import { randomUUID } from 'node:crypto'
import { Prisma, PrismaClient } from '@prisma/client'
import { afterAll, beforeAll, describe, expect, it, onTestFinished, vi } from 'vitest'
import {
  AffiliateCatalogValidationService,
  evaluateCatalog,
} from '../src/modules/commerce/affiliate-catalog-validation.service.js'
import { AffiliateOfferService } from '../src/modules/commerce/affiliate-offer.service.js'
import type { FeatureFlagsService } from '../src/modules/feature-flags/feature-flags.service.js'
import { holdAffiliateCatalogVolumeLock } from './helpers/affiliate-catalog-volume-lock.js'
import { deleteMembers } from './helpers/privacy-guards.js'
import {
  CommerceRepository,
  type CatalogHealthResult,
  type CatalogValidationSnapshot,
} from '../src/modules/commerce/commerce.repository.js'

/**
 * Story 8.4 AC 1 and AC 3 against real PostgreSQL: the weekly run writes one
 * health row per entry and per partner, a failing write leaves the previous
 * run's results in place, and the next passing run flips rows back.
 *
 * SCOPING. `validateCatalog()` reads the WHOLE catalog, and vitest runs
 * integration files in parallel against one database. A real whole-catalog run
 * here would write health rows for rows other files are asserting on (the
 * clicks suite asserts a never-validated row has none), which is exactly the
 * cross-file interference `commerce-affiliate-offers.integration.spec.ts`
 * documents. So the run goes through the real service and the real
 * `saveCatalogHealth`, with `listCatalogForValidation` narrowed to the partners
 * this file created. The unnarrowed read is asserted separately and read-only.
 */

const databaseUrl =
  process.env.INTEGRATION_TEST_DATABASE_URL ??
  process.env.DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:54322/postgres'

const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } })

const HOST = 'validation.couturecast.test'
const VALID = `https://${HOST}/shop?cc={clickToken}`

let schemaReady = false

/**
 * Not ready means no database answered (the year-ahead unit job points at a port
 * nothing listens on) or the database predates the 8.4 migration. Any other
 * error is a real failure and must turn the suite red, not skip it.
 */
function isSchemaUnavailable(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientInitializationError) return true
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2010' &&
    (error.meta as { code?: unknown } | undefined)?.code === '42P01'
  )
}

async function probeSchema(): Promise<void> {
  try {
    await prisma.$queryRaw`SELECT 1 FROM "AffiliateOfferHealth" LIMIT 1`
    await prisma.$queryRaw`SELECT 1 FROM "CommercePartnerHealth" LIMIT 1`
    schemaReady = true
  } catch (error) {
    schemaReady = false
    if (!isSchemaUnavailable(error)) {
      throw new Error(
        '[commerce-affiliate-validation.integration] The catalog health schema probe failed.',
        { cause: error }
      )
    }
    // eslint-disable-next-line no-console
    console.warn(
      '[commerce-affiliate-validation.integration] Skipped: no database answered, or it is missing the Story 8.4 catalog health schema. ' +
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

/** The real repository with the catalog read narrowed to this file's partners. */
class ScopedCommerceRepository extends CommerceRepository {
  constructor(
    client: PrismaClient,
    private readonly partnerIds: () => readonly string[]
  ) {
    super(client)
  }

  override async listCatalogForValidation(): Promise<CatalogValidationSnapshot> {
    const all = await super.listCatalogForValidation()
    const mine = new Set(this.partnerIds())
    return {
      partners: all.partners.filter((partner) => mine.has(partner.id)),
      offers: all.offers.filter((offer) => mine.has(offer.partner_id)),
    }
  }
}

describe('8.4 affiliate catalog validation against real PostgreSQL', () => {
  const namespace = `commerce-validation-${randomUUID().slice(0, 8)}`
  const partnerIds: string[] = []
  const repository = new ScopedCommerceRepository(prisma, () => partnerIds)
  const service = new AffiliateCatalogValidationService(repository)

  async function seedPartner(
    id: string,
    allowedHost = HOST,
    status: 'active' | 'inactive' = 'active'
  ): Promise<string> {
    const partner = await prisma.commercePartner.create({
      data: {
        slug: `${namespace}-${id}`,
        display_name: `Validation partner ${id}`,
        allowed_host: allowedHost,
        status,
        webhook_secret_ref: 'COMMERCE_PARTNER_INTEGRATION_WEBHOOK_SECRET',
      },
    })
    partnerIds.push(partner.id)
    return partner.id
  }

  async function seedOffer(
    partnerId: string,
    id: string,
    template = VALID,
    status: 'active' | 'inactive' = 'active'
  ): Promise<string> {
    const offer = await prisma.affiliateOffer.create({
      data: {
        id: `${namespace}-${id}`,
        partner_id: partnerId,
        // A file-private region: no other suite's selection can see these rows.
        garment_category: 'accessory',
        comfort_range: null,
        locale_region: 'ZY',
        title: `Validation offer ${id}`,
        deep_link_template: template,
        priority: 0,
        status,
        effective_from: new Date('2020-01-01T00:00:00.000Z'),
        effective_to: null,
      },
    })
    return offer.id
  }

  /** Each test owns its partners; the shared list is reset after it. */
  function isolatePartners(): void {
    onTestFinished(async () => {
      const ids = partnerIds.splice(0)
      await prisma.affiliateOffer.deleteMany({ where: { partner_id: { in: ids } } })
      await prisma.commercePartner.deleteMany({ where: { id: { in: ids } } })
    })
  }

  function offerHealth(offerId: string) {
    return prisma.affiliateOfferHealth.findUnique({ where: { offer_id: offerId } })
  }

  function partnerHealth(partnerId: string) {
    return prisma.commercePartnerHealth.findUnique({ where: { partner_id: partnerId } })
  }

  beforeAll(async () => {
    await probeSchema()
  })

  afterAll(async () => {
    if (schemaReady && partnerIds.length > 0) {
      await prisma.affiliateOffer.deleteMany({
        where: { partner_id: { in: partnerIds } },
      })
      await prisma.commercePartner.deleteMany({ where: { id: { in: partnerIds } } })
    }
    await prisma.$disconnect()
  })

  it('8.4-INT-000 reads every partner and every offer of any status (whole catalog)', async (context) => {
    if (!requireSchema(context)) return
    isolatePartners()
    const partnerId = await seedPartner('read', '')
    const active = await seedOffer(partnerId, 'read-active')
    const inactive = await seedOffer(partnerId, 'read-inactive', 'not a url', 'inactive')

    // The unnarrowed production read; read-only, so no other file is touched.
    const snapshot = await new CommerceRepository(prisma).listCatalogForValidation()

    expect(snapshot.partners).toContainEqual({ id: partnerId, allowed_host: '' })
    expect(snapshot.offers).toEqual(
      expect.arrayContaining([
        { id: active, partner_id: partnerId, deep_link_template: VALID },
        { id: inactive, partner_id: partnerId, deep_link_template: 'not a url' },
      ])
    )
  })

  it('8.4-INT-001 records every entry and the partner available on a clean run', async (context) => {
    if (!requireSchema(context)) return
    isolatePartners()
    const partnerId = await seedPartner('clean')
    const exact = await seedOffer(partnerId, 'clean-exact')
    const subdomain = await seedOffer(
      partnerId,
      'clean-sub',
      `https://shop.${HOST}/item?t={clickToken}`
    )
    const before = await prisma.$queryRaw<{ now: Date }[]>`SELECT now() AS now`

    const summary = await service.validateCatalog()

    expect(summary).toEqual({
      partnersChecked: 1,
      partnersUnavailable: 0,
      offersChecked: 2,
      offersUnavailable: 0,
    })
    for (const offerId of [exact, subdomain]) {
      await expect(offerHealth(offerId)).resolves.toMatchObject({
        available: true,
        failure_reason: null,
      })
    }
    const partner = await partnerHealth(partnerId)
    expect(partner).toMatchObject({
      available: true,
      failure_reason: null,
      entries_checked: 2,
      entries_failed: 0,
    })
    // checked_at is the run's own clock reading, not a stale default.
    expect(partner?.checked_at.getTime()).toBeGreaterThanOrEqual(
      (before[0]?.now.getTime() ?? 0) - 1_000
    )
  })

  it('8.4-INT-002 records each rejection reason per entry and keeps the partner and a healthy sibling available', async (context) => {
    if (!requireSchema(context)) return
    isolatePartners()
    const partnerId = await seedPartner('mixed')
    const cases = {
      missing_placeholder: `https://${HOST}/shop`,
      unparseable: 'shop?cc={clickToken}',
      not_https: `http://${HOST}/?cc={clickToken}`,
      has_userinfo: `https://a:b@${HOST}/?cc={clickToken}`,
      host_not_allowed: 'https://evil.test/?cc={clickToken}',
    } as const
    const badIds = new Map<string, string>()
    for (const [reason, template] of Object.entries(cases)) {
      badIds.set(reason, await seedOffer(partnerId, `mixed-${reason}`, template))
    }
    const healthy = await seedOffer(partnerId, 'mixed-healthy')

    await service.validateCatalog()

    for (const [reason, offerId] of badIds) {
      await expect(offerHealth(offerId)).resolves.toMatchObject({
        available: false,
        failure_reason: reason,
      })
    }
    await expect(offerHealth(healthy)).resolves.toMatchObject({ available: true })
    await expect(partnerHealth(partnerId)).resolves.toMatchObject({
      available: true,
      failure_reason: null,
      entries_checked: 6,
      entries_failed: 5,
    })

    // The rows carry the reason enum only: nothing from the template.
    const rows = await prisma.affiliateOfferHealth.findMany({
      where: { offer_id: { in: [...badIds.values(), healthy] } },
    })
    const serialized = JSON.stringify(rows)
    expect(serialized).not.toContain(HOST)
    expect(serialized).not.toContain('{clickToken}')
  })

  it('8.4-INT-003 hides every entry of a partner with an unusable allowed_host; a partner whose entries all fail stays available while each entry hides itself', async (context) => {
    if (!requireSchema(context)) return
    isolatePartners()
    const badHost = await seedPartner('bad-host', `${HOST}:443`)
    const badHostOffer = await seedOffer(badHost, 'bad-host-offer')
    const allFailed = await seedPartner('all-failed')
    const failedA = await seedOffer(
      allFailed,
      'all-failed-a',
      `http://${HOST}/?cc={clickToken}`
    )
    const failedB = await seedOffer(allFailed, 'all-failed-b', `https://${HOST}/`)

    await service.validateCatalog()

    await expect(partnerHealth(badHost)).resolves.toMatchObject({
      available: false,
      failure_reason: 'invalid_allowed_host',
    })
    await expect(offerHealth(badHostOffer)).resolves.toMatchObject({ available: false })
    await expect(repository.findActiveClickOffer(badHostOffer)).resolves.toBeNull()

    await expect(partnerHealth(allFailed)).resolves.toMatchObject({
      available: true,
      failure_reason: null,
      entries_checked: 2,
      entries_failed: 2,
    })
    for (const offerId of [failedA, failedB]) {
      await expect(offerHealth(offerId)).resolves.toMatchObject({ available: false })
      await expect(repository.findActiveClickOffer(offerId)).resolves.toBeNull()
    }
  })

  it('8.4-INT-004 flips the entry and partner back to available on the next passing run (AC 3)', async (context) => {
    if (!requireSchema(context)) return
    isolatePartners()
    const partnerId = await seedPartner('recover')
    const offerId = await seedOffer(
      partnerId,
      'recover-offer',
      `http://${HOST}/?cc={clickToken}`
    )

    await service.validateCatalog()
    await expect(offerHealth(offerId)).resolves.toMatchObject({ available: false })
    await expect(partnerHealth(partnerId)).resolves.toMatchObject({
      available: true,
      entries_failed: 1,
    })
    await expect(repository.findActiveClickOffer(offerId)).resolves.toBeNull()

    await prisma.affiliateOffer.update({
      where: { id: offerId },
      data: { deep_link_template: VALID },
    })
    await service.validateCatalog()

    await expect(offerHealth(offerId)).resolves.toMatchObject({
      available: true,
      failure_reason: null,
    })
    await expect(partnerHealth(partnerId)).resolves.toMatchObject({
      available: true,
      failure_reason: null,
      entries_failed: 0,
    })
    await expect(repository.findActiveClickOffer(offerId)).resolves.toMatchObject({
      offer_id: offerId,
    })
  })

  it('8.4-INT-005 leaves the previous results untouched when a write fails part-way (one transaction)', async (context) => {
    if (!requireSchema(context)) return
    isolatePartners()
    const partnerId = await seedPartner('atomic')
    const offerId = await seedOffer(
      partnerId,
      'atomic-offer',
      `http://${HOST}/?cc={clickToken}`
    )
    await service.validateCatalog()
    const previous = await offerHealth(offerId)
    expect(previous).toMatchObject({ available: false, failure_reason: 'not_https' })

    // Fix the row, then make the next save fail in its SECOND statement: the
    // partner rows are written first, and an offer verdict the reason check
    // refuses (unchanged inputs, so the conditional write does reach the
    // table) must roll the partner rows back with it.
    const save = vi.spyOn(repository, 'saveCatalogHealth')
    onTestFinished(() => save.mockRestore())
    const realRepository = new CommerceRepository(prisma)
    save.mockImplementationOnce((result: CatalogHealthResult) =>
      realRepository.saveCatalogHealth({
        partners: result.partners.map((row) => ({
          ...row,
          entriesChecked: 99,
          entriesFailed: 0,
        })),
        offers: result.offers.map((row) => ({
          ...row,
          available: false,
          failureReason: 'not_a_validator_reason',
        })),
      })
    )
    const previousPartner = await partnerHealth(partnerId)
    await prisma.affiliateOffer.update({
      where: { id: offerId },
      data: { deep_link_template: VALID },
    })

    await expect(service.validateCatalog()).rejects.toThrow()

    await expect(offerHealth(offerId)).resolves.toEqual(previous)
    await expect(partnerHealth(partnerId)).resolves.toEqual(previousPartner)
  })

  it('8.4-INT-006 settles two overlapping runs on one consistent row per subject', async (context) => {
    if (!requireSchema(context)) return
    isolatePartners()
    const partnerId = await seedPartner('race')
    const offers = await Promise.all(
      ['a', 'b', 'c'].map((suffix) => seedOffer(partnerId, `race-${suffix}`))
    )
    const otherConnection = new PrismaClient({
      datasources: { db: { url: databaseUrl } },
    })
    onTestFinished(() => otherConnection.$disconnect())
    const secondService = new AffiliateCatalogValidationService(
      new ScopedCommerceRepository(otherConnection, () => partnerIds)
    )

    const results = await Promise.allSettled([
      service.validateCatalog(),
      secondService.validateCatalog(),
    ])

    expect(results.map((result) => result.status)).toEqual(['fulfilled', 'fulfilled'])
    await expect(
      prisma.affiliateOfferHealth.count({ where: { offer_id: { in: offers } } })
    ).resolves.toBe(3)
    await expect(
      prisma.commercePartnerHealth.count({ where: { partner_id: partnerId } })
    ).resolves.toBe(1)
    await expect(partnerHealth(partnerId)).resolves.toMatchObject({
      available: true,
      entries_checked: 3,
      entries_failed: 0,
    })
  })

  it('8.4-INT-007 removes health rows with their subject (cascade)', async (context) => {
    if (!requireSchema(context)) return
    isolatePartners()
    const partnerId = await seedPartner('cascade')
    const offerId = await seedOffer(partnerId, 'cascade-offer')
    await service.validateCatalog()
    await expect(offerHealth(offerId)).resolves.not.toBeNull()

    await prisma.affiliateOffer.delete({ where: { id: offerId } })
    await expect(offerHealth(offerId)).resolves.toBeNull()

    await prisma.commercePartner.delete({ where: { id: partnerId } })
    partnerIds.splice(partnerIds.indexOf(partnerId), 1)
    await expect(partnerHealth(partnerId)).resolves.toBeNull()
  })

  it('8.4-INT-008 rejects a reason outside the validator enum at the database (check constraint)', async (context) => {
    if (!requireSchema(context)) return
    isolatePartners()
    const partnerId = await seedPartner('check')
    const offerId = await seedOffer(partnerId, 'check-offer')

    await expect(
      prisma.affiliateOfferHealth.create({
        data: {
          offer_id: offerId,
          available: false,
          failure_reason: `https://${HOST}/leaked?cc=token`,
          checked_at: new Date(),
        },
      })
    ).rejects.toThrow()
    await expect(
      prisma.affiliateOfferHealth.create({
        data: {
          offer_id: offerId,
          available: true,
          failure_reason: 'not_https',
          checked_at: new Date(),
        },
      })
    ).rejects.toThrow()
  })

  it('8.4-INT-009 matches the pure verdict for the rows it wrote', async (context) => {
    if (!requireSchema(context)) return
    isolatePartners()
    const partnerId = await seedPartner('parity')
    await seedOffer(partnerId, 'parity-good')
    await seedOffer(partnerId, 'parity-bad', `https://a@${HOST}/?cc={clickToken}`)

    const expected = evaluateCatalog(await repository.listCatalogForValidation())
    await service.validateCatalog()

    for (const result of expected.offers) {
      await expect(offerHealth(result.offerId)).resolves.toMatchObject({
        available: result.available,
        failure_reason: result.failureReason,
      })
    }
  })

  /*
   * Review P2 (stale verdicts): a write is conditioned on the exact inputs the
   * verdict was computed from. A sweep that read the catalog before an
   * operator edit, or a click that resolved a template before a repair, must
   * not overwrite the newer state; the next run decides.
   */
  it('8.4-INT-050 refuses a sweep verdict computed from a template the operator has since changed', async (context) => {
    if (!requireSchema(context)) return
    isolatePartners()
    const partnerId = await seedPartner('stale-sweep')
    const offerId = await seedOffer(partnerId, 'stale-sweep-offer')
    // The sweep reads a healthy row and computes "available"...
    const staleResult = evaluateCatalog(await repository.listCatalogForValidation())
    // ...then the operator breaks the row and a click records the failure.
    const brokenTemplate = `http://${HOST}/?cc={clickToken}`
    await prisma.affiliateOffer.update({
      where: { id: offerId },
      data: { deep_link_template: brokenTemplate },
    })
    await repository.recordOfferUnavailable({
      offerId,
      deepLinkTemplate: brokenTemplate,
      allowedHost: HOST,
      failureReason: 'not_https',
    })
    await expect(offerHealth(offerId)).resolves.toMatchObject({ available: false })

    // The late sweep commits its stale verdict.
    await repository.saveCatalogHealth(staleResult)

    await expect(offerHealth(offerId)).resolves.toMatchObject({
      available: false,
      failure_reason: 'not_https',
    })
    await expect(repository.findActiveClickOffer(offerId)).resolves.toBeNull()
  })

  it('8.4-INT-051 refuses a click-time rejection for a template that was repaired after the click resolved it', async (context) => {
    if (!requireSchema(context)) return
    isolatePartners()
    const partnerId = await seedPartner('stale-click')
    const brokenTemplate = `http://${HOST}/?cc={clickToken}`
    const offerId = await seedOffer(partnerId, 'stale-click-offer', brokenTemplate)
    // The operator repairs the row and a passing sweep records it...
    await prisma.affiliateOffer.update({
      where: { id: offerId },
      data: { deep_link_template: VALID },
    })
    await service.validateCatalog()
    await expect(offerHealth(offerId)).resolves.toMatchObject({ available: true })

    // ...then a click that resolved the OLD template before the repair lands.
    await repository.recordOfferUnavailable({
      offerId,
      deepLinkTemplate: brokenTemplate,
      allowedHost: HOST,
      failureReason: 'not_https',
    })

    await expect(offerHealth(offerId)).resolves.toMatchObject({
      available: true,
      failure_reason: null,
    })
    await expect(repository.findActiveClickOffer(offerId)).resolves.toMatchObject({
      offer_id: offerId,
    })
  })

  it('8.4-INT-052 refuses a partner verdict computed from an allowed_host that has since changed', async (context) => {
    if (!requireSchema(context)) return
    isolatePartners()
    const partnerId = await seedPartner('stale-partner', '')
    await seedOffer(partnerId, 'stale-partner-offer')
    const staleResult = evaluateCatalog(await repository.listCatalogForValidation())
    expect(staleResult.partners.find((row) => row.partnerId === partnerId)).toMatchObject(
      {
        available: false,
      }
    )
    await prisma.commercePartner.update({
      where: { id: partnerId },
      data: { allowed_host: HOST },
    })

    await repository.saveCatalogHealth(staleResult)

    await expect(partnerHealth(partnerId)).resolves.toBeNull()
  })

  it('8.4-INT-053 rejects an unavailable row with no reason on both health tables', async (context) => {
    if (!requireSchema(context)) return
    isolatePartners()
    const partnerId = await seedPartner('null-reason')
    const offerId = await seedOffer(partnerId, 'null-reason-offer')

    await expect(
      prisma.affiliateOfferHealth.create({
        data: {
          offer_id: offerId,
          available: false,
          failure_reason: null,
          checked_at: new Date(),
        },
      })
    ).rejects.toThrow()
    await expect(
      prisma.commercePartnerHealth.create({
        data: {
          partner_id: partnerId,
          available: false,
          failure_reason: null,
          entries_checked: 0,
          entries_failed: 0,
          checked_at: new Date(),
        },
      })
    ).rejects.toThrow()
    await expect(
      prisma.commercePartnerHealth.create({
        data: {
          partner_id: partnerId,
          available: false,
          failure_reason: 'all_entries_failed',
          entries_checked: 0,
          entries_failed: 0,
          checked_at: new Date(),
        },
      })
    ).rejects.toThrow()
    // The new validator reason is admitted.
    await expect(
      prisma.affiliateOfferHealth.create({
        data: {
          offer_id: offerId,
          available: false,
          failure_reason: 'token_in_authority',
          checked_at: new Date(),
        },
      })
    ).resolves.toMatchObject({ failure_reason: 'token_in_authority' })
  })

  it(
    '8.4-INT-054 saves a representative catalog (40 partners, 2,000 offers) in one run, well inside the transaction budget',
    // Seeding 2,000 rows on a loaded runner is not what is measured; the
    // validation run alone is timed below.
    { timeout: 60_000 },
    async (context) => {
      if (!requireSchema(context)) return
      // The query-plan file caps buffers on a plan that joins CommercePartner;
      // forty extra partners mid-run would trip it on a query that had not
      // regressed. The lock keeps the two volumes apart.
      const releaseVolumeLock = await holdAffiliateCatalogVolumeLock(databaseUrl)
      const bulkPartnerIds: string[] = []
      try {
        // Inactive: the sweep validates every partner of any status
        // (8.4-INT-000), and no lookup that joins active partners sees them.
        for (let index = 0; index < 40; index += 1) {
          bulkPartnerIds.push(await seedPartner(`bulk-${index}`, HOST, 'inactive'))
        }
        await prisma.affiliateOffer.createMany({
          data: bulkPartnerIds.flatMap((partnerId, partnerIndex) =>
            Array.from({ length: 50 }, (_, index) => ({
              id: `${namespace}-bulk-${partnerIndex}-${index}`,
              partner_id: partnerId,
              garment_category: 'accessory' as const,
              comfort_range: null,
              locale_region: 'ZY',
              title: `Bulk ${partnerIndex}-${index}`,
              deep_link_template:
                index % 10 === 0 ? `http://${HOST}/?cc={clickToken}` : VALID,
              priority: 0,
              status: 'active' as const,
              effective_from: new Date('2020-01-01T00:00:00.000Z'),
              effective_to: null,
            }))
          ),
        })

        const startedAt = performance.now()
        const summary = await service.validateCatalog()
        const elapsedMs = performance.now() - startedAt

        expect(summary).toEqual({
          partnersChecked: 40,
          partnersUnavailable: 0,
          offersChecked: 2_000,
          offersUnavailable: 200,
        })
        await expect(
          prisma.affiliateOfferHealth.count({
            where: { offer: { partner_id: { in: bulkPartnerIds } } },
          })
        ).resolves.toBe(2_000)
        // Prisma's interactive-transaction default is 5 s; set-based writes keep a
        // catalog this size far below it.
        expect(elapsedMs).toBeLessThan(5_000)
      } finally {
        // The volume leaves before the lock does; health rows cascade.
        try {
          await prisma.affiliateOffer.deleteMany({
            where: { partner_id: { in: bulkPartnerIds } },
          })
          await prisma.commercePartner.deleteMany({
            where: { id: { in: bulkPartnerIds } },
          })
          partnerIds.splice(0)
        } finally {
          await releaseVolumeLock()
        }
      }
    }
  )

  it('8.4-INT-040 a real validation run turns an outfit card neutral (null block) and the next passing run restores it', async (context) => {
    if (!requireSchema(context)) return
    isolatePartners()
    const user = await prisma.user.create({
      data: { email: `${namespace}@synthetic.test` },
    })
    onTestFinished(async () => {
      await prisma.garmentItem.deleteMany({ where: { user_id: user.id } })
      await deleteMembers(prisma, { id: user.id })
    })
    // A real accessory garment: its only slot is (accessory, mild), so no
    // seeded wildcard offer (top, bottom, dress, shoes) can stand in for ours.
    const garment = await prisma.garmentItem.create({
      data: {
        user_id: user.id,
        object_path: `${namespace}/${randomUUID()}.png`,
        category: 'accessory',
        material: 'leather',
        comfort_range: 'mild',
        upload_status: 'ready',
        retention_status: 'active',
      },
    })
    const partnerId = await seedPartner('neutral')
    const offerId = await seedOffer(
      partnerId,
      'neutral-offer',
      `http://${HOST}/?cc={clickToken}`
    )
    const offers = new AffiliateOfferService(
      { getFeatureFlag: () => Promise.resolve(true) } as unknown as FeatureFlagsService,
      repository
    )
    const resolve = async () =>
      (
        await offers.resolveShopThisLook({
          userId: user.id,
          outfits: [
            { id: 'outfit-neutral', scenario: 'morning', garmentIds: [garment.id] },
          ],
          requestedLocale: 'en-ZY',
        })
      ).get('outfit-neutral')

    // Never validated: served, because the click-time guard still protects it.
    await expect(resolve()).resolves.toMatchObject({ offerId })

    await service.validateCatalog()
    await expect(resolve()).resolves.toBeNull()

    await prisma.affiliateOffer.update({
      where: { id: offerId },
      data: { deep_link_template: VALID },
    })
    await service.validateCatalog()
    await expect(resolve()).resolves.toMatchObject({
      offerId,
      partnerId: `${namespace}-neutral`,
    })
  })
})
