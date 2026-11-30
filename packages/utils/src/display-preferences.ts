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
  return `${roundTemperatureInUnit(celsius, unit)}°${unit}`
}

function roundTemperatureInUnit(celsius: number, unit: 'C' | 'F'): number {
  return Math.round(unit === 'F' ? (celsius * 9) / 5 + 32 : celsius)
}

/** Ritual and Plan return localized prose with temperatures already rounded. */
export function formatWeatherTemperatureText(
  text: string,
  preference: TemperaturePreference = 'automatic'
): string {
  if (preference === 'automatic') return text
  return text.replace(
    /(-?\d+(?:[.,]\d+)?)([ \u00a0\u202f]?)°([CF])\b/g,
    (token, raw: string, spacing: string, sourceUnit: string) => {
      if (sourceUnit === preference) return token
      const value = Number(raw.replace(',', '.'))
      const celsius = sourceUnit === 'F' ? ((value - 32) * 5) / 9 : value
      return `${roundTemperatureInUnit(celsius, preference)}${spacing}°${preference}`
    }
  )
}

type WeatherObservation = { providerUpdatedAt: string; fetchedAt: string }
const WEATHER_STALE_AFTER_MS = 60 * 60_000
const WEATHER_CLOCK_SKEW_MS = 5 * 60_000

export function isPlausibleWeatherTime(time: number, now: number): boolean {
  return Number.isFinite(time) && time <= now + WEATHER_CLOCK_SKEW_MS
}

function observationTime(weather: WeatherObservation, now: number): number {
  const providerTime = Date.parse(weather.providerUpdatedAt)
  const fetchedTime = Date.parse(weather.fetchedAt)
  return isPlausibleWeatherTime(providerTime, now) &&
    isPlausibleWeatherTime(fetchedTime, now)
    ? Math.min(providerTime, fetchedTime)
    : Number.NEGATIVE_INFINITY
}

/** Sensor age can exceed snapshot age when the provider repeats an older observation. */
export function isWeatherObservationStale(
  weather: WeatherObservation,
  now = Date.now()
): boolean {
  return now - observationTime(weather, now) > WEATHER_STALE_AFTER_MS
}

export function subscribeWeatherObservationAge(
  weather: WeatherObservation,
  onStale: () => void
): () => void {
  const now = Date.now()
  const deadline = observationTime(weather, now) + WEATHER_STALE_AFTER_MS + 1
  let timer: ReturnType<typeof setTimeout> | undefined
  function check() {
    const delay = deadline - Date.now()
    if (delay > 0) timer = setTimeout(check, Math.min(delay, 2_147_483_647))
    else onStale()
  }
  if (deadline > now) check()
  return () => clearTimeout(timer)
}
