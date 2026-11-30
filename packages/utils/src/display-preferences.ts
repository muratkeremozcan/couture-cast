export const APPEARANCE_OPTIONS = ['system', 'light', 'dark'] as const
export const TEMPERATURE_OPTIONS = ['automatic', 'C', 'F'] as const

export type AppearancePreference = (typeof APPEARANCE_OPTIONS)[number]
export type TemperaturePreference = (typeof TEMPERATURE_OPTIONS)[number]

export interface DisplayPreferences {
  appearance: AppearancePreference
  temperatureUnit: TemperaturePreference
}

export const DEFAULT_DISPLAY_PREFERENCES: DisplayPreferences = {
  appearance: 'system',
  temperatureUnit: 'automatic',
}

export function resolveDisplayPreferences(value: unknown): DisplayPreferences {
  if (!value || typeof value !== 'object') return DEFAULT_DISPLAY_PREFERENCES
  const appearance = 'appearance' in value ? value.appearance : undefined
  const unit = 'temperatureUnit' in value ? value.temperatureUnit : undefined
  return {
    appearance: appearance === 'dark' || appearance === 'light' ? appearance : 'system',
    temperatureUnit: unit === 'C' || unit === 'F' ? unit : 'automatic',
  }
}

export function temperatureUnitForLocale(
  locale: string,
  preference: TemperaturePreference = 'automatic'
): 'C' | 'F' {
  return preference === 'automatic' ? (locale === 'en-US' ? 'F' : 'C') : preference
}

export function formatDisplayTemperature(
  celsius: number,
  locale: string,
  preference?: TemperaturePreference
): string {
  const unit = temperatureUnitForLocale(locale, preference)
  return `${Math.round(unit === 'F' ? (celsius * 9) / 5 + 32 : celsius)}°${unit}`
}

/** Sensor age can exceed snapshot age when the provider repeats an older observation. */
export function isWeatherObservationStale(
  weather: { providerUpdatedAt: string; fetchedAt: string },
  now = Date.now()
): boolean {
  const observation = Math.min(
    Date.parse(weather.providerUpdatedAt),
    Date.parse(weather.fetchedAt)
  )
  return !Number.isFinite(observation) || now - observation > 60 * 60_000
}
