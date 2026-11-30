import { createHash } from 'node:crypto'
import type Redis from 'ioredis'
import { Logger } from '@nestjs/common'
import { metrics } from '@opentelemetry/api'
import { isPlausibleWeatherTime, isWeatherObservationStale } from '@couture/utils'
import type { WeatherAlertProcessingService } from '../alerts/weather-alert-processing.service.js'
import { LOCATION_PROVIDER_TIMEOUT_MS } from '../location-preferences/location-capture.service.js'
import type { IWeatherProvider } from './providers/weather-provider.interface.js'
import type { NormalizedWeatherForecast } from './providers/weather.types.js'
import type { LatestWeatherResult, WeatherQueryService } from './weather-query.service.js'
import type { WeatherRepository } from './weather.repository.js'

const LOCATION_COOLDOWN_SECONDS = 60 * 60
const BUDGET_WINDOW_SECONDS = 24 * 60 * 60
const MAX_REFRESHES_PER_WINDOW = 30
const MAX_MEMBER_REFRESHES_PER_WINDOW = 6
const GLOBAL_SPACING_SECONDS = 5
const ADMISSION_TIMEOUT_MS = 500

/** One atomic admission check across instances. All keys share a Redis cluster slot. */
const RESERVE_REFRESH = `
local serverTime = redis.call('TIME')
local now = tonumber(serverTime[1]) * 1000 + math.floor(tonumber(serverTime[2]) / 1000)
if now >= tonumber(ARGV[6]) then
  return 0
end
local used = tonumber(redis.call('GET', KEYS[3]) or '0')
local memberUsed = tonumber(redis.call('GET', KEYS[4]) or '0')
if used >= tonumber(ARGV[3]) or memberUsed >= tonumber(ARGV[4]) then
  return 0
end
if redis.call('EXISTS', KEYS[1], KEYS[2]) > 0 then
  return 0
end
redis.call('SET', KEYS[1], '1', 'EX', ARGV[1])
redis.call('SET', KEYS[2], '1', 'EX', ARGV[2])
for index = 3, 4 do
  if redis.call('INCR', KEYS[index]) == 1 then
    redis.call('EXPIRE', KEYS[index], ARGV[5])
  end
end
return 1
`

const ROOT = '{ritual-weather-refresh}'
const refreshOutcomes = metrics
  .getMeter('couturecast-api-weather')
  .createCounter('weather_refresh_on_read_total')

function recordRefreshOutcome(outcome: string) {
  try {
    refreshOutcomes.add(1, { outcome })
  } catch {
    // Telemetry must not fail the Today read.
  }
}

function isValidTimezone(timeZone: string): boolean {
  try {
    Intl.DateTimeFormat('en', { timeZone })
    return true
  } catch {
    return false
  }
}

function isAcceptedForecast(
  forecast: NormalizedWeatherForecast,
  locationKey: string,
  previousTrustedTime: number,
  now: number
): boolean {
  const providerTime = forecast.providerUpdatedAt.getTime()
  return (
    forecast.locationKey === locationKey &&
    isPlausibleWeatherTime(providerTime, now) &&
    providerTime > previousTrustedTime &&
    isPlausibleWeatherTime(forecast.fetchedAt.getTime(), now) &&
    isValidTimezone(forecast.timezone)
  )
}

async function reserveRefresh(
  redis: Pick<Redis, 'eval'>,
  locationKey: string,
  memberId: string
) {
  const locationHash = createHash('sha256').update(locationKey).digest('hex')
  const memberHash = createHash('sha256').update(memberId).digest('hex')
  const deadline = Date.now() + ADMISSION_TIMEOUT_MS
  let timeout: ReturnType<typeof setTimeout> | undefined
  try {
    const reserved = await Promise.race([
      redis.eval(
        RESERVE_REFRESH,
        4,
        `${ROOT}:location:${locationHash}`,
        `${ROOT}:spacing`,
        `${ROOT}:quota`,
        `${ROOT}:member:${memberHash}`,
        LOCATION_COOLDOWN_SECONDS,
        GLOBAL_SPACING_SECONDS,
        MAX_REFRESHES_PER_WINDOW,
        MAX_MEMBER_REFRESHES_PER_WINDOW,
        BUDGET_WINDOW_SECONDS,
        deadline
      ),
      new Promise<number>((resolve) => {
        timeout = setTimeout(() => resolve(0), ADMISSION_TIMEOUT_MS)
      }),
    ])
    return reserved === 1
  } finally {
    clearTimeout(timeout)
  }
}

