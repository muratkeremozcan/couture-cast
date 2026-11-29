const SCENARIO_ORDER = ['morning', 'midday', 'evening'] as const

export const PLANNER_LOOKS_PER_DAY_OPTIONS = [1, 2, 3] as const
export type PlannerLooksPerDay = (typeof PLANNER_LOOKS_PER_DAY_OPTIONS)[number]

export function plannerLooksPreferenceKey(owner: string): string {
  return `couturecast.planner-looks-per-day.v1.${encodeURIComponent(owner)}`
}

export function parsePlannerLooksPerDay(value: string | null): PlannerLooksPerDay {
  return PLANNER_LOOKS_PER_DAY_OPTIONS.find((count) => String(count) === value) ?? 1
}

export function visiblePlannerOutfits<T extends { scenario: string }>(
  outfits: readonly T[],
  count: PlannerLooksPerDay
): T[] {
  return SCENARIO_ORDER.slice(0, count)
    .map((scenario) => outfits.find((outfit) => outfit.scenario === scenario))
    .filter((outfit) => outfit !== undefined)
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
  count: PlannerLooksPerDay
): boolean {
  const changed = SCENARIO_ORDER.map(
    (scenario) =>
      selectionKey(before.find((outfit) => outfit.scenario === scenario)) !==
      selectionKey(after.find((outfit) => outfit.scenario === scenario))
  )
  return changed.slice(count).some(Boolean) && !changed.slice(0, count).some(Boolean)
}
