// Learning path Step 92: Looks per day.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-92-looks-per-day
import { describe, expect, it } from 'vitest'
import {
  parsePlannerLooksPerDay,
  plannerLooksPreferenceKey,
  reshuffleChangedOnlyHiddenLooks,
  visiblePlannerOutfits,
} from './planner-looks-preference.js'

describe('Planner looks-per-day preference', () => {
  it('encodes the owner as a single storage key segment without collapsing distinct IDs', () => {
    expect(plannerLooksPreferenceKey('member/.. |a')).toBe(
      'couturecast.planner-looks-per-day.v1.member%2F..%20%7Ca'
    )
    expect(plannerLooksPreferenceKey('member%2F.. |a')).toBe(
      'couturecast.planner-looks-per-day.v1.member%252F..%20%7Ca'
    )
  })

  it.each([
    ['1', 1],
    ['2', 2],
    ['3', 3],
    [null, 1],
    ['', 1],
    ['0', 1],
    ['4', 1],
    [' 2', 1],
    ['invalid', 1],
  ])('reads %j as %i looks', (stored, expected) => {
    expect(parsePlannerLooksPerDay(stored)).toBe(expected)
  })

  it('projects the requested scenarios in display order, preserving the original outfits', () => {
    const morning = { id: 'm', scenario: 'morning' }
    const midday = { id: 'd', scenario: 'midday' }
    const evening = { id: 'e', scenario: 'evening' }
    const outfits = Object.freeze([evening, midday, morning])

    expect(visiblePlannerOutfits(outfits, 1)).toEqual([morning])
    expect(visiblePlannerOutfits(outfits, 2)).toEqual([morning, midday])
    const expanded = visiblePlannerOutfits(outfits, 3)
    expect(expanded).toEqual([morning, midday, evening])
    expect(expanded[2]).toBe(evening)
    expect(outfits).toEqual([evening, midday, morning])
    expect(visiblePlannerOutfits([morning, evening], 3)).toEqual([morning, evening])
    expect(visiblePlannerOutfits([], 3)).toEqual([])
  })

  it('recognizes hidden garment and capsule changes relative to the visible count', () => {
    const morning = { scenario: 'morning', capsuleId: null, garmentIds: ['a', 'b'] }
    const midday = { scenario: 'midday', capsuleId: 'old', garmentIds: ['c'] }
    const evening = { scenario: 'evening', capsuleId: null, garmentIds: ['d'] }
    const before = [morning, midday, evening]
    const eveningChanged = [morning, midday, { ...evening, garmentIds: ['e'] }]
    const middayChanged = [morning, { ...midday, capsuleId: 'new' }, evening]

    expect(reshuffleChangedOnlyHiddenLooks(before, eveningChanged, 1)).toBe(true)
    expect(reshuffleChangedOnlyHiddenLooks(before, eveningChanged, 2)).toBe(true)
    expect(reshuffleChangedOnlyHiddenLooks(before, eveningChanged, 3)).toBe(false)
    expect(reshuffleChangedOnlyHiddenLooks(before, middayChanged, 1)).toBe(true)
    expect(reshuffleChangedOnlyHiddenLooks(before, middayChanged, 2)).toBe(false)
    const bothChanged = [
      { ...morning, garmentIds: ['b', 'f'] },
      ...eveningChanged.slice(1),
    ]
    expect(reshuffleChangedOnlyHiddenLooks(before, bothChanged, 1)).toBe(false)
    const reordered = [evening, { ...morning, garmentIds: ['b', 'a'] }, midday]
    expect(reshuffleChangedOnlyHiddenLooks(before, reordered, 1)).toBe(false)
    expect(reshuffleChangedOnlyHiddenLooks([morning], [morning], 1)).toBe(false)
  })
})
