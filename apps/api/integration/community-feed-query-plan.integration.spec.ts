// Learning path Step 38: Community feed by climate band.
// Learning path Step 106: Community backend correctness (6.1-PLAN-04 and 8.3-PLAN-07 pin the row-comparison keyset).
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-106-community-backend-correctness
// Story 6.1: Community feed by climate band query plan integration tests.
//
// EVERY PLAN ASSERTION BELOW RUNS AGAINST SQL PRISMA ACTUALLY EMITTED, captured
// from the client's `query` event while `CommunityRepository.findPublishedFeedPosts`
// runs, rather than against SQL hand-written in this file.
//
// That distinction is the whole value of the suite. The earlier version
// EXPLAINed `AND (published_at, id) < ($3, $4)`, a row-comparison, while the
// repository issues `published_at < $3 OR (published_at = $4 AND id < $5)` plus
// a `published_at IS NOT NULL` predicate the hand-written SQL did not carry. So
// the suite proved that a query nobody runs uses the index: if
// `findPublishedFeedPosts` changed shape tomorrow and fell to a sequential scan,
// every assertion here stayed green. Capturing the emitted text means a change
// to the repository is a change to what this file EXPLAINs.
import 'reflect-metadata'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'
import { buildLookbookPostCreateInput, createLookbookPost } from '@couture/testing'
import {
  CommunityRepository,
  type FindFeedPostsParams,
} from '../src/modules/community/community.repository.js'
import { isolatedCommunityDatabase } from './helpers/isolated-community-database.js'
import { createSchemaGate } from './helpers/schema-gate.js'

// A database of its own: deleting the 2000 seeded posts afterwards makes the
// realtime triggers queue one anonymous public resync per published post, and in
// a shared database that backlog sat ahead of every later reader's own events.
const database = isolatedCommunityDatabase()
const databaseUrl = database.url

const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } })

// Both indexes moved from `created_at` to `published_at DESC, id DESC` with the
// public cursor. Ordering the feed on creation time inserted a post that cleared
// moderation late BEHIND a cursor the reader had already consumed, so it was
// never seen at all.
const GLOBAL_FEED_INDEX = 'LookbookPost_status_published_at_id_idx'
const BAND_FEED_INDEX = 'LookbookPost_climate_band_status_published_at_id_idx'

const SEED_COUNT = Number(process.env.COMMUNITY_PLAN_SEED_COUNT ?? '2000')

const schema = createSchemaGate('community-feed-query-plan.integration')

type PlanRow = { 'QUERY PLAN': string }

type CapturedQuery = { sql: string; params: unknown[] }

/**
 * Runs `findPublishedFeedPosts` and returns the SELECT the Prisma client put on
 * the wire, with its bind parameters.
 *
 * A separate client is used because query-event logging has to be configured at
 * construction, and the shared `prisma` above is the one every other statement
 * in this file goes through. `params` arrives as a JSON string; timestamps come
 * back in Postgres' own `YYYY-MM-DD HH:MM:SS.mmm UTC` text form, which is
 * converted back to a Date so the re-bind is typed the same way the original
 * was rather than relying on an implicit text cast.
 */
async function captureFeedQuery(params: FindFeedPostsParams): Promise<CapturedQuery> {
  const logged = new PrismaClient({
    datasources: { db: { url: databaseUrl } },
    log: [{ emit: 'event', level: 'query' }],
  })

  const captured: { query: string; params: string }[] = []
  const emitter = logged as unknown as {
    $on: (
      event: 'query',
      callback: (payload: { query: string; params: string }) => void
    ) => void
  }
  emitter.$on('query', (payload) => captured.push(payload))

  try {
    await new CommunityRepository(logged).findPublishedFeedPosts(params)
    // The event is emitted asynchronously after the call resolves.
    await new Promise((resolve) => setTimeout(resolve, 200))
  } finally {
    await logged.$disconnect()
  }

  const feedQuery = captured.find(
    (entry) => entry.query.includes('"LookbookPost"') && entry.query.startsWith('SELECT')
  )
  if (!feedQuery) {
    throw new Error(
      `No LookbookPost SELECT was captured. Statements seen: ${captured
        .map((entry) => entry.query.slice(0, 60))
        .join(' | ')}`
    )
  }

  const parsed: unknown[] = JSON.parse(feedQuery.params) as unknown[]
  const bound = parsed.map((value) =>
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d+)? UTC$/.test(value)
      ? new Date(value.replace(' UTC', 'Z').replace(' ', 'T'))
      : value
  )

  return { sql: feedQuery.query, params: bound }
}

