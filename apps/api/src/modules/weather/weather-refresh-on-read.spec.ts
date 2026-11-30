// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-102-find-display-preferences-and-read-today-weather
import { describe, expect, it, vi } from 'vitest'
import type { NormalizedWeatherForecast } from './providers/weather.types.js'
import { WeatherRefreshOnRead } from './weather-refresh-on-read.js'
import {
  WEATHER_STALE_MESSAGE,
  type LatestWeatherResult,
} from './weather-query.service.js'
import type { WeatherSnapshotWithSegments } from './weather.repository.js'

const now = new Date('2026-11-30T15:00:00Z')
const city = 'fixture-city'
const member = 'fixture-member'
const original = {
  location_key: city,
  location: 'Fixture City',
  latitude: 41.88,
  longitude: -87.63,
  fetched_at: new Date('2026-11-30T12:00:00Z'),
  provider_updated_at: new Date('2026-11-30T11:55:00Z'),
  temperature: 16,
} as WeatherSnapshotWithSegments
const stale: LatestWeatherResult = {
  status: 'stale',
  data: original,
  message: WEATHER_STALE_MESSAGE,
}
const observed = new Date('2026-11-30T14:55:00Z')
const forecast = {
  locationKey: city,
  timezone: 'America/Chicago',
  providerUpdatedAt: observed,
  fetchedAt: now,
} as NormalizedWeatherForecast
const fresh: LatestWeatherResult = {
  status: 'fresh',
  data: { ...original, provider_updated_at: observed, fetched_at: now, temperature: 29 },
}

function fixture(enabled = true) {
  const redis = { eval: vi.fn().mockResolvedValue(1) }
  const provider = { fetchForecast: vi.fn().mockResolvedValue(forecast) }
  const repository = {
    persistForecast: vi.fn().mockResolvedValue(fresh.data),
    recordProviderFailure: vi.fn().mockResolvedValue(undefined),
    recordProviderSuccess: vi.fn().mockResolvedValue(undefined),
  }
  const weather = { getLatestWeather: vi.fn().mockResolvedValue(fresh) }
  const alerts = { process: vi.fn().mockResolvedValue([]) }
  const refresh = new WeatherRefreshOnRead(
    redis,
    provider,
    repository,
    weather,
    () => enabled,
    () => now.getTime(),
    alerts
  )
  return { alerts, redis, provider, repository, weather, refresh }
}

describe('authorized ritual weather refresh', () => {
  it('uses one admitted attempt and the persisted snapshot coordinates', async () => {
    const { alerts, redis, provider, repository, weather, refresh } = fixture()
    await expect(refresh.refreshIfStale(stale, member)).resolves.toEqual(fresh)
    expect(redis.eval).toHaveBeenCalledExactlyOnceWith(
      expect.any(String),
      4,
      expect.stringMatching(/^\{ritual-weather-refresh\}:location:[a-f0-9]{64}$/),
      '{ritual-weather-refresh}:spacing',
      '{ritual-weather-refresh}:quota',
      expect.stringMatching(/^\{ritual-weather-refresh\}:member:[a-f0-9]{64}$/),
      3600,
      5,
      30,
      6,
      86400,
      expect.any(Number)
    )
    expect(provider.fetchForecast).toHaveBeenCalledExactlyOnceWith(
      {
        locationKey: city,
        locationName: 'Fixture City',
        latitude: 41.88,
        longitude: -87.63,
      },
      expect.any(AbortSignal)
    )
    expect(repository.persistForecast).toHaveBeenCalledExactlyOnceWith(forecast)
    expect(repository.recordProviderSuccess).toHaveBeenCalledExactlyOnceWith(city, now)
    expect(alerts.process).toHaveBeenCalledExactlyOnceWith(fresh.data, forecast)
    expect(weather.getLatestWeather).toHaveBeenCalledExactlyOnceWith(city)
  })

  it('skips a fresh observation and disabled environments before reaching quota or provider', async () => {
    const enabled = fixture()
    await expect(enabled.refresh.refreshIfStale(fresh, member)).resolves.toEqual(fresh)
    expect(enabled.redis.eval).not.toHaveBeenCalled()
    const disabled = fixture(false)
    await expect(disabled.refresh.refreshIfStale(stale, member)).resolves.toEqual(stale)
    expect(disabled.redis.eval).not.toHaveBeenCalled()
  })

  it('keeps the previous observation on quota rejection, provider failure or stale readback', async () => {
    const { redis, provider, repository, weather, refresh } = fixture()
    redis.eval.mockResolvedValueOnce(0).mockRejectedValueOnce(new Error('Unavailable'))
    await expect(refresh.refreshIfStale(stale, member)).resolves.toEqual(stale)
    await expect(refresh.refreshIfStale(stale, member)).resolves.toEqual(stale)
    expect(provider.fetchForecast).not.toHaveBeenCalled()

    provider.fetchForecast.mockRejectedValueOnce(new Error('Provider unavailable'))
    await expect(refresh.refreshIfStale(stale, member)).resolves.toEqual(stale)
    expect(repository.persistForecast).not.toHaveBeenCalled()
    expect(repository.recordProviderFailure).toHaveBeenCalledExactlyOnceWith(city, now)

    weather.getLatestWeather.mockResolvedValueOnce(stale)
    await expect(refresh.refreshIfStale(stale, member)).resolves.toEqual(stale)
  })

  it.each([
    { locationKey: 'other-city' },
    { timezone: 'Unknown/Timezone' },
    { providerUpdatedAt: original.provider_updated_at },
    { providerUpdatedAt: new Date('2026-11-30T16:00:00Z') },
  ])('skips persistence for an untrusted observation (%o)', async (overrides) => {
    const { provider, repository, refresh } = fixture()
    provider.fetchForecast.mockResolvedValueOnce({ ...forecast, ...overrides })
    await expect(refresh.refreshIfStale(stale, member)).resolves.toEqual(stale)
    expect(repository.persistForecast).not.toHaveBeenCalled()
  })

  it('recovers when the stored provider timestamp is ahead of the current clock', async () => {
    const { refresh } = fixture()
    const invalid = {
      ...stale,
      data: {
        ...original,
        fetched_at: now,
        provider_updated_at: new Date('2026-11-30T16:00:00Z'),
      },
    }
    await expect(refresh.refreshIfStale(invalid, member)).resolves.toEqual(fresh)
  })

  it('keeps last known weather when persistence fails', async () => {
    const { repository, refresh, alerts } = fixture()
    repository.persistForecast.mockRejectedValueOnce(
      new Error('Weather store unavailable')
    )
    await expect(refresh.refreshIfStale(stale, member)).resolves.toEqual(stale)
    expect(alerts.process).not.toHaveBeenCalled()
  })

  it('keeps last known weather when Redis misses the admission deadline', async () => {
    vi.useFakeTimers()
    try {
      const { redis, provider, refresh } = fixture()
      redis.eval.mockImplementation(() => new Promise<number>(() => undefined))
      const result = refresh.refreshIfStale(stale, member)
      await vi.advanceTimersByTimeAsync(500)
      await expect(result).resolves.toEqual(stale)
      expect(provider.fetchForecast).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })
})
