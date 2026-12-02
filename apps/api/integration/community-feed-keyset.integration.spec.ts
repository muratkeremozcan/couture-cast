// Story 8.3 Task 2 test owner: the feed keyset returns the same pages after the row-comparison rewrite
/**
 * Story 8.3 AC2: the feed keyset moves from Prisma's OR form to the row comparison
 * `(published_at, id) < ($n, $m)`. The query-plan spec proves the plan; this file proves
 * the pages. A hand-written keyset can go wrong in two ways a plan assertion never sees:
 *
 * - at a page boundary where several posts share one `published_at`, a strict `<` on the
 *   timestamp alone skips the rest of the tie and a `<=` repeats it;
 * - the hand-written WHERE drops one of the visibility predicates Prisma used to get from
 *   `PUBLICLY_VISIBLE_POST_WHERE` (erasure, anonymized, canary authors, unpublished
 *   statuses), which publishes content that must stay hidden.
 *
 * Every page is compared against a reference order computed here from the seeded rows,
 * so the expectation does not come from the code under test.
 *
 * Learning path: Step 106 (story 8.3).
 */
import 'reflect-metadata'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'
import { buildLookbookPostCreateInput, createLookbookPost } from '@couture/testing'
import { decodeCommunityFeedCursor } from '@couture/api-client/contracts/http'
import type { ClimateBand } from '@couture/utils'
import { CommunityRepository } from '../src/modules/community/community.repository.js'
import { COMMUNITY_CANARY_USER_ID_PREFIX } from '../src/modules/community/community-analytics.js'
import { isolatedCommunityDatabase } from './helpers/isolated-community-database.js'
import { createSchemaGate } from './helpers/schema-gate.js'

const database = isolatedCommunityDatabase()
const prisma = new PrismaClient({ datasources: { db: { url: database.url } } })
const repository = new CommunityRepository(prisma)

const BAND: ClimateBand = 'temperate_dry'
const OTHER_BAND: ClimateBand = 'cold_wet'

const schema = createSchemaGate('community-feed-keyset.integration')

type Seeded = { id: string; publishedAt: Date; band: ClimateBand }

/** Posts the feed must return, newest first, ties broken by id descending. */
function referenceOrder(rows: Seeded[], band?: ClimateBand): string[] {
  return rows
    .filter((row) => band === undefined || row.band === band)
    .sort((left, right) => {
      const byTime = right.publishedAt.getTime() - left.publishedAt.getTime()
      if (byTime !== 0) return byTime
      return left.id < right.id ? 1 : left.id > right.id ? -1 : 0
    })
    .map((row) => row.id)
}

/** Walks the feed to the end and returns every id in the order it was served. */
async function walkFeed(limit: number, band?: ClimateBand): Promise<string[]> {
  const mode = band ?? 'all'
  const served: string[] = []
  let cursor: string | null = null
  for (let page = 0; page < 200; page += 1) {
    const result = await repository.findPublishedFeedPosts({
      filterBand: band,
      limit,
      mode,
      cursor: cursor ? decodeCommunityFeedCursor(cursor) : undefined,
    })
    expect(result.posts.length).toBeLessThanOrEqual(limit)
    served.push(...result.posts.map((post) => post.id))
    cursor = result.nextCursor
    if (!cursor) return served
  }
  throw new Error('feed did not terminate within 200 pages')
}

