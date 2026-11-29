import { Platform } from 'react-native'
import {
  parsePlannerLooksPerDay,
  plannerLooksPreferenceKey,
  type PlannerLooksPerDay,
} from '@couture/utils'

export type PlannerLooksPreference = {
  count: PlannerLooksPerDay
  save?: (count: PlannerLooksPerDay) => void
}

export async function loadPlannerLooksPreference(
  owner: string | null
): Promise<PlannerLooksPreference> {
  if (!owner) return { count: 1 }

  try {
    const key = plannerLooksPreferenceKey(owner)
    if (Platform.OS === 'web') {
      const storage = globalThis.localStorage
      return {
        count: parsePlannerLooksPerDay(storage.getItem(key)),
        save: (count) => storage.setItem(key, String(count)),
      }
    }

    const { File, Paths } = await import('expo-file-system')
    const file = new File(Paths.document, `${key}.txt`)
    return {
      count: parsePlannerLooksPerDay(
        file.exists && file.size === 1 ? file.textSync() : null
      ),
      save: (count) => file.write(String(count)),
    }
  } catch {
    return { count: 1 }
  }
}
