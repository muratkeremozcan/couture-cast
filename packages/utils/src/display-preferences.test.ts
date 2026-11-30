import { describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_DISPLAY_PREFERENCES,
  formatDisplayTemperature,
  formatWeatherTemperatureText,
  isWeatherObservationStale,
  resolveDisplayPreferences,
  subscribeWeatherObservationAge,
} from './display-preferences'
import { buildDesignTokenCssRules } from './design-tokens'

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
    expect(
      isWeatherObservationStale(
        { fetchedAt: fresh, providerUpdatedAt: '2026-11-30T16:00:00Z' },
        now
      )
    ).toBe(true)
  })

  it('converts temperature tokens in server copy without changing other values', () => {
    const text = '61°F now, -4°F tonight, 50% chance of rain.'
    expect(formatWeatherTemperatureText(text)).toBe(text)
    expect(formatWeatherTemperatureText(text, 'C')).toBe(
      '16°C now, -20°C tonight, 50% chance of rain.'
    )
    expect(formatWeatherTemperatureText('29°C today', 'F')).toBe('84°F today')
  })

  it('publishes the stale transition once while the same observation is open', () => {
    vi.useFakeTimers()
    try {
      const issuedAt = '2026-11-30T15:00:00Z'
      vi.setSystemTime(new Date(issuedAt))
      const weather = { fetchedAt: issuedAt, providerUpdatedAt: issuedAt }
      const changed = vi.fn()
      const unsubscribed = vi.fn()
      const unsubscribe = subscribeWeatherObservationAge(weather, changed)
      subscribeWeatherObservationAge(weather, unsubscribed)()
      vi.advanceTimersByTime(60 * 60_000)
      expect(changed).not.toHaveBeenCalled()
      vi.advanceTimersByTime(1)
      expect(isWeatherObservationStale(weather)).toBe(true)
      expect(changed).toHaveBeenCalledOnce()
      expect(unsubscribed).not.toHaveBeenCalled()
      unsubscribe()
    } finally {
      vi.useRealTimers()
    }
  })

  it('emits forced appearance rules for the root and premium palettes', () => {
    const rules = buildDesignTokenCssRules()
    for (const scheme of ['light', 'dark'] as const) {
      const selector = `:root[data-appearance='${scheme}']`
      expect(rules[selector]).toMatchObject({ 'color-scheme': scheme })
      expect(Object.keys(rules)).toContain(
        `${selector}[data-theme='jewel_radiance'], ${selector} [data-theme='jewel_radiance']`
      )
    }
  })
})
