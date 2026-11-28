// Learning path Step 89: Closet insights.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-89-closet-insights
import { afterEach, expect, it, vi } from 'vitest'
import {
  closetInsightsInventoryKey,
  isClosetInsightsDenied,
  readClosetInsights,
} from '../src/closet-insights-client'
import { ResponseError, type WardrobeApi } from '../src/generated'
import { createReadyGarmentFixture } from '../src/testing/wardrobe-fixtures'

const emptyCloset = {
  activeGarmentCount: 0,
  wornGarmentCount: 0,
  usagePercent: null,
  mostWorn: [],
  notWorn: [],
}

afterEach(() => vi.restoreAllMocks())

it.each([
  { deviceTimeZone: 'America/Chicago', sentTimeZone: 'America/Chicago' },
  { deviceTimeZone: '', sentTimeZone: 'UTC' },
])(
  'sends locale and the resolved zone ($sentTimeZone), then returns parsed insights',
  async ({ deviceTimeZone, sentTimeZone }) => {
    const options = Intl.DateTimeFormat().resolvedOptions()
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({
      ...options,
      timeZone: deviceTimeZone,
    })
    const getClosetInsights = vi
      .fn<WardrobeApi['getClosetInsights']>()
      .mockResolvedValue({ data: emptyCloset })

    await expect(
      readClosetInsights({ getClosetInsights }, 'fr-FR', new AbortController().signal)
    ).resolves.toEqual(emptyCloset)
    expect(getClosetInsights).toHaveBeenCalledOnce()
    const [query, requestOptions] = getClosetInsights.mock.calls[0]!
    expect(query).toEqual({ timeZone: sentTimeZone, acceptLanguage: 'fr-FR' })
    expect(requestOptions).toHaveProperty('signal', expect.any(AbortSignal))
  }
)

it('rejects an invalid percentage before the app renders it', async () => {
  const getClosetInsights = vi
    .fn<WardrobeApi['getClosetInsights']>()
    .mockResolvedValue({ data: { ...emptyCloset, usagePercent: 101 } })

  await expect(
    readClosetInsights({ getClosetInsights }, 'en-US', new AbortController().signal)
  ).rejects.toMatchObject({ name: 'ZodError' })
})

it.each([
  { status: 401, denied: true },
  { status: 403, denied: true },
  { status: 503, denied: false },
])('identifies HTTP $status as denied=$denied', ({ status, denied }) => {
  expect(isClosetInsightsDenied(new ResponseError(new Response(null, { status })))).toBe(
    denied
  )
})

it('keeps network failures eligible for retry', () => {
  expect(isClosetInsightsDenied(new TypeError('Network unavailable'))).toBe(false)
})

it('refreshes insights when a garment becomes ready and keeps the same key through reorderings', () => {
  const top = createReadyGarmentFixture({ id: 'top' })
  const shoes = createReadyGarmentFixture({ id: 'shoes' })
  const pending = createReadyGarmentFixture({ id: 'bottom', status: 'awaiting_tags' })
  const before = closetInsightsInventoryKey([top, shoes, pending])

  expect(closetInsightsInventoryKey([shoes, pending, top])).toBe(before)
  expect(closetInsightsInventoryKey([top, shoes])).toBe(before)
  expect(
    closetInsightsInventoryKey([top, shoes, { ...pending, status: 'ready' }])
  ).not.toBe(before)
})