describe('8.3 community feed keyset pages', () => {
  const namespace = `keyset-${randomUUID().slice(0, 8)}`
  const visible: Seeded[] = []
  const hidden: string[] = []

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

    const author = await prisma.user.create({
      data: { email: `${namespace}@synthetic.test` },
    })
    const canary = await prisma.user.create({
      data: {
        id: `${COMMUNITY_CANARY_USER_ID_PREFIX}${namespace}`,
        email: `${namespace}-canary@synthetic.test`,
      },
    })

    const base = Date.UTC(2026, 10, 1, 12, 0, 0, 0)
    const rows: ReturnType<typeof buildLookbookPostCreateInput>[] = []
    const add = (
      publishedAtMs: number,
      band: ClimateBand,
      overrides: Parameters<typeof createLookbookPost>[0] = {}
    ) => {
      const at = new Date(publishedAtMs)
      const post = createLookbookPost({
        userId: author.id,
        climateBand: band,
        status: 'published',
        createdAt: at,
        updatedAt: at,
        submittedAt: at,
        publishedAt: at,
        idempotencyKey: `${namespace}-${rows.length}`,
        ...overrides,
      })
      rows.push(buildLookbookPostCreateInput(post))
      return post
    }

    // Distinct timestamps, one minute apart, in both bands.
    for (let index = 0; index < 12; index += 1) {
      const band = index % 3 === 0 ? OTHER_BAND : BAND
      const post = add(base - index * 60_000, band)
      visible.push({ id: post.id, publishedAt: post.publishedAt!, band })
    }

    // A tie of eleven posts on one timestamp, so page sizes 3 and 4 both cut through it.
    const tieAt = base - 30 * 60_000
    for (let index = 0; index < 11; index += 1) {
      const band = index % 4 === 0 ? OTHER_BAND : BAND
      const post = add(tieAt, band)
      visible.push({ id: post.id, publishedAt: post.publishedAt!, band })
    }

    // Two posts one millisecond apart: the cursor must keep millisecond precision.
    for (const offset of [0, 1]) {
      const post = add(base - 40 * 60_000 + offset, BAND)
      visible.push({ id: post.id, publishedAt: post.publishedAt!, band: BAND })
    }

    // Rows the feed must never serve, placed inside the window the pages walk through.
    const insideWindow = base - 30 * 60_000
    const hide = (post: ReturnType<typeof createLookbookPost>) => hidden.push(post.id)
    hide(add(insideWindow, BAND, { erasureRequestedAt: new Date(insideWindow) }))
    hide(add(insideWindow, BAND, { anonymizedAt: new Date(insideWindow) }))
    hide(add(insideWindow, BAND, { userId: canary.id }))
    hide(add(base - 5 * 60_000, BAND, { userId: canary.id }))
    for (const status of [
      'draft',
      'uploading',
      'pending_review',
      'flagged',
      'review_failed',
      'withdrawn',
      'consent_suspended',
    ] as const) {
      hide(
        add(insideWindow, BAND, {
          status,
          publishedAt: null,
          idempotencyKey: `${namespace}-hidden-${status}`,
        })
      )
    }

    await prisma.lookbookPost.createMany({ data: rows })
    await prisma.$executeRawUnsafe('ANALYZE "LookbookPost"')
  })

  afterAll(async () => {
    await prisma.$disconnect()
    await database.drop()
  })

  for (const limit of [1, 3, 4, 20]) {
    it(`8.3-INT-010 serves the global feed in reference order with no gap or repeat at limit ${limit}`, async (context) => {
      if (!schema.check(context)) return
      const served = await walkFeed(limit)
      expect(new Set(served).size).toBe(served.length)
      expect(served).toEqual(referenceOrder(visible))
    })

    it(`8.3-INT-010 serves the band feed in reference order with no gap or repeat at limit ${limit}`, async (context) => {
      if (!schema.check(context)) return
      const served = await walkFeed(limit, BAND)
      expect(new Set(served).size).toBe(served.length)
      expect(served).toEqual(referenceOrder(visible, BAND))
    })
  }

  it('8.3-INT-011 never serves an erased, anonymized, canary or unpublished post on any page', async (context) => {
    if (!schema.check(context)) return
    expect(hidden).toHaveLength(11)
    for (const limit of [1, 3, 20]) {
      const served = new Set([
        ...(await walkFeed(limit)),
        ...(await walkFeed(limit, BAND)),
      ])
      for (const id of hidden)
        expect(served.has(id), `hidden post ${id} served`).toBe(false)
    }
  })

  it('8.3-INT-012 keeps millisecond precision when a page ends between two posts 1 ms apart', async (context) => {
    if (!schema.check(context)) return
    const ordered = referenceOrder(visible, BAND)
    const newer = visible.find(
      (row) => row.publishedAt.getTime() === Date.UTC(2026, 10, 1, 11, 20, 0, 1)
    )!
    const older = visible.find(
      (row) => row.publishedAt.getTime() === Date.UTC(2026, 10, 1, 11, 20, 0, 0)
    )!
    const boundary = ordered.indexOf(newer.id)
    expect(ordered[boundary + 1]).toBe(older.id)

    const page = await repository.findPublishedFeedPosts({
      filterBand: BAND,
      limit: 1,
      mode: BAND,
      cursor: {
        publishedAt: newer.publishedAt.toISOString(),
        id: newer.id,
        mode: BAND,
        band: BAND,
      },
    })
    expect(page.posts.map((post) => post.id)).toEqual([older.id])
  })
})
