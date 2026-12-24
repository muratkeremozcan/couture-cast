import { describe, expect, it } from 'vitest'
import { closetForecast, type ClosetForecastSource } from './forecast'

const makeEntry = (
  forecastAt: string,
  overrides: Partial<ClosetForecastSource['hourly'][number]> = {}
) => ({
  forecastAt,
  temperature: 18,
  condition: 'Clear',
  feelsLike: 17,
  windSpeed: 8,
  precipitationProbability: 5,
  precipitationAmount: 0,
  ...overrides,
})

describe('closetForecast', () => {
  it('returns null when source is null or has no matching day', () => {
    expect(
      closetForecast(null, '2026-12-25', 'evening', Date.parse('2026-12-25T12:00:00Z'))
    ).toBeNull()

    const source: ClosetForecastSource = {
      timezone: 'UTC',
      hourly: [makeEntry('2026-12-25T19:00:00Z')],
    }
    expect(
      closetForecast(source, '2027-01-12', 'evening', Date.parse('2026-12-25T12:00:00Z'))
    ).toBeNull()
  })

  it('enforces exact period windows (morning 8-11, midday 13-16, evening 19-22)', () => {
    const now = Date.parse('2026-12-25T00:00:00Z')
    const source: ClosetForecastSource = {
      timezone: 'UTC',
      hourly: [
        makeEntry('2026-12-25T07:00:00Z', { temperature: 7 }),
        makeEntry('2026-12-25T12:00:00Z', { temperature: 12 }),
        makeEntry('2026-12-25T17:00:00Z', { temperature: 17 }),
        makeEntry('2026-12-25T18:00:00Z', { temperature: 18 }),
        makeEntry('2026-12-25T23:00:00Z', { temperature: 23 }),
      ],
    }

    expect(closetForecast(source, '2026-12-25', 'morning', now)).toBeNull()
    expect(closetForecast(source, '2026-12-25', 'midday', now)).toBeNull()
    expect(closetForecast(source, '2026-12-25', 'evening', now)).toBeNull()

    const inside: ClosetForecastSource = {
      timezone: 'UTC',
      hourly: [
        makeEntry('2026-12-25T11:00:00Z', { temperature: 11 }),
        makeEntry('2026-12-25T08:00:00Z', { temperature: 8 }),
        makeEntry('2026-12-25T16:00:00Z', { temperature: 16 }),
        makeEntry('2026-12-25T13:00:00Z', { temperature: 13 }),
        makeEntry('2026-12-25T22:00:00Z', { temperature: 22 }),
        makeEntry('2026-12-25T19:00:00Z', { temperature: 19 }),
      ],
    }

    expect(closetForecast(inside, '2026-12-25', 'morning', now)?.temperature).toBe(8)
    expect(closetForecast(inside, '2026-12-25', 'midday', now)?.temperature).toBe(13)
    expect(closetForecast(inside, '2026-12-25', 'evening', now)?.temperature).toBe(19)
  })

  it('uses next non-stale hour for today with no period and midday for future days', () => {
    const now = Date.parse('2026-12-25T10:30:00Z')
    const source: ClosetForecastSource = {
      timezone: 'UTC',
      hourly: [
        makeEntry('2026-12-25T09:00:00Z', { temperature: 9 }),
        makeEntry('2026-12-25T10:00:00Z', { temperature: 10 }),
        makeEntry('2026-12-26T09:00:00Z', { temperature: 5 }),
        makeEntry('2026-12-26T14:00:00Z', { temperature: 14 }),
      ],
    }

    // 09:00 + 1h <= 10:30 (stale), 10:00 + 1h > 10:30 (fresh)
    expect(closetForecast(source, '2026-12-25', null, now)?.temperature).toBe(10)
    // Future date with null period skips 09:00 and reads midday window [13, 17)
    expect(closetForecast(source, '2026-12-26', null, now)?.temperature).toBe(14)
  })

  it('drops entries at the exact 1-hour staleness boundary and keeps 1ms fresher', () => {
    const entryAt = Date.parse('2026-12-25T19:00:00Z')
    const source: ClosetForecastSource = {
      timezone: 'UTC',
      hourly: [makeEntry('2026-12-25T19:00:00Z', { condition: 'Cloudy' })],
    }

    expect(
      closetForecast(source, '2026-12-25', 'evening', entryAt + 3_600_000)
    ).toBeNull()
    expect(
      closetForecast(source, '2026-12-25', 'evening', entryAt + 3_599_999)?.condition
    ).toBe('Cloudy')
  })

  it('evaluates local calendar date and hour in the member timezone', () => {
    // 2026-12-26T00:00:00Z is 2026-12-25 19:00 in America/New_York (EST, UTC-5).
    const now = Date.parse('2026-12-25T15:00:00Z')
    const source: ClosetForecastSource = {
      timezone: 'America/New_York',
      hourly: [makeEntry('2026-12-26T00:00:00Z', { temperature: 4, condition: 'Clear' })],
    }

    expect(closetForecast(source, '2026-12-25', 'evening', now)?.temperature).toBe(4)
    expect(closetForecast(source, '2026-12-26', 'evening', now)).toBeNull()
  })

  it('falls back to UTC on an invalid timezone without throwing', () => {
    const now = Date.parse('2026-12-25T12:00:00Z')
    const source: ClosetForecastSource = {
      timezone: 'Mars/Olympus',
      hourly: [makeEntry('2026-12-25T19:00:00Z', { temperature: 12 })],
    }

    expect(closetForecast(source, '2026-12-25', 'evening', now)?.temperature).toBe(12)
  })

  it('returns only the forecast fields and omits forecastAt or extra properties', () => {
    const now = Date.parse('2026-12-25T12:00:00Z')
    const extra = {
      ...makeEntry('2026-12-25T19:00:00Z', { condition: 'Windy' }),
      secretLocation: '40.7,-74.0',
    }
    const source: ClosetForecastSource = {
      timezone: 'UTC',
      hourly: [extra],
    }

    const result = closetForecast(source, '2026-12-25', 'evening', now)
    expect(result).toEqual({
      temperature: 18,
      condition: 'Windy',
      feelsLike: 17,
      windSpeed: 8,
      precipitationProbability: 5,
      precipitationAmount: 0,
    })
    expect(result).not.toHaveProperty('forecastAt')
    expect(result).not.toHaveProperty('secretLocation')
  })
})
