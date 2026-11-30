import {
  outfitFigureMediaRequest,
  ResponseError,
  withRequestDeadline,
} from '@couture/api-client'
import {
  resolveSupportedLocale,
  ritualResponseSchema,
  ritualWeatherResponseSchema,
} from '@couture/api-client/contracts/http'
import { createWebApiClient } from './api-client'

export const SET_CITY_FROM_HOME = '/settings/places?addLocation=1&returnTo=%2F#locations'
// Story CC-7.12 D11: the planner is the Plan segment of Looks.
export const SET_CITY_FROM_PLANNER =
  '/settings/places?addLocation=1&returnTo=%2Flooks%3Fsegment%3Dplan#locations'

export async function getRitualFromWeb(
  token: string,
  locale: string,
  signal: AbortSignal,
  figure = false
) {
  const api = createWebApiClient({ accessToken: token })
  const response = await withRequestDeadline(16_000, [signal], (requestSignal) =>
    api.apiV1RitualGet(
      { locale: resolveSupportedLocale(locale) ?? 'en-US' },
      figure ? outfitFigureMediaRequest(requestSignal) : { signal: requestSignal }
    )
  )
  return ritualResponseSchema.parse(response).data
}

export async function getRitualCurrentWeatherFromWeb(token: string, signal: AbortSignal) {
  const api = createWebApiClient({ accessToken: token })
  const response = await api.apiV1RitualWeatherGet({ signal })
  return ritualWeatherResponseSchema.parse(response).data.current
}

export async function ritualFailure(error: unknown): Promise<'missing-city' | 'failed'> {
  if (error instanceof ResponseError && error.response.status === 400) {
    const body: unknown = await error.response.json().catch(() => null)
    if (
      typeof body === 'object' &&
      body !== null &&
      'message' in body &&
      body.message === 'No location preferences found for user'
    )
      return 'missing-city'
  }
  return 'failed'
}
