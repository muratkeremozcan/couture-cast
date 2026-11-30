import { useSyncExternalStore } from 'react'
import { useColorScheme } from 'react-native'
import {
  DEFAULT_DISPLAY_PREFERENCES,
  resolveDisplayPreferences,
  type DisplayPreferences,
} from '@couture/utils'
import { getSavedSettings, saveSettings } from './settings-storage'

let value = DEFAULT_DISPLAY_PREFERENCES
let initialRead: Promise<void> | undefined
const listeners = new Set<() => void>()

function publish(next: DisplayPreferences) {
  if (
    next.appearance === value.appearance &&
    next.temperatureUnit === value.temperatureUnit
  )
    return
  value = next
  for (const listener of listeners) listener()
}

export function loadNativeDisplayPreferences(): Promise<void> {
  initialRead ??= getSavedSettings().then((settings) =>
    publish(resolveDisplayPreferences(settings))
  )
  return initialRead
}

export function currentNativeDisplayPreferences(): DisplayPreferences {
  return value
}

export async function updateNativeDisplayPreferences(
  changes: Partial<DisplayPreferences>
) {
  await loadNativeDisplayPreferences()
  const saved = await saveSettings(changes)
  if (saved) publish({ ...value, ...changes })
  return saved
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useNativeDisplayPreferences(): DisplayPreferences {
  return useSyncExternalStore(
    subscribe,
    currentNativeDisplayPreferences,
    () => DEFAULT_DISPLAY_PREFERENCES
  )
}

export function useAppColorScheme(): 'light' | 'dark' {
  const system = useColorScheme()
  const { appearance } = useNativeDisplayPreferences()
  return appearance === 'system' ? (system === 'dark' ? 'dark' : 'light') : appearance
}
