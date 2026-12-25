// Story CC-9.1: reads the forecast for the requested day from the snapshot the member already
// has. A day the snapshot does not cover is unknown; nothing is estimated.
import { todayLocalDate } from '../sample-wardrobe/today-outfit'
import type { SampleWeather } from '../sample-wardrobe/selector'
import type { ClosetPeriod } from './request'

const PERIOD_HOUR: Readonly<Record<ClosetPeriod, number>> = {
  morning: 8,
  midday: 13,
  evening: 19,
}
/** A request made after the period began reads a later hour of it, up to this many on. */
const PERIOD_HOURS = 4

export type ClosetForecastSource = {
  timezone: string
  hourly: readonly (SampleWeather & {
    forecastAt: string
    temperature: number
    condition: string
  })[]
}

export type ClosetForecast = SampleWeather & { temperature: number; condition: string }

function localHour(timeZone: string, at: Date): number {
  const format = (zone: string) =>
    new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      hour: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(at)
  let parts: Intl.DateTimeFormatPart[]
  try {
    parts = format(timeZone)
  } catch {
    // Matches `todayLocalDate`, which reads an unknown zone as UTC.
    parts = format('UTC')
  }
  return Number(parts.find((part) => part.type === 'hour')?.value)
}

/** The hour that answers the request, or null when the snapshot has none. */
export function closetForecast(
  source: ClosetForecastSource | null,
  date: string,
  period: ClosetPeriod | null,
  now = Date.now()
): ClosetForecast | null {
  if (!source) return null
  const isToday = date === todayLocalDate(source.timezone, new Date(now))
  // Without a period, today means the next hour and another day means its middle.
  const from = period ? PERIOD_HOUR[period] : isToday ? 0 : PERIOD_HOUR.midday
  const until = period || !isToday ? from + PERIOD_HOURS : 24
  const entry = source.hourly
    .filter(({ forecastAt }) => {
      const at = new Date(forecastAt)
      if (at.getTime() + 3_600_000 <= now) return false
      if (todayLocalDate(source.timezone, at) !== date) return false
      const hour = localHour(source.timezone, at)
      return hour >= from && hour < until
    })
    .sort((a, b) => Date.parse(a.forecastAt) - Date.parse(b.forecastAt))[0]
  if (!entry) return null
  const { temperature, condition, feelsLike, windSpeed } = entry
  const { precipitationProbability, precipitationAmount } = entry
  return {
    temperature,
    condition,
    feelsLike,
    windSpeed,
    precipitationProbability,
    precipitationAmount,
  }
}
