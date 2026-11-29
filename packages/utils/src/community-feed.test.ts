// Learning path Step 72: Calm Community with an empty state.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-72-calm-community-with-an-empty-state
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-94-swipe-through-community-photos
import { describe, expect, it } from 'vitest'
import {
  appendedCommunityPhoto,
  communityFeedClimate,
  communityPhotoSwipeIntent,
  communityPhotoSwipeYields,
  isPublishedCommunityPhoto,
  mergeCommunityLooks,
  selectCommunityPhoto,
} from './community-feed'

describe('Community feed climate', () => {
  it('uses a resolved automatic band and an explicit band', () => {
    expect(communityFeedClimate('auto', 'cold_wet', true)).toBe('cold_wet')
    expect(communityFeedClimate('warm_dry', 'cold_wet', false)).toBe('warm_dry')
  })

  it('leaves an unresolved automatic, all-climates or absent mode unfiltered', () => {
    expect(communityFeedClimate('auto', 'cold_wet', false)).toBeNull()
    expect(communityFeedClimate('all', 'cold_wet', true)).toBeNull()
    expect(communityFeedClimate(null, 'cold_wet', true)).toBeNull()
  })
})

describe('Community feed ordering', () => {
  const near = { id: 'near', climateBand: 'cold_wet', rank: 1 } as const
  const other = { id: 'other', climateBand: 'warm_dry', rank: 2 } as const
  const copy = { id: 'near', climateBand: 'cold_wet' } as const
  const ordinary = { id: 'ordinary', climateBand: 'warm_dry' } as const

  it('keeps the first ranked copy and the ordinary order', () => {
    expect(
      mergeCommunityLooks([near, near, other], [ordinary, copy], null, null)
    ).toEqual([near, other, ordinary])
    expect(mergeCommunityLooks([], [], null, null)).toEqual([])
  })

  it('uses the ordinary response and allows an explicitly targeted ranked look', () => {
    expect(
      mergeCommunityLooks([near, other], [ordinary, copy], 'cold_wet', null)
    ).toEqual([near, ordinary])
    expect(
      mergeCommunityLooks([near, other], [ordinary, copy], 'cold_wet', other.id)
    ).toEqual([near, other, ordinary])
  })
})

describe('Community photo publication eligibility', () => {
  const publishedAt = '2026-09-05T12:00:00.000Z'

  it.each([
    ['published', publishedAt, true],
    ['published', null, false],
    ['pending_review', publishedAt, false],
    ['flagged', publishedAt, false],
    ['withdrawn', publishedAt, false],
  ] as const)(
    'accepts status %s and publication time %s as eligible=%s',
    (status, time, eligible) => {
      expect(isPublishedCommunityPhoto({ status, publishedAt: time })).toBe(eligible)
    }
  )
})

describe('Community photo selection', () => {
  const first = { id: 'first' }
  const active = { id: 'active' }
  const next = { id: 'next' }
  const last = { id: 'last' }
  const added = { id: 'added' }
  const previous = [first, active, next, last]

  it('retains the active ID when the feed is reordered and extended', () => {
    expect(selectCommunityPhoto([last, added, active, first], active.id, previous)).toBe(
      active.id
    )
  })

  it('takes an old-order successor, predecessor, or first eligible row after removal', () => {
    expect(selectCommunityPhoto([last, added, next, first], active.id, previous)).toBe(
      next.id
    )
    expect(selectCommunityPhoto([added, first], active.id, previous)).toBe(first.id)
    expect(selectCommunityPhoto([added], active.id, previous)).toBe(added.id)
    expect(selectCommunityPhoto([], active.id, previous)).toBeNull()
  })

  it('advances only to a new row after the anchor of an accepted page', () => {
    const loaded = [first, active]
    expect(appendedCommunityPhoto(loaded, [first, active], active.id)).toBeNull()
    expect(appendedCommunityPhoto(loaded, [first, active, first, added], active.id)).toBe(
      added.id
    )
    expect(appendedCommunityPhoto(loaded, [added, active, first], active.id)).toBeNull()
    expect(appendedCommunityPhoto(loaded, [first, added], active.id)).toBeNull()
  })
})

describe('Community photo swipe direction', () => {
  it('recognizes both horizontal directions at the intent threshold', () => {
    expect(communityPhotoSwipeIntent(-48, 24)).toBe('next')
    expect(communityPhotoSwipeIntent(48, -24)).toBe('previous')
    expect(communityPhotoSwipeIntent(-47, 0)).toBeNull()
  })

  it('hands vertical and diagonal motion back to the scrolling container', () => {
    expect(communityPhotoSwipeIntent(-80, 41)).toBeNull()
    expect(communityPhotoSwipeYields(-80, 41)).toBe(true)
    expect(communityPhotoSwipeYields(0, -50)).toBe(true)
    expect(communityPhotoSwipeYields(-80, 39)).toBe(false)
    expect(communityPhotoSwipeYields(1, 9)).toBe(false)
  })
})
