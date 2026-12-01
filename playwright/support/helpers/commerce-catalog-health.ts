// Learning path Step 107: Affiliate catalog validation and the neutral outfit card.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-107-affiliate-catalog-validation-and-the-neutral-outfit-card
//
// Story 8.4: a test-owned catalog row and its health state, for the local
// real-backend journey only. There is no public catalog API and the weekly
// validation job runs in the worker, which Playwright cannot reach, so the
// journey writes the next passing run's result directly. The job itself is
// proven in apps/api/integration/commerce-affiliate-validation.integration.spec.ts.
import { PrismaClient } from '@prisma/client'
import { localDatabaseUrl } from '../../../scripts/lib/local-supabase-ports.mjs'
import { acquireAdvisoryLock } from './advisory-lock'

const databaseUrl = process.env.DATABASE_URL ?? localDatabaseUrl()

/**
 * A supported UI locale no other commerce journey requests, so this file's
 * catalog row is visible to its own reads only. The region is derived from the
 * locale (`resolveLocaleRegion`), and the seeded catalog publishes at '*'.
 */
export const CATALOG_HEALTH_LOCALE = 'pt-PT'
const CATALOG_HEALTH_REGION = 'PT'

export type TestCatalogEntry = {
  partnerId: string
  partnerSlug: string
  offerId: string
  allowedHost: string
  /** Fixes the template, as an operator would, and records the next passing run. */
  recover(): Promise<void>
  offerHealth(): Promise<{ available: boolean; failure_reason: string | null } | null>
  /** Deletes the user's clicks, the offer and the partner (health rows cascade). */
  cleanup(userId: string): Promise<void>
}

/**
 * Seeds one partner and one `top` offer at the private region with a template
 * the per-request guard rejects (plain http). Priority sits far above the seed
 * so the placeholder `default-top` slot resolves to it while it is available.
 *
 * Held under an advisory lock, because two parallel instances of the journey
 * would publish two rows at the same region and priority and could see each
 * other's offer.
 */
export async function seedBrokenCatalogEntry(uniqueSuffix: string): Promise<{
  entry: TestCatalogEntry
  release: () => Promise<void>
}> {
  const release = await acquireAdvisoryLock(databaseUrl, 'e2e-commerce-catalog-health', {
    timeoutMs: 60_000,
  })
  const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } })
  const allowedHost = 'health.couturecast.test'
  try {
    const partner = await prisma.commercePartner.create({
      data: {
        slug: `e2e-health-${uniqueSuffix}`.slice(0, 64),
        display_name: 'Health Check Partner',
        allowed_host: allowedHost,
        status: 'active',
        webhook_secret_ref: 'COMMERCE_PARTNER_E2E_HEALTH_WEBHOOK_SECRET',
      },
    })
    const offer = await prisma.affiliateOffer.create({
      data: {
        partner_id: partner.id,
        garment_category: 'top',
        comfort_range: null,
        locale_region: CATALOG_HEALTH_REGION,
        title: 'Health Check Layer',
        deep_link_template: `http://${allowedHost}/shop?cc={clickToken}`,
        priority: 10_000,
        status: 'active',
        effective_from: new Date('2020-01-01T00:00:00.000Z'),
        effective_to: null,
      },
    })

    const entry: TestCatalogEntry = {
      partnerId: partner.id,
      partnerSlug: partner.slug,
      offerId: offer.id,
      allowedHost,
      async recover() {
        await prisma.affiliateOffer.update({
          where: { id: offer.id },
          data: { deep_link_template: `https://${allowedHost}/shop?cc={clickToken}` },
        })
        const checked = { available: true, failure_reason: null, checked_at: new Date() }
        await prisma.affiliateOfferHealth.upsert({
          where: { offer_id: offer.id },
          create: { offer_id: offer.id, ...checked },
          update: checked,
        })
      },
      offerHealth: () =>
        prisma.affiliateOfferHealth.findUnique({
          where: { offer_id: offer.id },
          select: { available: true, failure_reason: true },
        }),
      async cleanup(userId: string) {
        await prisma.affiliateClick.deleteMany({ where: { user_id: userId } })
        await prisma.affiliateClick.deleteMany({ where: { offer_id: offer.id } })
        await prisma.affiliateOffer.deleteMany({ where: { id: offer.id } })
        await prisma.commercePartner.deleteMany({ where: { id: partner.id } })
      },
    }

    return {
      entry,
      release: async () => {
        try {
          await prisma.$disconnect()
        } finally {
          await release()
        }
      },
    }
  } catch (error) {
    await prisma.$disconnect().catch(() => undefined)
    await release()
    throw error
  }
}
