import { createHash } from 'node:crypto'
import type Redis from 'ioredis'
import { isWeatherObservationStale } from '@couture/utils'
import { LOCATION_PROVIDER_TIMEOUT_MS } from '../location-preferences/location-capture.service.js'
import type { IWeatherProvider } from './providers/weather-provider.interface.js'
import type { LatestWeatherResult, WeatherQueryService } from './weather-query.service.js'
import type { WeatherRepository } from './weather.repository.js'

const LOCATION_COOLDOWN_SECONDS = 60 * 60
const BUDGET_WINDOW_SECONDS = 24 * 60 * 60
const MAX_REFRESHES_PER_WINDOW = 30
const GLOBAL_SPACING_SECONDS = 5

/** One atomic admission check across instances. All keys share a Redis cluster slot. */
const RESERVE_REFRESH = `
local used = tonumber(redis.call('GET', KEYS[3]) or '0')
if used >= tonumber(ARGV[3]) or redis.call('EXISTS', KEYS[1], KEYS[2]) > 0 then
  return 0
end
redis.call('SET', KEYS[1], '1', 'EX', ARGV[1])
redis.call('SET', KEYS[2], '1', 'EX', ARGV[2])
if redis.call('INCR', KEYS[3]) == 1 then
  redis.call('EXPIRE', KEYS[3], ARGV[4])
end
return 1
`

const ROOT = '{ritual-weather-refresh}'

function isValidTimezone(timeZone: string): boolean {
  try {
    Intl.DateTimeFormat('en', { timeZone })
    return true
  } catch {
    return false
  }
}

async function reserveRefresh(redis: Pick<Redis, 'eval'>, locationKey: string) {
  const hash = createHash('sha256').update(locationKey).digest('hex')
  let timeout: ReturnType<typeof setTimeout> | undefined
  try {
    const reserved = await Promise.race([
      redis.eval(
        RESERVE_REFRESH,
        3,
        `${ROOT}:location:${hash}`,
        `${ROOT}:spacing`,
        `${ROOT}:quota`,
        LOCATION_COOLDOWN_SECONDS,
        GLOBAL_SPACING_SECONDS,
        MAX_REFRESHES_PER_WINDOW,
        BUDGET_WINDOW_SECONDS
      ),
      new Promise<number>((resolve) => {
        timeout = setTimeout(() => resolve(0), 500)
      }),
    ])
    return reserved === 1
  } finally {
    clearTimeout(timeout)
  }
}

/** Refreshes an existing trusted snapshot during the member's normal Today read. */
export class WeatherRefreshOnRead {
  constructor(
    private readonly redis: Pick<Redis, 'eval'>,
    private readonly provider: IWeatherProvider,
    private readonly repository: Pick<WeatherRepository, 'persistForecast'>,
    private readonly weather: Pick<WeatherQueryService, 'getLatestWeather'>,
    private readonly enabled = () => process.env.VERCEL_ENV === 'production',
    private readonly now = Date.now
  ) {}

  async refreshIfStale(current: LatestWeatherResult): Promise<LatestWeatherResult> {
    const snapshot = current.data
    if (!this.enabled() || !snapshot) return current
    if (
      !isWeatherObservationStale(
        {
          fetchedAt: snapshot.fetched_at.toISOString(),
          providerUpdatedAt: snapshot.provider_updated_at.toISOString(),
        },
        this.now()
      )
    )
      return current

    // The snapshot's coordinates were persisted by ingestion. An arbitrary legacy
    // location key or mutable member coordinates cannot retarget a shared weather row.
    const locationKey = snapshot.location_key
    try {
      if (!(await reserveRefresh(this.redis, locationKey))) return current
      const forecast = await this.provider.fetchForecast(
        {
          locationKey,
          locationName: snapshot.location,
          latitude: snapshot.latitude,
          longitude: snapshot.longitude,
        },
        AbortSignal.timeout(LOCATION_PROVIDER_TIMEOUT_MS)
      )
      if (
        forecast.locationKey !== locationKey ||
        forecast.providerUpdatedAt <= snapshot.provider_updated_at ||
        !isValidTimezone(forecast.timezone)
      )
        return current

      await this.repository.persistForecast(forecast)
      const refreshed = await this.weather.getLatestWeather(locationKey)
      return refreshed.data &&
        refreshed.data.provider_updated_at > snapshot.provider_updated_at
        ? refreshed
        : current
    } catch {
      return current
    }
  }
}
