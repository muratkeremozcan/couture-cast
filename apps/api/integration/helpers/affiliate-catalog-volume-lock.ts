// Learning path Step 107: Affiliate catalog validation and the neutral outfit card.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-107-affiliate-catalog-validation-and-the-neutral-outfit-card
import { Client } from 'pg'

/**
 * Serializes the integration files that put catalog VOLUME into the shared
 * `AffiliateOffer` and `CommercePartner` tables.
 *
 * `commerce-affiliate-offers-query-plan` measures buffers against fixed caps,
 * and the plan it measures joins `CommercePartner`. When another file adds tens
 * of partners mid-run, the planner (still costing that table from older
 * statistics) loops the offer scan once per partner and the cap trips on a
 * query that has not regressed. Story 8.4's 2,000-offer validation run is such
 * a file, so the two hold this lock for as long as their volume rows exist.
 *
 * A session-level advisory lock on a dedicated connection, because Prisma's
 * pool gives no guarantee that the unlock runs on the locking connection.
 */
const LOCK_KEY = 'integration:affiliate-catalog-volume'

export async function holdAffiliateCatalogVolumeLock(
  databaseUrl: string
): Promise<() => Promise<void>> {
  const client = new Client({ connectionString: databaseUrl })
  await client.connect()
  try {
    await client.query('SELECT pg_advisory_lock(hashtext($1))', [LOCK_KEY])
  } catch (error) {
    await client.end().catch(() => undefined)
    throw error
  }
  return async () => {
    try {
      await client.query('SELECT pg_advisory_unlock(hashtext($1))', [LOCK_KEY])
    } finally {
      await client.end()
    }
  }
}
