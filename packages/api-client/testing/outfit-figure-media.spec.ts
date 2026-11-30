// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-95-see-an-outfit-on-a-figure
import { expect, it, vi } from 'vitest'
import { createApiClient } from '../src/client'
import { outfitFigureMediaRequest } from '../src/outfit-figure-media'

it('opts into figure media while preserving authorization, locale, platform and cancellation', async () => {
  const controller = new AbortController()
  const fetchApi = vi.fn<typeof fetch>().mockResolvedValue(new Response())
  const api = createApiClient('https://api.synthetic.test', {
    accessToken: 'synthetic-member-token',
    headers: { 'Accept-Language': 'fr-CA' },
    fetchApi,
  })
  const request = { xCouturePlatform: 'web' } as const

  await api.apiV1CommercePremiumPlannerGetRaw(
    request,
    outfitFigureMediaRequest(controller.signal)
  )
  await api.apiV1CommercePremiumPlannerGetRaw(request)

  expect(fetchApi).toHaveBeenCalledTimes(2)
  const [url, optedIn] = fetchApi.mock.calls[0]!
  const [, legacy] = fetchApi.mock.calls[1]!
  expect(url).toBe('https://api.synthetic.test/api/v1/commerce/premium/planner')
  const headers = new Headers(optedIn?.headers)
  expect(headers.get('x-couture-outfit-figure')).toBe('1')
  expect(headers.get('authorization')).toBe('Bearer synthetic-member-token')
  expect(headers.get('accept-language')).toBe('fr-CA')
  expect(headers.get('x-couture-platform')).toBe('web')
  expect(new Headers(legacy?.headers).has('x-couture-outfit-figure')).toBe(false)
  expect(optedIn?.signal).toBe(controller.signal)
  controller.abort()
  expect(optedIn?.signal?.aborted).toBe(true)
})
