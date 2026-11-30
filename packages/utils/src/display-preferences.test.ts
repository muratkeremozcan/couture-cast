import { describe, expect, it } from 'vitest'
import {
  DEFAULT_DISPLAY_PREFERENCES,
  formatDisplayTemperature,
  isWeatherObservationStale,
  resolveDisplayPreferences,
} from './display-preferences'

describe('display preferences', () => {
  it('uses the locale default until a stored choice overrides it', () => {
    expect(resolveDisplayPreferences({ locale: 'de-DE' })).toEqual(
      DEFAULT_DISPLAY_PREFERENCES
    )
    expect(
      resolveDisplayPreferences({ appearance: 'bad', temperatureUnit: 'F' })
    ).toEqual({
      appearance: 'system',
      temperatureUnit: 'F',
    })
    expect(formatDisplayTemperature(16, 'en-US')).toBe('61°F')
    expect(formatDisplayTemperature(16, 'en-US', 'C')).toBe('16°C')
    expect(formatDisplayTemperature(29, 'de-DE', 'F')).toBe('84°F')
  })

  it('checks both provider observation and snapshot ingestion age', () => {
    const now = Date.parse('2026-11-30T15:00:00Z')
    const fresh = '2026-11-30T14:10:00Z'
    const stale = '2026-11-30T13:10:00Z'
    expect(
      isWeatherObservationStale({ fetchedAt: fresh, providerUpdatedAt: fresh }, now)
    ).toBe(false)
    expect(
      isWeatherObservationStale({ fetchedAt: fresh, providerUpdatedAt: stale }, now)
    ).toBe(true)
    expect(
      isWeatherObservationStale({ fetchedAt: stale, providerUpdatedAt: fresh }, now)
    ).toBe(true)
  })
})
