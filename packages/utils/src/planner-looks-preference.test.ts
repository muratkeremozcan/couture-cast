// Learning path Step 97: Choose which times of day Plan shows.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-97-choose-which-times-of-day-plan-shows
// Learning path Step 92: Looks per day.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-92-looks-per-day
import { describe, expect, it } from 'vitest'
import {
  DEFAULT_PLANNER_TIME_SLOTS,
  parsePlannerTimeSlots,
  plannerLooksPreferenceKey,
  plannerTimesUnavailableAnnouncement,
  plannerTimeSlotsPreferenceKey,
  reshuffleChangedOnlyHiddenLooks,
  serializePlannerTimeSlots,
  togglePlannerTimeSlot,
  visiblePlannerOutfits,
  type PlannerTimeSlots,
} from './planner-looks-preference.js'

const morning = { scenario: 'morning', capsuleId: null, garmentIds: ['a', 'b'] } as const
const midday = { scenario: 'midday', capsuleId: 'old', garmentIds: ['c'] } as const
const evening = { scenario: 'evening', capsuleId: null, garmentIds: ['d'] } as const
const outfits = Object.freeze([evening, midday, morning])

describe('Planner time-of-day preference', () => {
  it('keeps the legacy key and encodes distinct owner IDs in the new key', () => {
    expect(plannerLooksPreferenceKey('member/.. |a')).toBe(
      'couturecast.planner-looks-per-day.v1.member%2F..%20%7Ca'
    )
    expect(plannerTimeSlotsPreferenceKey('member/.. |a')).toBe(
      'couturecast.planner-time-slots.v2.member%2F..%20%7Ca'
    )
    expect(plannerTimeSlotsPreferenceKey('member%2F.. |a')).toBe(
      'couturecast.planner-time-slots.v2.member%252F..%20%7Ca'
    )
  })

  it.each([
    { selected: [morning], stored: 'morning' },
    { selected: [midday], stored: 'midday' },
    { selected: [evening], stored: 'evening' },
    { selected: [morning, midday], stored: 'morning,midday' },
    { selected: [morning, evening], stored: 'morning,evening' },
    { selected: [midday, evening], stored: 'midday,evening' },
    { selected: [morning, midday, evening], stored: 'morning,midday,evening' },
  ])('round-trips and projects $stored', ({ selected, stored }) => {
    const slots = parsePlannerTimeSlots(stored)
    expect(slots).toEqual(selected.map(({ scenario }) => scenario))
    expect(serializePlannerTimeSlots(slots)).toBe(stored)
    const projected = visiblePlannerOutfits(outfits, slots)
    expect(projected).toEqual(selected)
    expect(projected[0]).toBe(selected[0])
    expect(outfits).toEqual([evening, midday, morning])
  })

  it.each([
    ['1', ['morning']],
    ['2', ['morning', 'midday']],
    ['3', ['morning', 'midday', 'evening']],
    ['4', ['morning']],
    [' 2', ['morning']],
    [null, ['morning']],
  ])('reads legacy %j when the current value is absent', (legacy, slots) => {
    expect(parsePlannerTimeSlots(null, legacy)).toEqual(slots)
  })

  it.each(['', '3', 'morning,unknown', 'evening,evening'])(
    'defaults malformed current data %j to Morning despite a valid legacy value',
    (current) => {
      expect(parsePlannerTimeSlots(current, '3')).toEqual(DEFAULT_PLANNER_TIME_SLOTS)
    }
  )

  it('prefers current data, keeps chronological order, and guards the final choice', () => {
    expect(parsePlannerTimeSlots('evening', '3')).toEqual(['evening'])
    const eveningOnly = ['evening'] as const
    expect(togglePlannerTimeSlot(eveningOnly, 'evening')).toEqual(eveningOnly)
    const morningAndEvening = togglePlannerTimeSlot(eveningOnly, 'morning')
    expect(morningAndEvening).toEqual(['morning', 'evening'])
    expect(togglePlannerTimeSlot(morningAndEvening, 'evening')).toEqual(['morning'])
    expect(visiblePlannerOutfits([midday], morningAndEvening)).toEqual([])
    expect(visiblePlannerOutfits([evening], morningAndEvening)).toEqual([evening])
  })

  it('announces only the days without selected outfits using the current locale', () => {
    const message = 'Aucune tenue disponible.'
    const populated = { dayLabel: 'mardi', outfits: [morning] }
    expect(plannerTimesUnavailableAnnouncement([populated], message, 'fr-FR')).toBe('')
    expect(
      plannerTimesUnavailableAnnouncement(
        [
          { dayLabel: 'lundi', outfits: [] },
          populated,
          { dayLabel: 'mercredi', outfits: [] },
        ],
        message,
        'fr-FR'
      )
    ).toBe('lundi et mercredi. Aucune tenue disponible.')
  })

  it('recognizes hidden garment and capsule changes by exact scenario membership', () => {
    const before = [morning, midday, evening]
    const morningEvening: PlannerTimeSlots = ['morning', 'evening']
    const eveningChanged = [morning, midday, { ...evening, garmentIds: ['e'] }]
    const middayChanged = [morning, { ...midday, capsuleId: 'new' }, evening]
    expect(reshuffleChangedOnlyHiddenLooks(before, eveningChanged, ['morning'])).toBe(
      true
    )
    expect(reshuffleChangedOnlyHiddenLooks(before, eveningChanged, morningEvening)).toBe(
      false
    )
    expect(reshuffleChangedOnlyHiddenLooks(before, middayChanged, morningEvening)).toBe(
      true
    )
    expect(
      reshuffleChangedOnlyHiddenLooks(before, [morning, evening], morningEvening)
    ).toBe(true)
    expect(
      reshuffleChangedOnlyHiddenLooks(before, [morning, midday], morningEvening)
    ).toBe(false)
    const bothChanged = [morning, middayChanged[1]!, eveningChanged[2]!]
    expect(reshuffleChangedOnlyHiddenLooks(before, bothChanged, morningEvening)).toBe(
      false
    )
    const reordered = [evening, { ...morning, garmentIds: ['b', 'a'] }, midday]
    expect(reshuffleChangedOnlyHiddenLooks(before, reordered, morningEvening)).toBe(false)
  })
})
