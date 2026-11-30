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
} as NormalizedWeatherForecast
const fresh: LatestWeatherResult = {
  status: 'fresh',
  data: { ...original, provider_updated_at: observed, fetched_at: now, temperature: 29 },
}

function fixture(enabled = true) {
  const redis = { eval: vi.fn().mockResolvedValue(1) }
  const provider = { fetchForecast: vi.fn().mockResolvedValue(forecast) }
  const repository = { persistForecast: vi.fn().mockResolvedValue(fresh.data) }
  const weather = { getLatestWeather: vi.fn().mockResolvedValue(fresh) }
  const refresh = new WeatherRefreshOnRead(
    redis,
    provider,
    repository,
    weather,
    () => enabled,
    () => now.getTime()
  )
  return { redis, provider, repository, weather, refresh }
}

describe('authorized ritual weather refresh', () => {
  it('uses one admitted attempt and the persisted snapshot coordinates', async () => {
    const { redis, provider, repository, weather, refresh } = fixture()
    await expect(refresh.refreshIfStale(stale)).resolves.toEqual(fresh)
    expect(redis.eval).toHaveBeenCalledOnce()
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
    expect(weather.getLatestWeather).toHaveBeenCalledExactlyOnceWith(city)
  })

  it('skips a fresh observation and disabled environments before reaching quota or provider', async () => {
    const enabled = fixture()
    await expect(enabled.refresh.refreshIfStale(fresh)).resolves.toEqual(fresh)
    expect(enabled.redis.eval).not.toHaveBeenCalled()
    const disabled = fixture(false)
    await expect(disabled.refresh.refreshIfStale(stale)).resolves.toEqual(stale)
    expect(disabled.redis.eval).not.toHaveBeenCalled()
  })

  it('keeps the previous observation on quota rejection, provider failure or stale readback', async () => {
    const { redis, provider, repository, weather, refresh } = fixture()
    redis.eval.mockResolvedValueOnce(0).mockRejectedValueOnce(new Error('Unavailable'))
    await expect(refresh.refreshIfStale(stale)).resolves.toEqual(stale)
    await expect(refresh.refreshIfStale(stale)).resolves.toEqual(stale)
    expect(provider.fetchForecast).not.toHaveBeenCalled()

    provider.fetchForecast.mockRejectedValueOnce(new Error('Provider unavailable'))
    await expect(refresh.refreshIfStale(stale)).resolves.toEqual(stale)
    expect(repository.persistForecast).not.toHaveBeenCalled()

    weather.getLatestWeather.mockResolvedValueOnce(stale)
    await expect(refresh.refreshIfStale(stale)).resolves.toEqual(stale)
  })
})
