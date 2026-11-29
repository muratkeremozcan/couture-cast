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
