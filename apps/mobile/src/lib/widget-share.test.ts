// Learning path Step 23: Home and lock-screen widgets.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-23-home-and-lock-screen-widgets
// Learning path Step 24: watchOS glance companion app and complications.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-24-watchos-glance-companion-app-and-complications
// Learning path Step 119: Expo SDK 56 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-119-expo-sdk-56-upgrade
import { AppOwnership } from 'expo-constants'
import { NativeModules } from 'react-native'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RitualResponse } from '@couture/api-client/contracts/http'
import { mockRitualResponse } from '../test-utils/msw/handlers'
import {
  connectWatch,
  createWidgetData,
  getScenarioForInstant,
  resolveWidgetScenario,
  shareWidgetData,
  widgetPublicationTarget,
} from './widget-share'

function cloneRitual(): RitualResponse {
  return JSON.parse(JSON.stringify(mockRitualResponse)) as RitualResponse
}

describe('watch connection', () => {
  afterEach(() => {
    Reflect.deleteProperty(NativeModules, 'WidgetSharedModule')
  })

  it('tells the iPhone module that the saved outfit is the current member’s', () => {
    const native = { setWidgetData: vi.fn(), connectWatch: vi.fn() }
    NativeModules.WidgetSharedModule = native
    connectWatch()
    expect(native.connectWatch).toHaveBeenCalledOnce()
    expect(native.setWidgetData).not.toHaveBeenCalled()
  })

  it('does nothing where the module has no watch, or is missing', () => {
    expect(connectWatch).not.toThrow()
    NativeModules.WidgetSharedModule = { setWidgetData: vi.fn() }
    expect(connectWatch).not.toThrow()
  })
})

