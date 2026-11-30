import { Platform } from 'react-native'
import {
  DEFAULT_PLANNER_TIME_SLOTS,
  PLANNER_TIME_SLOTS,
  parsePlannerTimeSlots,
  plannerLooksPreferenceKey,
  plannerTimeSlotsPreferenceKey,
  serializePlannerTimeSlots,
  type PlannerTimeSlots,
} from '@couture/utils'

export type PlannerTimeSlotsPreference = {
  slots: PlannerTimeSlots
  save?: (slots: PlannerTimeSlots) => void
}

const MAX_SELECTION_BYTES = serializePlannerTimeSlots(PLANNER_TIME_SLOTS).length

export async function loadPlannerTimeSlotsPreference(
  owner: string | null
): Promise<PlannerTimeSlotsPreference> {
  if (!owner) return { slots: DEFAULT_PLANNER_TIME_SLOTS }

  try {
    const key = plannerTimeSlotsPreferenceKey(owner)
    const legacyKey = plannerLooksPreferenceKey(owner)
    if (Platform.OS === 'web') {
      const storage = globalThis.localStorage
      const value = storage.getItem(key)
      return {
        slots: parsePlannerTimeSlots(
          value,
          value === null ? storage.getItem(legacyKey) : null
        ),
        save: (slots) => storage.setItem(key, serializePlannerTimeSlots(slots)),
      }
    }

    const { File, Paths } = await import('expo-file-system')
    const file = new File(Paths.document, `${key}.txt`)
    let value: string | null = null
    let legacyValue: string | null = null
    if (file.exists) {
      value = file.size <= MAX_SELECTION_BYTES ? file.textSync() : ''
    } else {
      const legacyFile = new File(Paths.document, `${legacyKey}.txt`)
      if (legacyFile.exists && legacyFile.size === 1) legacyValue = legacyFile.textSync()
    }
    return {
      slots: parsePlannerTimeSlots(value, legacyValue),
      save: (slots) => file.write(serializePlannerTimeSlots(slots)),
    }
  } catch {
    return { slots: DEFAULT_PLANNER_TIME_SLOTS }
  }
}