async function explain(sql: string, ...params: unknown[]): Promise<string> {
  const rows = await prisma.$queryRawUnsafe<PlanRow[]>(
    `EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT) ${sql}`,
    ...params
  )
  return rows.map((row) => row['QUERY PLAN']).join('\n')
}

async function explainWithoutIndexes(sql: string, ...params: unknown[]): Promise<string> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe('SET LOCAL enable_indexscan = off')
    await tx.$executeRawUnsafe('SET LOCAL enable_bitmapscan = off')
    await tx.$executeRawUnsafe('SET LOCAL enable_indexonlyscan = off')
    const rows = await tx.$queryRawUnsafe<PlanRow[]>(
      `EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT) ${sql}`,
      ...params
    )
    return rows.map((row) => row['QUERY PLAN']).join('\n')
  })
}

/**
 * Story 8.3 AC2: the captured SQL carries the keyset as one row comparison and no
 * OR. Quoting, table aliases and parameter casts are allowed so the assertion
 * pins the shape and not the formatting.
 */
function assertRowComparisonKeyset(sql: string): void {
  const column = (name: string) => `(?:"?\\w+"?\\.)?"?${name}"?`
  const param = '\\$\\d+(?:::[\\w"()]+)?'
  const rowComparison = new RegExp(
    `\\(\\s*${column('published_at')}\\s*,\\s*${column('id')}\\s*\\)\\s*<\\s*\\(\\s*${param}\\s*,\\s*${param}\\s*\\)`
  )
  expect(sql, `captured SQL was:\n${sql}`).toMatch(rowComparison)
  expect(sql, 'the keyset must not fall back to the OR form').not.toMatch(/\bOR\b/)
}

/**
 * Story 8.3 AC2: one index scan on the named index whose Index Cond carries the
 * row comparison, so the seek happens in the index and not in a Filter, and no
 * node re-sorts or bitmaps the matched set.
 */