describe('widget share serialization', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
    localStorage.clear()
  })

  it('serializes the complete localized payload with its source cache timestamp', async () => {
    const now = Date.parse('2026-07-24T17:30:00.000Z')
    const lastUpdated = now - 20 * 60 * 1000
    vi.setSystemTime(now)
    const ritual = cloneRitual()
    ritual.data.weather.timezone = 'America/Los_Angeles'
    ritual.data.weather.current.condition = 'clear'
    ritual.data.weather.hourly[0]!.forecastAt = '2026-07-24T18:00:00.000Z'
    ritual.data.weather.hourly[0]!.condition = 'rain'
    ritual.data.weather.hourly[0]!.precipitationProbability = 0.72

    await shareWidgetData(ritual, 'tr-TR', lastUpdated)

    const stored = localStorage.getItem('OutfitWidgetData')
    expect(stored).not.toBeNull()
    const parsed = JSON.parse(stored!) as Record<string, string>
    expect(parsed).toMatchObject({
      locale: 'tr-TR',
      currentConditionText: 'Açık',
      nowLabel: 'ŞİMDİ',
      nextHourLabel: 'SONRAKİ SAAT',
      staleLabel: 'Güncel değil',
      nextHourIcon: 'rain',
      nextConditionText: 'Yağmurlu',
      lastUpdated: new Date(lastUpdated).toISOString(),
    })
    expect(parsed.currentTemp).toContain('°C')
    expect(parsed.nextHourTime).toBe('11:00')
    expect(parsed.nextHourPrecipitation).toContain('72')
  })

  it('selects the next future forecast after sorting and uses the location timezone', () => {
    const now = Date.parse('2026-07-24T17:30:00.000Z')
    const ritual = cloneRitual()
    ritual.data.weather.timezone = 'America/Los_Angeles'
    ritual.data.weather.hourly[0]!.forecastAt = '2026-07-24T19:00:00.000Z'
    ritual.data.weather.hourly[0]!.temperature = 30
    ritual.data.weather.hourly[1]!.forecastAt = '2026-07-24T18:00:00.000Z'
    ritual.data.weather.hourly[1]!.temperature = 24

    const widgetData = createWidgetData(ritual, 'en-US', now, now)

    expect(widgetData.nextHourTime).toBe('11:00 AM')
    expect(widgetData.nextHourTemp).toContain('75°F')
    expect(widgetData.nowOutfitSummary).toBe(
      'Mild morning with gentle winds. Trench coat recommended.'
    )
    expect(widgetData.nextOutfitSummary).toBe(
      'Warm and sunny midday. Light tee is perfect.'
    )
    expect(resolveWidgetScenario(ritual, 'now', now)).toBe('morning')
    expect(resolveWidgetScenario(ritual, 'next', now)).toBe('midday')
  })

  it('uses an honest empty next-hour state when no future forecast exists', () => {
    const now = Date.parse('2026-07-27T00:00:00.000Z')
    const ritual = cloneRitual()
    for (const hourly of ritual.data.weather.hourly) {
      hourly.forecastAt = '2026-07-26T00:00:00.000Z'
    }

    const widgetData = createWidgetData(ritual, 'en-US', now, now)

    expect(widgetData.nextHourTime).toBe('')
    expect(widgetData.nextHourTemp).toBe('')
    expect(widgetData.nextHourIcon).toBe('unknown')
    expect(widgetData.nextConditionText).toBe('')
    expect(widgetData.nextHourPrecipitation).toBe('')
    expect(widgetData.nextOutfitSummary).toBe('')
  })

  it('syncs user alert preferences and includes only an active severe alert', () => {
    const now = Date.parse('2026-07-27T12:00:00.000Z')
    const ritual = cloneRitual()
    ritual.data.weather.alerts = [
      {
        event: 'Expired storm',
        description: 'No longer active',
        start: '2026-07-27T08:00:00.000Z',
        end: '2026-07-27T09:00:00.000Z',
        severity: 'high',
      },
      {
        event: 'Severe thunderstorm',
        description: 'Seek shelter indoors',
        start: '2026-07-27T11:30:00.000Z',
        end: '2026-07-27T13:30:00.000Z',
        severity: 'high',
      },
    ]

    const widgetData = createWidgetData(ritual, 'en-US', now, now, {
      pushEnabled: true,
      quietHoursEnabled: true,
      quietHoursStart: '21:30',
      quietHoursEnd: '06:15',
      timezone: 'America/Chicago',
    })

    expect(widgetData).toMatchObject({
      alertsEnabled: true,
      hasSevereAlert: true,
      severeAlertTitle: 'Severe thunderstorm',
      severeAlertDescription: 'Seek shelter indoors',
      severeAlertStart: '2026-07-27T11:30:00.000Z',
      severeAlertEnd: '2026-07-27T13:30:00.000Z',
      quietHoursEnabled: true,
      quietHoursStart: '21:30',
      quietHoursEnd: '06:15',
      timezone: 'America/Chicago',
    })
    expect(widgetData.severeAlertId).toContain('Severe thunderstorm')
  })

  it('fails closed when notification preferences are unavailable', () => {
    const now = Date.parse('2026-07-27T12:00:00.000Z')
    const ritual = cloneRitual()
    ritual.data.weather.alerts = [
      {
        event: 'Severe thunderstorm',
        description: 'Seek shelter indoors',
        start: '2026-07-27T11:30:00.000Z',
        end: '2026-07-27T13:30:00.000Z',
        severity: 'high',
      },
    ]

    const widgetData = createWidgetData(ritual, 'en-US', now, now)

    expect(widgetData.alertsEnabled).toBe(false)
    expect(widgetData.quietHoursEnabled).toBe(false)
  })

  /**
   * A stored location can carry a timezone this device's ICU build does not
   * know. Throwing there would blank the widget, so the scenario falls back to
   * UTC rather than failing.
   */
  it('falls back to UTC when the stored timezone is unknown to Intl', () => {
    const midnightUtc = new Date('2026-07-27T00:30:00.000Z')

    expect(getScenarioForInstant(midnightUtc, 'Mars/Olympus_Mons')).toBe('evening')
    expect(getScenarioForInstant(new Date('2026-07-27T08:00:00.000Z'), 'Not/AZone')).toBe(
      'morning'
    )
  })
})

// Story 6.15c: Expo Go hosts no widget, so it publishes nowhere and logs nothing; a native build
// without the module still fails.
describe('widget publication target', () => {
  const module = { setWidgetData: () => Promise.resolve() }

  it('publishes to storage on the web', () => {
    expect(widgetPublicationTarget('web', AppOwnership.Expo, undefined)).toBe('web')
  })

  it('publishes nowhere in Expo Go, module or not', () => {
    expect(widgetPublicationTarget('android', AppOwnership.Expo, undefined)).toBe('none')
    expect(widgetPublicationTarget('ios', AppOwnership.Expo, module)).toBe('none')
  })

  it('publishes through the module in a build of the app', () => {
    expect(widgetPublicationTarget('android', null, module)).toBe('native')
    expect(widgetPublicationTarget('ios', undefined, module)).toBe('native')
  })

  it('reports a build of the app without the module as broken', () => {
    expect(widgetPublicationTarget('android', null, undefined)).toBe('missing')
    expect(widgetPublicationTarget('ios', undefined, {} as typeof module)).toBe('missing')
  })
})
