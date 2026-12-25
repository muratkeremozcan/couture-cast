// Story 3.3 Task 1 step 1 owner: serialize localized widget data and persist one atomic native payload.
import { currentNativeDisplayPreferences } from './display-preferences'
import { formatWeatherTemperatureText, type TemperaturePreference } from '@couture/utils'
import Constants, { AppOwnership } from 'expo-constants'
import { NativeModules, Platform } from 'react-native'
import type {
  AlertPreferences,
  RitualResponse,
  SupportedLocale,
  WeatherAlert,
  WeatherHourlyEntry,
} from '@couture/api-client/contracts/http'
import { formatTemperature } from './formatters'
import { getWidgetCopy } from './widget-copy'

interface WidgetSharedModuleInterface {
  setWidgetData(payload: string): Promise<void>
  /** iOS only. */
  connectWatch?(): void
}

/** The widgets read this as "nothing to show", so they never call it out of date. */
const EMPTY_TEMPERATURE = '--'

export type WidgetSlot = 'now' | 'next'
export type WidgetScenario = 'morning' | 'midday' | 'evening'

export interface WidgetData {
  currentTemp: string
  feelsLikeTemp: string
  currentConditionIcon: string
  currentConditionText: string
  nowOutfitSummary: string
  nextHourTime: string
  nextHourTemp: string
  nextHourIcon: string
  nextConditionText: string
  nextHourPrecipitation: string
  nextOutfitSummary: string
  lastUpdated: string
  locale: string
  nowLabel: string
  nextHourLabel: string
  staleLabel: string
  unavailableLabel: string
  precipitationLabel: string
  alertsEnabled: boolean
  hasSevereAlert: boolean
  severeAlertId: string | null
  severeAlertTitle: string
  severeAlertDescription: string
  severeAlertStart: string | null
  severeAlertEnd: string | null
  quietHoursEnabled: boolean
  quietHoursStart: string
  quietHoursEnd: string
  timezone: string
}

type TimestampedHourlyEntry = {
  entry: WeatherHourlyEntry
  timestamp: number
}

function getWidgetSharedModule(): WidgetSharedModuleInterface | undefined {
  return NativeModules['WidgetSharedModule'] as WidgetSharedModuleInterface | undefined
}

/**
 * Lets the phone send a watch the outfit it saved earlier. Call it once the saved outfit is known to
 * belong to the member signed in now. It also creates the native module, which React Native would
 * otherwise do at the next forecast.
 */
export function connectWatch(): void {
  getWidgetSharedModule()?.connectWatch?.()
}

export function getScenarioForHour(hour: number): WidgetScenario {
  if (hour >= 6 && hour < 11) {
    return 'morning'
  }
  if (hour >= 11 && hour < 17) {
    return 'midday'
  }
  return 'evening'
}

function hourInTimeZone(date: Date, timeZone: string): number {
  try {
    const hourPart = new Intl.DateTimeFormat('en-US', {
      hour: '2-digit',
      hourCycle: 'h23',
      timeZone,
    })
      .formatToParts(date)
      .find((part) => part.type === 'hour')
    const hour = Number(hourPart?.value)
    return Number.isInteger(hour) ? hour : date.getUTCHours()
  } catch {
    return date.getUTCHours()
  }
}

export function getScenarioForInstant(instant: Date, timeZone: string): WidgetScenario {
  return getScenarioForHour(hourInTimeZone(instant, timeZone))
}

function timestampedHourlyEntries(
  entries: readonly WeatherHourlyEntry[]
): TimestampedHourlyEntry[] {
  return entries
    .map((entry) => ({ entry, timestamp: Date.parse(entry.forecastAt) }))
    .filter(({ timestamp }) => Number.isFinite(timestamp))
    .sort((left, right) => left.timestamp - right.timestamp)
}

export function findNextHourlyEntry(
  ritual: RitualResponse,
  nowMs = Date.now()
): WeatherHourlyEntry | undefined {
  return timestampedHourlyEntries(ritual.data.weather.hourly).find(
    ({ timestamp }) => timestamp > nowMs
  )?.entry
}

function findClosestHourlyEntry(
  entries: readonly WeatherHourlyEntry[],
  nowMs: number
): WeatherHourlyEntry | undefined {
  return timestampedHourlyEntries(entries).reduce<TimestampedHourlyEntry | undefined>(
    (closest, candidate) => {
      if (!closest) {
        return candidate
      }
      return Math.abs(candidate.timestamp - nowMs) < Math.abs(closest.timestamp - nowMs)
        ? candidate
        : closest
    },
    undefined
  )?.entry
}