function assertSeekingKeysetPlan(plan: string, indexName: string): void {
  const message = `plan was:\n${plan}`
  expect(plan, message).toMatch(
    new RegExp(`Index Scan (?:Backward )?using "?${indexName}"?`)
  )
  expect(plan, message).toMatch(/Index Cond: .*ROW\(published_at, id\) < ROW\(/)
  expect(plan, message).not.toMatch(/Sort/)
  expect(plan, message).not.toMatch(/Bitmap/)
  expect(plan, message).not.toMatch(/Seq Scan on "?LookbookPost"?/)
}

describe('6.1 community feed query plans', () => {
  const namespace = `plan-${randomUUID().slice(0, 8)}`
  let authorUserId: string
  let cursorSeedDate: Date
  let cursorSeedId: string

  beforeAll(async () => {
    // Connectivity goes through the gate first, so the opt-out applies before the isolated
    // migration opens its own connection. A migration failure after that still fails the hook.
    const reachable = await schema.probeWith('PostgreSQL reachable', async () => {
      if (!(await database.reachable()))
        throw new Error('connection refused or timed out')
    })
    if (!reachable) return
    await database.migrate()
    await schema.probeTables(prisma, ['LookbookPost'])
    if (!schema.ready) return

    const user = await prisma.user.create({
      data: { email: `${namespace}@synthetic.test` },
    })
    authorUserId = user.id

    const bands = [
      'cold_wet',
      'cold_dry',
      'temperate_wet',
      'temperate_dry',
      'warm_wet',
      'warm_dry',
    ] as const

    const statuses = [
      'published',
      'published',
      'published',
      'pending_review',
      'flagged',
      'draft',
    ] as const

    const baseTime = Date.now() - SEED_COUNT * 60000

    // Routed through the shared factory rather than a hand-rolled literal, so
    // the fixture tracks the schema: a column added to LookbookPost shows up
    // here without anyone remembering to edit this file.
    const rows = Array.from({ length: SEED_COUNT }, (_, index) => {
      const timestamp = new Date(baseTime + index * 60000)
      // Story 8.3: the status cycle advances once per full band cycle. Both lists have six
      // entries, so stepping them together pinned every band to one status and left
      // `temperate_dry`, the band these plans filter on, with no published row at all; the
      // planner then chose a bitmap plan for an empty match and the keyset was never measured.
      const status = statuses[Math.floor(index / bands.length) % statuses.length]!
      return buildLookbookPostCreateInput(
        createLookbookPost({
          userId: authorUserId,
          climateBand: bands[index % bands.length]!,
          status,
          caption: `Feed plan post ${index}`,
          createdAt: timestamp,
          updatedAt: timestamp,
          submittedAt: timestamp,
          // The database rejects a `published` row with a NULL `published_at`,
          // and the feed keyset is built on it.
          publishedAt: status === 'published' ? timestamp : null,
          idempotencyKey: `${namespace}-${index}`,
        })
      )
    })

    // The cursor keys on `published_at`, so the seed row has to be one that has
    // one: the status cycle deliberately mixes in author-only states, and those
    // rows carry a NULL there by the database's own CHECK constraint.
    const midpoint = Math.floor(SEED_COUNT / 2)
    const sampleRow =
      rows.slice(midpoint).find((row) => row.published_at !== null) ??
      rows.find((row) => row.published_at !== null)!
    cursorSeedDate = sampleRow.published_at as Date
    cursorSeedId = sampleRow.id as string

    await prisma.lookbookPost.createMany({
      data: rows,
    })

    await prisma.$executeRawUnsafe('ANALYZE "LookbookPost"')
  })

  afterAll(async () => {
    await prisma.$disconnect()
    await database.drop()
  })

  /*
   * 6.1-PLAN-01 (both index names exist in pg_indexes) was DELETED as subsumed.
   * PLAN-02 and PLAN-03 below name the same two indexes INSIDE a real plan, so
   * an index that vanished would fail them first and with a better message. A
   * catalogue lookup that passes while the planner ignores the index is the
   * weaker of the two claims.
   */

  it('6.1-PLAN-02 serves the global published feed from the composite index', async (context) => {
    if (!schema.check(context)) return

    const { sql, params } = await captureFeedQuery({ limit: 20, mode: 'all' })

    // The predicate the repository adds and the old hand-written SQL omitted.
    // Asserting on the captured text keeps this file honest about what it is
    // explaining.
    /*
     * ONE ANCHORED PREDICATE, not two detached substrings. `published_at` appears
     * in the SELECT list and the ORDER BY of every query this file explains, and
     * `IS NOT NULL` appears in any query carrying any such predicate on any
     * column, so the pair was satisfied by SQL that had lost the
     * `published_at IS NOT NULL` predicate entirely — which is the predicate this
     * file was rewritten to guard.
     */
    expect(sql).toMatch(/"?published_at"?\s+IS\s+NOT\s+NULL/i)

    const plan = await explain(sql, ...params)
    expect(plan, `plan was:\n${plan}`).toContain(GLOBAL_FEED_INDEX)
    expect(plan, 'global feed query must not scan table end to end').not.toMatch(
      /Seq Scan on "?LookbookPost"?/
    )
  })

  it('6.1-PLAN-03 serves the band-filtered published feed from the composite index', async (context) => {
    if (!schema.check(context)) return

    const { sql, params } = await captureFeedQuery({
      filterBand: 'temperate_dry',
      limit: 20,
      mode: 'temperate_dry',
    })

    const plan = await explain(sql, ...params)
    expect(plan, `plan was:\n${plan}`).toContain(BAND_FEED_INDEX)
    expect(plan, 'band-filtered feed query must not scan table end to end').not.toMatch(
      /Seq Scan on "?LookbookPost"?/
    )
  })

  it('6.1-PLAN-04 serves the keyset-paginated page from the composite index', async (context) => {
    if (!schema.check(context)) return

    const { sql, params } = await captureFeedQuery({
      filterBand: 'temperate_dry',
      cursor: {
        publishedAt: cursorSeedDate.toISOString(),
        id: cursorSeedId,
        mode: 'temperate_dry',
        band: 'temperate_dry',
      },
      limit: 20,
      mode: 'temperate_dry',
    })

    // Story 8.3 AC2 pins the row comparison. The repository used to let Prisma
    // emit the keyset as an OR of two predicates, which PostgreSQL planned as a
    // BitmapOr over both feed indexes, a Bitmap Heap Scan and a Sort over the
    // whole matched set (8 shared buffers on 2000 rows), so its cost tracked the
    // size of the band. The row comparison `(published_at, id) < ($n, $m)` lets
    // the band index seek once and supply the order, bounded by LIMIT (5 shared
    // buffers). Every assertion below is about that structure; none is a timing.
    assertRowComparisonKeyset(sql)

    const plan = await explain(sql, ...params)
    assertSeekingKeysetPlan(plan, BAND_FEED_INDEX)
  })

  it('8.3-PLAN-07 serves the global keyset page from the global index without a sort', async (context) => {
    if (!requireSchema(context)) return

    const { sql, params } = await captureFeedQuery({
      cursor: {
        publishedAt: cursorSeedDate.toISOString(),
        id: cursorSeedId,
        mode: 'all',
        band: null,
      },
      limit: 20,
      mode: 'all',
    })

    assertRowComparisonKeyset(sql)

    const plan = await explain(sql, ...params)
    assertSeekingKeysetPlan(plan, GLOBAL_FEED_INDEX)
  })

  it('6.1-PLAN-06 proves the captured-SQL assertions can fail with index scans disabled', async (context) => {
    if (!schema.check(context)) return

    // The same falsifiability proof 6.1-PLAN-05 makes, applied to the query the
    // application actually issues. PLAN-05 is kept unchanged because it is the
    // model this is copied from; without this sibling, the estate's best test
    // would be guarding a string in a spec file rather than production SQL.
    const { sql, params } = await captureFeedQuery({
      filterBand: 'temperate_dry',
      limit: 20,
      mode: 'temperate_dry',
    })

    const forcedPlan = await explainWithoutIndexes(sql, ...params)
    const indexedPlan = await explain(sql, ...params)

    expect(forcedPlan, `forced plan was:\n${forcedPlan}`).toMatch(
      /Seq Scan on "?LookbookPost"?/
    )
    expect(forcedPlan).not.toContain(BAND_FEED_INDEX)
    expect(indexedPlan).toContain(BAND_FEED_INDEX)
  })

  it('6.1-PLAN-05 proves index assertions can fail when index scans are disabled', async (context) => {
    if (!schema.check(context)) return

    const sql =
      'SELECT * FROM "LookbookPost" WHERE climate_band = $1::"ClimateBand" AND status = $2::"CommunityPostStatus" ORDER BY published_at DESC, id DESC LIMIT 20'
    const forcedPlan = await explainWithoutIndexes(sql, 'temperate_dry', 'published')
    const indexedPlan = await explain(sql, 'temperate_dry', 'published')

    expect(forcedPlan, `forced plan was:\n${forcedPlan}`).toMatch(
      /Seq Scan on "?LookbookPost"?/
    )
    expect(forcedPlan).not.toContain(BAND_FEED_INDEX)
    expect(indexedPlan).toContain(BAND_FEED_INDEX)
  })
})
