// Learning path Step 110: contract and integration test reliability (the gate on real PostgreSQL).
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-110-contract-and-integration-test-reliability
import { PrismaClient } from '@prisma/client'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createSchemaGate, integrationDatabaseUrl } from './helpers/schema-gate.js'

/**
 * 8.7-INT-001: the schema gate against the errors real PostgreSQL and a refused connection
 * produce, which the Prisma double in `helpers/schema-gate.spec.ts` only imitates.
 *
 * Replaces `integration-schema-required.spec.ts`. That tripwire scraped `SELECT 1 FROM "X"` out
 * of the sibling suites and failed a missing table only under `CI=true`, because every suite
 * skipped quietly on its own. With the gate, every suite fails its own `beforeAll` on a missing
 * table in CI and locally, so the scrape has nothing left to guard; what still needs proving is
 * that the gate reads PostgreSQL's real failures as failures.
 */

const prisma = new PrismaClient({
  datasources: { db: { url: integrationDatabaseUrl() } },
})
const database = createSchemaGate('schema-gate.integration')

// Every case below reads "User"."id" as the object a migrated database is sure to have, so the
// gate for this file probes exactly that, not just that the server answers.
beforeAll(async () => {
  await database.probeTables(prisma, ['User'], { User: ['id'] })
})

afterAll(async () => {
  await prisma.$disconnect()
})

describe('schema gate on real PostgreSQL (8.7-INT-001)', () => {
  it('fails on a table this database does not have', async (context) => {
    if (!database.check(context)) return
    vi.stubEnv('INTEGRATION_SCHEMA_OPTIONAL', undefined)
    try {
      const gate = createSchemaGate('absent-table')
      await expect(
        gate.probeTables(prisma, ['SchemaGateAbsentTable8x7'])
      ).rejects.toThrow(/SchemaGateAbsentTable8x7/)
      expect(gate.ready).toBe(false)
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('fails on a column a present table does not have', async (context) => {
    if (!database.check(context)) return
    vi.stubEnv('INTEGRATION_SCHEMA_OPTIONAL', undefined)
    try {
      const gate = createSchemaGate('absent-column')
      await expect(
        gate.probeTables(prisma, ['User'], { User: ['schema_gate_absent_column_8x7'] })
      ).rejects.toThrow(/schema_gate_absent_column_8x7/)
      expect(gate.ready).toBe(false)
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('passes a table and column every migrated database has', async (context) => {
    if (!database.check(context)) return
    const gate = createSchemaGate('present-table')
    await gate.probeTables(prisma, ['User'], { User: ['id'] })
    expect(gate.ready).toBe(true)
  })

  it('fails when the database refuses the connection', async (context) => {
    if (!database.check(context)) return
    vi.stubEnv('INTEGRATION_SCHEMA_OPTIONAL', undefined)
    const refused = new PrismaClient({
      datasources: { db: { url: 'postgresql://postgres:postgres@127.0.0.1:1/none' } },
    })
    try {
      const gate = createSchemaGate('refused-connection')
      await expect(gate.probeTables(refused, ['User'])).rejects.toThrow(
        /refused-connection/
      )
      expect(gate.ready).toBe(false)
    } finally {
      vi.unstubAllEnvs()
      await refused.$disconnect()
    }
  }, 30_000)
})
