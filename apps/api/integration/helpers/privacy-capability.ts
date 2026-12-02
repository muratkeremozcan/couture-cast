import { Client } from 'pg'

/**
 * The privacy capability every integration database runs with.
 *
 * At `privacy_version` 1 the privacy triggers refuse a write to a member's or a post's
 * privacy state unless the transaction holds that subject's exclusive guard
 * (`community_require_guard`). The migration leaves the row at 0 so a deploy cannot
 * switch the guard on by itself; production advances it once, deliberately. Every
 * product write path takes the guard either way, and the integration tier runs with
 * the guard on so a path that forgets it fails here, never in production.
 *
 * Suites that need the guard off for one step set 0 and restore 1 themselves.
 */
export const INTEGRATION_PRIVACY_VERSION = 1

export const ENABLE_PRIVACY_GUARD_SQL = `UPDATE "CommunityRuntimeCapability" SET privacy_version = ${INTEGRATION_PRIVACY_VERSION} WHERE id = 1`

/** Opens a client, or answers null when the database cannot be reached. */
async function connect(url: string): Promise<Client | null> {
  const client = new Client({ connectionString: url, connectionTimeoutMillis: 3000 })
  try {
    await client.connect()
    return client
  } catch {
    return null
  }
}

/**
 * Story 8.6 AC3: concurrent runs against one database share the guard.
 *
 * Each run used to save the version it found and put it back when it ended. Two runs
 * overlapping broke that: the second found the first's 1, the first ended and restored
 * 0 while the second was still running, and the second then left 1 behind. A lease
 * fixes both ends. Every run holds a shared advisory lock for as long as it runs; the
 * lock's key also carries the version the FIRST run found, so a later run learns the
 * true baseline from it. Only the last run out puts that baseline back. Setup and
 * teardown take an exclusive lock so two runs never decide at the same moment. A run
 * that dies drops its locks with its session, and the next run out restores for it.
 */
export const PRIVACY_LEASE_CLASS = 8606
const LEASE_MUTEX = 0
const BASELINE_OFFSET = 100

export type PrivacyGuardLease = {
  /** The version the database had before the first overlapping run turned the guard on. */
  baseline: number
  /** Ends this run's lease; the last run out restores `baseline`. */
  release: () => Promise<void>
}

/** Baselines other sessions in this database hold a lease on. */
async function heldBaselines(client: Client): Promise<number[]> {
  const { rows } = await client.query<{ objid: number }>(
    `SELECT DISTINCT objid::int AS objid FROM pg_locks
      WHERE locktype = 'advisory' AND granted AND classid = $1 AND objsubid = 2
        AND objid >= $2 AND pid <> pg_backend_pid()
        AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`,
    [PRIVACY_LEASE_CLASS, BASELINE_OFFSET]
  )
  return rows.map((row) => row.objid - BASELINE_OFFSET)
}

/**
 * Turns the guard on for this run and answers its lease, or null when the database
 * cannot be reached or has no capability table (the suites then skip, as before).
 */
export async function leasePrivacyGuard(url: string): Promise<PrivacyGuardLease | null> {
  const client = await connect(url)
  if (!client) return null
  // A dropped lease session must not crash the run; its locks go with it, so the run
  // that ends last restores the baseline in its place.
  client.on('error', (error) => {
    console.warn(`Integration privacy lease connection dropped: ${error.message}`)
  })
  let leased = false
  try {
    await client.query('SELECT pg_advisory_lock($1, $2)', [
      PRIVACY_LEASE_CLASS,
      LEASE_MUTEX,
    ])
    const table = await client.query<{ present: boolean }>(
      'SELECT to_regclass($1) IS NOT NULL AS present',
      ['public."CommunityRuntimeCapability"']
    )
    if (!table.rows[0]?.present) return null
    const others = await heldBaselines(client)
    let baseline = others[0]
    if (baseline === undefined) {
      const found = await client.query<{ privacy_version: number }>(
        'SELECT privacy_version FROM "CommunityRuntimeCapability" WHERE id = 1'
      )
      baseline = found.rows[0]?.privacy_version
      if (baseline === undefined) return null
    }
    await client.query('SELECT pg_advisory_lock_shared($1, $2)', [
      PRIVACY_LEASE_CLASS,
      BASELINE_OFFSET + baseline,
    ])
    await client.query(ENABLE_PRIVACY_GUARD_SQL)
    leased = true
    const leaseBaseline = baseline
    return {
      baseline: leaseBaseline,
      release: async () => {
        try {
          await client.query('SELECT pg_advisory_lock($1, $2)', [
            PRIVACY_LEASE_CLASS,
            LEASE_MUTEX,
          ])
          await client.query('SELECT pg_advisory_unlock_shared($1, $2)', [
            PRIVACY_LEASE_CLASS,
            BASELINE_OFFSET + leaseBaseline,
          ])
          if ((await heldBaselines(client)).length === 0)
            await client.query(
              'UPDATE "CommunityRuntimeCapability" SET privacy_version = $1 WHERE id = 1',
              [leaseBaseline]
            )
        } finally {
          await client.end()
        }
      },
    }
  } finally {
    await client
      .query('SELECT pg_advisory_unlock($1, $2)', [PRIVACY_LEASE_CLASS, LEASE_MUTEX])
      .catch(() => undefined)
    if (!leased) await client.end()
  }
}
