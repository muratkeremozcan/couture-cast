import { Platform } from 'react-native'
import { resolveDisplayPreferences, type DisplayPreferences } from '@couture/utils'
import {
  supportedLocaleSchema,
  type SupportedLocale,
} from '@couture/api-client/contracts/http'

const settingsFile = 'couture-cast-settings.json'

export type SettingsData = Partial<DisplayPreferences> & {
  locale: SupportedLocale | null
  localeSyncPending: boolean
}

const defaultSettings: SettingsData = {
  locale: null,
  localeSyncPending: false,
}

function loadNativeFileSystem() {
  // The literal import lets Metro bundle the SDK 54 legacy module while keeping it out of web runs.
  return import('expo-file-system/legacy')
}

async function readStoredSettings(): Promise<string | null> {
  try {
    if (Platform.OS === 'web') {
      return globalThis.localStorage?.getItem(settingsFile) ?? null
    }

    const fileSystem = await loadNativeFileSystem()
    if (!fileSystem.documentDirectory) {
      return null
    }

    const fileUri = `${fileSystem.documentDirectory}${settingsFile}`
    const info = await fileSystem.getInfoAsync(fileUri)
    return info.exists ? await fileSystem.readAsStringAsync(fileUri) : null
  } catch {
    return null
  }
}

async function writeStoredSettings(value: string): Promise<boolean> {
  try {
    if (Platform.OS === 'web') {
      const storage = globalThis.localStorage
      if (!storage) {
        return false
      }
      storage.setItem(settingsFile, value)
      return true
    }

    const fileSystem = await loadNativeFileSystem()
    if (!fileSystem.documentDirectory) {
      return false
    }

    const fileUri = `${fileSystem.documentDirectory}${settingsFile}`
    await fileSystem.writeAsStringAsync(fileUri, value)
    return true
  } catch {
    return false
  }
}

export async function getSavedSettings(): Promise<SettingsData> {
  const value = await readStoredSettings()
  if (!value) {
    return defaultSettings
  }
  try {
    const parsed = JSON.parse(value) as Partial<SettingsData>
    const localeResult = supportedLocaleSchema.safeParse(parsed.locale)
    const display = resolveDisplayPreferences(parsed)
    return {
      ...(parsed.appearance !== undefined && { appearance: display.appearance }),
      ...(parsed.temperatureUnit !== undefined && {
        temperatureUnit: display.temperatureUnit,
      }),
      locale: localeResult.success ? localeResult.data : defaultSettings.locale,
      localeSyncPending:
        typeof parsed.localeSyncPending === 'boolean'
          ? parsed.localeSyncPending
          : defaultSettings.localeSyncPending,
    }
  } catch {
    return defaultSettings
  }
}

// Locale synchronization and display preferences may write the same document concurrently.
let pendingWrite = Promise.resolve(true)

export function saveSettings(settings: Partial<SettingsData>): Promise<boolean> {
  pendingWrite = pendingWrite.then(async () => {
    const current = await getSavedSettings()
    return writeStoredSettings(JSON.stringify({ ...current, ...settings }))
  })
  return pendingWrite
}
