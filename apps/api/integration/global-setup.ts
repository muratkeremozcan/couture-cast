import type { TestProject } from 'vitest/node'
import { leasePrivacyGuard } from './helpers/privacy-capability.js'

/**
 * Runs once, before any test file, against the shared integration database that
 * vitest.config.ts pins into `test.env`. Locally and in CI alike the tier runs with the
 * privacy guard on; isolated databases turn it on after their own migrations.
 *
 * The teardown puts the version back, so a database other suites share (the
 * `packages/db` RLS suites run at the migrated default) is left as the tier found it.
 * Runs that overlap share one lease: the last one out restores the version the first
 * one found (Story 8.6 AC3, helpers/privacy-capability.ts).
 */
export default async function setup(project: TestProject) {
  const url = project.config.env.INTEGRATION_TEST_DATABASE_URL
  if (!url) return
  const lease = await leasePrivacyGuard(url)
  if (lease === null) {
    // Tolerated here so `vitest run src` needs no database. Each integration suite's
    // schema gate fails on its own (integration/helpers/schema-gate.ts).
    console.info(
      'Integration database unavailable; integration suites fail unless INTEGRATION_SCHEMA_OPTIONAL=true.'
    )
    return
  }
  return lease.release
}
