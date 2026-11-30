import { formatLocalizedList } from './accessibility'

export const PLANNER_TIME_SLOTS = ['morning', 'midday', 'evening'] as const
export type PlannerTimeSlot = (typeof PLANNER_TIME_SLOTS)[number]
export type PlannerTimeSlots = readonly [PlannerTimeSlot, ...PlannerTimeSlot[]]

export const DEFAULT_PLANNER_TIME_SLOTS = ['morning'] as const

export function plannerTimeSlotsPreferenceKey(owner: string): string {
  return `couturecast.planner-time-slots.v2.${encodeURIComponent(owner)}`
}

export function plannerLooksPreferenceKey(owner: string): string {
  return `couturecast.planner-looks-per-day.v1.${encodeURIComponent(owner)}`
}

export function parsePlannerTimeSlots(
  value: string | null,
  legacyValue?: string | null
): PlannerTimeSlots {
  if (value === null) {
    if (legacyValue === '3') return PLANNER_TIME_SLOTS
    if (legacyValue === '2') return ['morning', 'midday']
    return DEFAULT_PLANNER_TIME_SLOTS
  }

  const stored = value.split(',')
  const [first, ...rest] = PLANNER_TIME_SLOTS.filter((slot) => stored.includes(slot))
  return first && 1 + rest.length === stored.length
    ? [first, ...rest]
    : DEFAULT_PLANNER_TIME_SLOTS
}

export function serializePlannerTimeSlots(slots: PlannerTimeSlots): string {
  return PLANNER_TIME_SLOTS.filter((slot) => slots.includes(slot)).join(',')
}

export function togglePlannerTimeSlot(
  slots: PlannerTimeSlots,
  slot: PlannerTimeSlot
): PlannerTimeSlots {
  const [first, ...rest] = PLANNER_TIME_SLOTS.filter((candidate) =>
    candidate === slot ? !slots.includes(candidate) : slots.includes(candidate)
  )
  return first ? [first, ...rest] : slots
}

export function visiblePlannerOutfits<T extends { scenario: string }>(
  outfits: readonly T[],
  slots: PlannerTimeSlots
): T[] {
  return PLANNER_TIME_SLOTS.filter((scenario) => slots.includes(scenario))
    .map((scenario) => outfits.find((outfit) => outfit.scenario === scenario))
    .filter((outfit) => outfit !== undefined)
}

export function plannerTimesUnavailableAnnouncement(
  days: Iterable<{ dayLabel: string; outfits: readonly unknown[] }>,
  message: string,
  locale: string
): string {
  const labels = Array.from(days)
    .filter(({ outfits }) => outfits.length === 0)
    .map(({ dayLabel }) => dayLabel)
  return labels.length > 0 ? `${formatLocalizedList(labels, locale)}. ${message}` : ''
}

type PlannerOutfitSelection = {
  scenario: string
  capsuleId?: string | null | undefined
  garmentIds: readonly string[]
}

function selectionKey(outfit: PlannerOutfitSelection | undefined): string | null {
  return outfit
    ? JSON.stringify([outfit.capsuleId ?? null, [...outfit.garmentIds].sort()])
    : null
}

export function reshuffleChangedOnlyHiddenLooks(
  before: readonly PlannerOutfitSelection[],
  after: readonly PlannerOutfitSelection[],
  slots: PlannerTimeSlots
): boolean {
  const changed = PLANNER_TIME_SLOTS.filter(
    (scenario) =>
      selectionKey(before.find((outfit) => outfit.scenario === scenario)) !==
      selectionKey(after.find((outfit) => outfit.scenario === scenario))
  )
  return changed.length > 0 && changed.every((scenario) => !slots.includes(scenario))
}