export function resolveWidgetScenario(
  ritual: RitualResponse,
  slot: WidgetSlot,
  nowMs = Date.now()
): WidgetScenario {
  const weather = ritual.data.weather
  const instant =
    slot === 'next'
      ? new Date(findNextHourlyEntry(ritual, nowMs)?.forecastAt ?? nowMs)
      : new Date(nowMs)
  return getScenarioForInstant(instant, weather.timezone)
}

function formatPrecipitation(probability: number, locale: SupportedLocale): string {
  return new Intl.NumberFormat(locale, {
    style: 'percent',
    maximumFractionDigits: 0,
  }).format(probability)
}

function formatForecastTime(
  forecastAt: string,
  locale: SupportedLocale,
  timeZone: string
): string {
  return new Date(forecastAt).toLocaleTimeString(locale, {
    hour: 'numeric',
    minute: '2-digit',
    hour12: locale === 'en-US',
    timeZone,
  })
}

function findActiveSevereAlert(
  alerts: readonly WeatherAlert[],
  nowMs: number
): WeatherAlert | undefined {
  return alerts.find((alert) => {
    const start = Date.parse(alert.start)
    const end = Date.parse(alert.end)
    return (
      alert.severity === 'high' &&
      Number.isFinite(start) &&
      Number.isFinite(end) &&
      start <= nowMs &&
      nowMs < end
    )
  })
}

function createSevereAlertPayload(alert: WeatherAlert | undefined) {
  if (!alert) {
    return {
      hasSevereAlert: false,
      severeAlertId: null,
      severeAlertTitle: '',
      severeAlertDescription: '',
      severeAlertStart: null,
      severeAlertEnd: null,
    }
  }
  return {
    hasSevereAlert: true,
    severeAlertId: `${alert.event}|${alert.start}|${alert.end}`,
    severeAlertTitle: alert.event,
    severeAlertDescription: alert.description,
    severeAlertStart: alert.start,
    severeAlertEnd: alert.end,
  }
}

function resolveAlertPreferences(
  alertPreferences: AlertPreferences | undefined,
  timezone: string
): AlertPreferences {
  if (alertPreferences) {
    return alertPreferences
  }
  return {
    pushEnabled: false,
    quietHoursEnabled: false,
    quietHoursStart: '22:00',
    quietHoursEnd: '07:00',
    timezone,
  }
}

export function createWidgetData(
  ritual: RitualResponse,
  locale: SupportedLocale,
  lastUpdatedMs = Date.now(),
  nowMs = Date.now(),
  alertPreferences?: AlertPreferences,
  temperatureUnit?: TemperaturePreference
): WidgetData {
  const weather = ritual.data.weather
  const current = weather.current
  const copy = getWidgetCopy(locale, current.condition)
  const outfits = ritual.data.outfits
  const currentHourly = findClosestHourlyEntry(weather.hourly, nowMs)
  const nextHourEntry = findNextHourlyEntry(ritual, nowMs)
  const nowScenario = resolveWidgetScenario(ritual, 'now', nowMs)
  const nextScenario = resolveWidgetScenario(ritual, 'next', nowMs)
  const nextCopy = nextHourEntry
    ? getWidgetCopy(locale, nextHourEntry.condition)
    : undefined
  const severeAlert = findActiveSevereAlert(weather.alerts, nowMs)
  const preferences = resolveAlertPreferences(alertPreferences, weather.timezone)

  return {
    currentTemp: formatTemperature(current.temperature, locale, temperatureUnit),
    feelsLikeTemp: formatTemperature(
      currentHourly?.feelsLike ?? current.temperature,
      locale,
      temperatureUnit
    ),
    currentConditionIcon: current.condition,
    currentConditionText: copy.condition,
    nowOutfitSummary: formatWeatherTemperatureText(
      outfits.find((outfit) => outfit.scenario === nowScenario)?.comfortNotes ?? '',
      temperatureUnit
    ),
    nextHourTime: nextHourEntry
      ? formatForecastTime(nextHourEntry.forecastAt, locale, weather.timezone)
      : '',
    nextHourTemp: nextHourEntry
      ? formatTemperature(nextHourEntry.temperature, locale, temperatureUnit)
      : '',
    nextHourIcon: nextHourEntry?.condition ?? 'unknown',
    nextConditionText: nextCopy?.condition ?? '',
    nextHourPrecipitation: nextHourEntry
      ? formatPrecipitation(nextHourEntry.precipitationProbability, locale)
      : '',
    nextOutfitSummary: nextHourEntry
      ? formatWeatherTemperatureText(
          outfits.find((outfit) => outfit.scenario === nextScenario)?.comfortNotes ?? '',
          temperatureUnit
        )
      : '',
    lastUpdated: new Date(lastUpdatedMs).toISOString(),
    locale,
    nowLabel: copy.now,
    nextHourLabel: copy.nextHour,
    staleLabel: copy.stale,
    unavailableLabel: copy.unavailable,
    precipitationLabel: copy.precipitation,
    alertsEnabled: preferences.pushEnabled,
    ...createSevereAlertPayload(severeAlert),
    quietHoursEnabled: preferences.quietHoursEnabled,
    quietHoursStart: preferences.quietHoursStart,
    quietHoursEnd: preferences.quietHoursEnd,
    timezone: preferences.timezone,
  }
}

