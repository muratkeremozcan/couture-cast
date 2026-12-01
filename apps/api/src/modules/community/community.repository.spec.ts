// Learning path Step 38: Community feed by climate band.
// Learning path Step 40: Community screening release gate and hosted worker.
// Learning path Step 106: Community backend correctness (story 8.3, raw feed keyset).
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-40-community-screening-release-gate-and-hosted-worker
import { describe, expect, it } from 'vitest'
import {
  viewerUserId,
  createRepo,
} from '../../testing/community/community-repository.fixture'

describe('CommunityRepository reads', () => {
  describe('findViewerLocations', () => {
    it('returns saved locations in preference order so the band walk can try each', async () => {
      const { repo, savedLocationFindMany } = createRepo()
      const locations = [
        {
          id: 'loc-primary',
          user_id: viewerUserId,
          is_primary: true,
          location_key: 'paris-fr',
          created_at: new Date('2026-09-01'),
        },
        {
          id: 'loc-second',
          user_id: viewerUserId,
          is_primary: false,
          location_key: 'lisbon-pt',
          created_at: new Date('2026-09-02'),
        },
      ]
      savedLocationFindMany.mockResolvedValue(locations)

      const result = await repo.findViewerLocations(viewerUserId)

      expect(savedLocationFindMany).toHaveBeenCalledWith({
        where: { user_id: viewerUserId },
        orderBy: [{ is_primary: 'desc' }, { created_at: 'asc' }],
        take: 5,
      })
      expect(result).toEqual(locations)
    })

    it('returns an empty list when user has no saved locations', async () => {
      const { repo, savedLocationFindMany } = createRepo()
      savedLocationFindMany.mockResolvedValue([])

      await expect(repo.findViewerLocations(viewerUserId)).resolves.toEqual([])
    })
  })

  describe('findPublishedFeedPosts', () => {
    const publishedRow = (id: string, publishedAt: string) => ({
      id,
      user_id: 'author-1',
      status: 'published' as const,
      created_at: new Date('2026-09-01T00:00:00.000Z'),
      published_at: new Date(publishedAt),
    })

    /**
     * Story 8.3 AC2: the page is one hand-written `$queryRaw`. These cases read the rendered
     * statement and its bound values; the integration specs (`community-feed-keyset` for the
     * pages, `community-feed-query-plan` for the plan) prove what PostgreSQL does with it.
     */
    function renderedFeedQuery(queryRaw: ReturnType<typeof createRepo>['queryRaw']) {
      expect(queryRaw).toHaveBeenCalledTimes(1)
      const statement = queryRaw.mock.calls[0]![0] as { text: string; values: unknown[] }
      return { text: statement.text.replace(/\s+/g, ' '), values: statement.values }
    }

    it('returns published rows only, ordered on published_at', async () => {
      // Ordering on `created_at` was a correctness bug: moderation stamps
      // `published_at` long after `created_at`, so a post clearing screening an
      // hour after it was drafted lands BEHIND a cursor the reader has already
      // consumed and is never seen.
      const { repo, queryRaw, lookbookPostFindMany } = createRepo()

      await repo.findPublishedFeedPosts({ limit: 10, mode: 'auto' })

      const { text, values } = renderedFeedQuery(queryRaw)
      expect(lookbookPostFindMany).not.toHaveBeenCalled()
      expect(text).toMatch(/^SELECT /)
      // Every predicate of PUBLICLY_VISIBLE_POST_WHERE, restated in SQL.
      expect(text).toMatch(/"status" = \$\d+::"CommunityPostStatus"/)
      expect(values).toContain('published')
      expect(text).toContain('"published_at" IS NOT NULL')
      expect(text).toContain('"erasure_requested_at" IS NULL')
      expect(text).toContain('"anonymized_at" IS NULL')
      // Story 6.2b final review (RF8): the operations canary's synthetic posts
      // are never served, whatever the flags say.
      expect(text).toMatch(/NOT starts_with\("user_id", \$\d+\)/)
      expect(values).toContain('canary-user-')
      expect(text).toMatch(/ORDER BY "published_at" DESC, "id" DESC LIMIT \$\d+$/)
      expect(values.at(-1)).toBe(11)
      expect(text).not.toContain('"climate_band" =')
      expect(text).not.toMatch(/\("published_at", "id"\) </)
    })

    it('filters by climate_band when filterBand is specified', async () => {
      const { repo, queryRaw } = createRepo()

      await repo.findPublishedFeedPosts({
        filterBand: 'warm_wet',
        limit: 12,
        mode: 'warm_wet',
      })

      const { text, values } = renderedFeedQuery(queryRaw)
      expect(text).toMatch(/"climate_band" = \$\d+::"ClimateBand"/)
      expect(values).toContain('warm_wet')
      expect(values.at(-1)).toBe(13)
    })

    it('applies the keyset as one row comparison on (published_at, id)', async () => {
      const { repo, queryRaw } = createRepo()

      const publishedAt = '2026-09-05T10:00:00.000Z'

      await repo.findPublishedFeedPosts({
        cursor: { publishedAt, id: 'post-cursor-id', mode: 'auto', band: null },
        limit: 12,
        mode: 'auto',
      })

      const { text, values } = renderedFeedQuery(queryRaw)
      expect(text).toMatch(/\("published_at", "id"\) < \(\$\d+::timestamp\(3\), \$\d+\)/)
      expect(text).not.toMatch(/\bOR\b/)
      expect(values).toContain(publishedAt)
      expect(values).toContain('post-cursor-id')
      // The row comparison already excludes a NULL `published_at`; restating it on a cursor
      // page made PostgreSQL count that fraction twice and plan a sort (8.3 review of PLAN-04).
      expect(text).not.toContain('"published_at" IS NOT NULL')
      expect(text).toContain('"erasure_requested_at" IS NULL')
      expect(text).toContain('"anonymized_at" IS NULL')
    })

    it('mints the next cursor through the contract encoder, stamped with the mode and the band', async () => {
      // Hand-rolling the base64 here is how the encoder and the decoder drift
      // apart; the cursor also has to carry its mode so it cannot page a
      // different feed, and the BAND it was actually filtered on, which is a
      // different value that can move between two pages of one scroll.
      const { repo, queryRaw } = createRepo()
      queryRaw.mockResolvedValue([
        publishedRow('post-1', '2026-09-05T12:00:00.000Z'),
        publishedRow('post-2', '2026-09-05T11:00:00.000Z'),
        publishedRow('post-3', '2026-09-05T10:00:00.000Z'),
      ])

      const result = await repo.findPublishedFeedPosts({
        limit: 2,
        mode: 'cold_wet',
        filterBand: 'cold_wet',
      })

      expect(result.posts.length).toBe(2)
      expect(result.nextCursor).not.toBeNull()

      const decoded: unknown = JSON.parse(
        Buffer.from(result.nextCursor!, 'base64url').toString('utf8')
      )
      expect(decoded).toEqual({
        publishedAt: '2026-09-05T11:00:00.000Z',
        id: 'post-2',
        mode: 'cold_wet',
        band: 'cold_wet',
      })
    })

    it('records an unfiltered page as band null rather than omitting the field', async () => {
      // `all`, and `auto` with an unresolved viewer, both filter on nothing. The
      // cursor has to say so explicitly: an absent band would be indistinguishable
      // from a band that has since resolved, which is the whole failure the field
      // exists to catch.
      const { repo, queryRaw } = createRepo()
      queryRaw.mockResolvedValue([
        publishedRow('post-1', '2026-09-05T12:00:00.000Z'),
        publishedRow('post-2', '2026-09-05T11:00:00.000Z'),
        publishedRow('post-3', '2026-09-05T10:00:00.000Z'),
      ])

      const result = await repo.findPublishedFeedPosts({ limit: 2, mode: 'all' })

      const decoded = JSON.parse(
        Buffer.from(result.nextCursor!, 'base64url').toString('utf8')
      ) as { band: unknown }
      expect(decoded.band).toBeNull()
    })

    it('returns nextCursor: null on the last page', async () => {
      const { repo, queryRaw } = createRepo()
      queryRaw.mockResolvedValue([publishedRow('post-only', '2026-09-05T12:00:00.000Z')])

      const result = await repo.findPublishedFeedPosts({ limit: 5, mode: 'auto' })

      expect(result.posts.length).toBe(1)
      expect(result.nextCursor).toBeNull()
    })
  })

  describe('findAuthorPostStates', () => {
    it('returns only the caller own non-published rows, unpaginated', async () => {
      // These rows have no `published_at` to keyset on, so mixing them into the
      // public page would perturb its boundaries and consume the page limit.
      const { repo, lookbookPostFindMany } = createRepo()
      lookbookPostFindMany.mockResolvedValue([])

      await repo.findAuthorPostStates(viewerUserId)

      expect(lookbookPostFindMany).toHaveBeenCalledWith({
        where: {
          user_id: viewerUserId,
          OR: expect.any(Array) as unknown,
          status: {
            in: [
              'draft',
              'uploading',
              'pending_review',
              'flagged',
              'review_failed',
              'withdrawn',
              'consent_suspended',
            ],
          },
        },
        orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
        take: 50,
      })
    })
  })

  describe('findActiveChallenge', () => {
    it('prioritizes band-specific active challenge over unrestricted challenge', async () => {
      const { repo, communityChallengeFindFirst } = createRepo()
      const bandChallenge = {
        id: 'chal-band',
        climate_band: 'warm_dry',
        is_active: true,
      }
      communityChallengeFindFirst.mockResolvedValueOnce(bandChallenge)

      const result = await repo.findActiveChallenge('warm_dry')

      expect(communityChallengeFindFirst).toHaveBeenCalledTimes(1)
      const callArgs = (communityChallengeFindFirst.mock.calls[0]?.[0] ?? {}) as {
        where?: { is_active?: boolean; climate_band?: unknown }
      }
      expect(callArgs.where?.is_active).toBe(true)
      expect(callArgs.where?.climate_band).toBe('warm_dry')
      expect(result).toEqual(bandChallenge)
    })

    it('falls back to the unrestricted challenge when no band challenge matches', async () => {
      const { repo, communityChallengeFindFirst } = createRepo()
      const globalChallenge = { id: 'chal-global', climate_band: null, is_active: true }
      communityChallengeFindFirst
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(globalChallenge)

      const result = await repo.findActiveChallenge('cold_wet')

      expect(communityChallengeFindFirst).toHaveBeenCalledTimes(2)
      expect(result).toEqual(globalChallenge)
    })

    it('searches only the unrestricted challenge when targetBand is null', async () => {
      const { repo, communityChallengeFindFirst } = createRepo()
      communityChallengeFindFirst.mockResolvedValueOnce({
        id: 'chal-global',
        climate_band: null,
      })

      await repo.findActiveChallenge(null)

      expect(communityChallengeFindFirst).toHaveBeenCalledTimes(1)
      const callArgs = (communityChallengeFindFirst.mock.calls[0]?.[0] ?? {}) as {
        where?: { climate_band?: unknown }
      }
      expect(callArgs.where?.climate_band).toBeNull()
    })
  })
})