/** Refreshes an existing trusted snapshot during the member's normal Today read. */
export class WeatherRefreshOnRead {
  private readonly logger = new Logger(WeatherRefreshOnRead.name)

  constructor(
    private readonly redis: Pick<Redis, 'eval'>,
    private readonly provider: IWeatherProvider,
    private readonly repository: Pick<
      WeatherRepository,
      'persistForecast' | 'recordProviderFailure' | 'recordProviderSuccess'
    >,
    private readonly weather: Pick<WeatherQueryService, 'getLatestWeather'>,
    private readonly enabled = () => process.env.VERCEL_ENV === 'production',
    private readonly now = Date.now,
    private readonly alerts?: Pick<WeatherAlertProcessingService, 'process'>
  ) {}

  async refreshIfStale(
    current: LatestWeatherResult,
    memberId: string
  ): Promise<LatestWeatherResult> {
    const snapshot = current.data
    if (!this.enabled() || !snapshot) return current
    const now = this.now()
    if (
      !isWeatherObservationStale(
        {
          fetchedAt: snapshot.fetched_at.toISOString(),
          providerUpdatedAt: snapshot.provider_updated_at.toISOString(),
        },
        now
      )
    )
      return current

    // The snapshot's coordinates were persisted by ingestion. An arbitrary legacy
    // location key or mutable member coordinates cannot retarget a shared weather row.
    const locationKey = snapshot.location_key
    const previousTime = snapshot.provider_updated_at.getTime()
    const previousTrustedTime = isPlausibleWeatherTime(previousTime, now)
      ? previousTime
      : -Infinity
    try {
      if (!(await reserveRefresh(this.redis, locationKey, memberId))) {
        recordRefreshOutcome('not_admitted')
        return current
      }
      const forecast = await this.provider
        .fetchForecast(
          {
            locationKey,
            locationName: snapshot.location,
            latitude: snapshot.latitude,
            longitude: snapshot.longitude,
          },
          AbortSignal.timeout(LOCATION_PROVIDER_TIMEOUT_MS)
        )
        .catch(async () => {
          await this.repository.recordProviderFailure(locationKey, new Date(this.now()))
          return null
        })
      if (!forecast) {
        recordRefreshOutcome('provider_failed')
        this.logger.warn('Provider failed during weather refresh')
        return current
      }
      const completedAt = this.now()
      if (!isAcceptedForecast(forecast, locationKey, previousTrustedTime, completedAt)) {
        recordRefreshOutcome('no_new_observation')
        this.logger.log('Weather refresh returned no accepted observation')
        return current
      }

      const persisted = await this.repository.persistForecast(forecast)
      const followUp = await Promise.allSettled([
        this.repository.recordProviderSuccess(locationKey, new Date(completedAt)),
        this.alerts?.process(persisted, forecast),
      ])
      if (followUp.some(({ status }) => status === 'rejected')) {
        this.logger.warn('Weather refresh follow-up failed')
      }
      const refreshed = await this.weather.getLatestWeather(locationKey)
      const refreshedAt = refreshed.data?.provider_updated_at.getTime() ?? NaN
      if (
        !isPlausibleWeatherTime(refreshedAt, this.now()) ||
        refreshedAt <= previousTrustedTime
      ) {
        recordRefreshOutcome('readback_unavailable')
        return current
      }
      recordRefreshOutcome('persisted')
      this.logger.log('Persisted refreshed weather observation')
      return refreshed
    } catch {
      recordRefreshOutcome('refresh_failed')
      this.logger.warn('Weather refresh could not complete')
      return current
    }
  }
}