export async function shareWidgetData(
  ritual: RitualResponse,
  locale: SupportedLocale,
  lastUpdatedMs = Date.now(),
  alertPreferences?: AlertPreferences
): Promise<void> {
  const { temperatureUnit } = currentNativeDisplayPreferences()
  const widgetData = createWidgetData(
    ritual,
    locale,
    lastUpdatedMs,
    Date.now(),
    alertPreferences,
    temperatureUnit
  )
  await publishToWidgets(widgetData)
}

/** What a widget shows with no member: no weather, no outfit, no alert. */
export function createEmptyWidgetData(
  locale: SupportedLocale,
  nowMs = Date.now()
): WidgetData {
  const { now, nextHour, stale, unavailable, precipitation } = getWidgetCopy(
    locale,
    'clear'
  )
  return {
    currentTemp: EMPTY_TEMPERATURE,
    feelsLikeTemp: EMPTY_TEMPERATURE,
    currentConditionIcon: 'unknown',
    currentConditionText: unavailable,
    nowOutfitSummary: unavailable,
    nextHourTime: '',
    nextHourTemp: EMPTY_TEMPERATURE,
    nextHourIcon: 'unknown',
    nextConditionText: unavailable,
    nextHourPrecipitation: EMPTY_TEMPERATURE,
    nextOutfitSummary: unavailable,
    // The watch keeps the newest payload it has seen, so an empty one needs its own time.
    lastUpdated: new Date(nowMs).toISOString(),
    locale,
    nowLabel: now,
    nextHourLabel: nextHour,
    staleLabel: stale,
    unavailableLabel: unavailable,
    precipitationLabel: precipitation,
    alertsEnabled: false,
    ...createSevereAlertPayload(undefined),
    quietHoursEnabled: false,
    quietHoursStart: '22:00',
    quietHoursEnd: '07:00',
    timezone: 'UTC',
  }
}

/** Replaces the last member's outfit on the home screen, the lock screen and the watch. */
export async function clearWidgetData(locale: SupportedLocale): Promise<void> {
  await publishToWidgets(createEmptyWidgetData(locale))
}

async function publishToWidgets(widgetData: WidgetData): Promise<void> {
  const payload = JSON.stringify(widgetData)

  const widgetSharedModule = getWidgetSharedModule()
  switch (
    widgetPublicationTarget(Platform.OS, Constants.appOwnership, widgetSharedModule)
  ) {
    case 'web':
      globalThis.localStorage?.setItem('OutfitWidgetData', payload)
      return
    case 'none':
      return
    case 'missing':
      throw new Error('WidgetSharedModule is unavailable in this native build')
    case 'native':
      await widgetSharedModule?.setWidgetData(payload)
  }
}

/**
 * Where a widget payload goes. Story 6.15c: Expo Go hosts no widget and ships no
 * WidgetSharedModule, so it has nowhere to publish ('none'); before, every ritual save there
 * logged a publication failure, a LogBox toast over the screen in Expo Go 56. A native build of
 * the app without the module is broken, and still fails ('missing').
 */
export function widgetPublicationTarget(
  platform: string,
  appOwnership: AppOwnership | null | undefined,
  widgetSharedModule: Pick<WidgetSharedModuleInterface, 'setWidgetData'> | undefined
): 'web' | 'none' | 'missing' | 'native' {
  if (platform === 'web') return 'web'
  if (appOwnership === AppOwnership.Expo) return 'none'
  return widgetSharedModule?.setWidgetData ? 'native' : 'missing'
}
