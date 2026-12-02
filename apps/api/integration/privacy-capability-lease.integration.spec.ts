// Learning path Step 109: Test data hygiene (concurrent integration runs).
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-109-test-data-hygiene
//
// Story 8.6 AC3: two integration runs against one database share the privacy guard. Each
// run's global setup takes a lease; the guard is on while any lease is held, and the last
// lease out restores the version the first run found, whatever order the runs end in. On a
// database of its own: the shared one is leased by the run executing this file.
import { Client } from 'pg'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { isolatedCommunityDatabase } from './helpers/isolated-community-database.js'
import { createSchemaGate } from './helpers/schema-gate.js'
import { PRIVACY_LEASE_CLASS, leasePrivacyGuard } from './helpers/privacy-capability.js'

const database = isolatedCommunityDatabase()
const admin = new Client({ connectionString: database.url })
// The shared gate (CC-8.7): an unreachable database fails the suite unless the run sets
// INTEGRATION_SCHEMA_OPTIONAL=true.
const schema = createSchemaGate('privacy-capability-lease.integration')

async function version(): Promise<number> {
  const { rows } = await admin.query<{ privacy_version: number }>(
    'SELECT privacy_version FROM "CommunityRuntimeCapability" WHERE id = 1'
  )
  return rows[0]!.privacy_version
}

async function setVersion(value: number): Promise<void> {
  await admin.query(
    'UPDATE "CommunityRuntimeCapability" SET privacy_version = $1 WHERE id = 1',
    [value]
  )
}

async function lease() {
  const held = await leasePrivacyGuard(database.url)
  if (!held) throw new Error('the isolated database should lease')
  return held
}

describe('Story 8.6 AC3: the integration privacy guard lease', () => {
  beforeAll(async () => {
    await schema.probeWith('PostgreSQL reachable', async () => {
      if (!(await database.reachable()))
        throw new Error('connection refused or timed out')
    })
    if (!schema.ready) return
    await database.migrate()
    await admin.connect()
  }, 120_000)

  beforeEach(async (context) => {
    if (!schema.check(context)) return
    // The migrated default; isolatedCommunityDatabase turned the guard on after migrating.
    await setVersion(0)
  })

  afterAll(async () => {
    if (schema.ready) await admin.end()
    await database.drop()
  })

  it('keeps the guard on until the last overlapping run ends, when the first run ends first', async () => {
    const first = await lease()
    expect(first.baseline).toBe(0)
    expect(await version()).toBe(1)

    const second = await lease()
    expect(second.baseline).toBe(0)
    expect(await version()).toBe(1)

    await first.release()
    expect(await version()).toBe(1)
    await second.release()
    expect(await version()).toBe(0)
  })

  it('restores the first run baseline when the later run ends first', async () => {
    const first = await lease()
    const second = await lease()
    await second.release()
    expect(await version()).toBe(1)
    await first.release()
    expect(await version()).toBe(0)
  })

  it('agrees on the baseline across runs that start at the same moment', async () => {
    const leases = await Promise.all(Array.from({ length: 5 }, () => lease()))
    expect(leases.map((held) => held.baseline)).toEqual([0, 0, 0, 0, 0])
    expect(await version()).toBe(1)
    for (const held of [leases[3], leases[0], leases[4], leases[1]]) {
      await held!.release()
      expect(await version()).toBe(1)
    }
    await leases[2]!.release()
    expect(await version()).toBe(0)
  })

  it('leaves a database that was already at 1 at 1', async () => {
    await setVersion(1)
    const held = await lease()
    expect(held.baseline).toBe(1)
    await held.release()
    expect(await version()).toBe(1)
  })

  it('lets the next run out restore for a run whose process died', async () => {
    const dying = await lease()
    const surviving = await lease()
    const { rows } = await admin.query<{ pid: number }>(
      `SELECT DISTINCT pid FROM pg_locks
        WHERE locktype = 'advisory' AND classid = $1 AND objsubid = 2 AND objid >= 100
          AND database = (SELECT oid FROM pg_database WHERE datname = current_database())
        ORDER BY pid LIMIT 1`,
      [PRIVACY_LEASE_CLASS]
    )
    await admin.query('SELECT pg_terminate_backend($1)', [rows[0]!.pid])
    // The terminated session is whichever lease the query found; the other one survives,
    // and its release, the only one a live run would make, restores the baseline.
    const settled = await Promise.allSettled([dying.release(), surviving.release()])
    expect(settled.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
    expect(await version()).toBe(0)
  })

  it('answers null for a database it cannot reach', async () => {
    expect(
      await leasePrivacyGuard('postgresql://postgres:postgres@127.0.0.1:1/postgres')
    ).toBeNull()
  })
})
