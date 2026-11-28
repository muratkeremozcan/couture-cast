// Learning path Step 89: Closet insights.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-89-closet-insights
// Test design: _bmad-output/test-artifacts/test-design-7-32-closet-insights.md.
import { act, render, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import type * as MobileApiClientModule from '@/src/lib/api-client'

vi.mock('expo-localization', () => ({
  getLocales: () => [{ languageTag: 'en-US', languageCode: 'en', regionCode: 'US' }],
}))
vi.mock('expo-router', async () => ({
  Stack: { Screen: () => null },
  router: { push: vi.fn(), replace: vi.fn() },
  useFocusEffect: (await import('../../test-utils/focus-effect.js')).useFocusEffect,
}))
vi.mock('@expo/vector-icons/FontAwesome', () => ({ default: () => null }))
vi.mock('@/src/lib/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof MobileApiClientModule>()
  return {
    ...actual,
    createMobileApiClient: (options?: MobileApiClientModule.MobileApiClientOptions) =>
      actual.createMobileApiClient({ ...options, baseUrl: window.location.origin }),
  }
})

import ClosetInsightsRoute from '@/app/wardrobe-insights'
import i18n, { initI18n } from '@/src/lib/i18n'
import {
  setMobileAccessTokenResolver,
  setMobileApplicationUserId,
} from '@/src/lib/mobile-auth'
import { AppThemeProvider } from '@/src/theme/theme-context'
import { screenFocus } from '@/src/test-utils/focus-effect'
import { server } from '@/src/test-utils/msw/server'

const PATH = '*/api/v1/wardrobe/closet-insights'
const MEMBER_A = 'insights-member-a'
const MEMBER_B = 'insights-member-b'

let restoreToken: (() => void) | undefined

beforeAll(async () => {
  await initI18n()
  await i18n.changeLanguage('en-US')
})

afterEach(() => {
  restoreToken?.()
  restoreToken = undefined
  setMobileApplicationUserId(null)
  screenFocus.reset()
})

it('[P0] [7.32-NATIVE] clears the previous member’s detail lists while the next member’s read is pending', async () => {
  let member = MEMBER_A
  restoreToken = setMobileAccessTokenResolver(() => member)
  setMobileApplicationUserId(MEMBER_A)
  const nextRead = vi.fn()
  let release!: () => void
  const answer = new Promise<void>((resolve) => {
    release = resolve
  })

  server.use(
    http.get(PATH, async ({ request }) => {
      switch (request.headers.get('Authorization')) {
        case `Bearer ${MEMBER_A}`:
          return HttpResponse.json({
            data: {
              activeGarmentCount: 2,
              wornGarmentCount: 1,
              usagePercent: 50,
              mostWorn: [
                { garmentId: 'member-a-top', label: 'Member A top', wearCount: 3 },
              ],
              notWorn: [{ garmentId: 'member-a-jacket', label: 'Member A jacket' }],
            },
          })
        case `Bearer ${MEMBER_B}`:
          nextRead()
          await answer
          return HttpResponse.json({
            data: {
              activeGarmentCount: 0,
              wornGarmentCount: 0,
              usagePercent: null,
              mostWorn: [],
              notWorn: [],
            },
          })
        default:
          return new HttpResponse(null, { status: 401 })
      }
    })
  )

  render(
    <AppThemeProvider>
      <ClosetInsightsRoute />
    </AppThemeProvider>
  )

  const mostWorn = await screen.findByTestId('closet-insights-most-worn')
  expect(within(mostWorn).getByText('Most worn')).toBeVisible()
  expect(within(mostWorn).getByText('Member A top')).toBeVisible()
  expect(within(mostWorn).getByText('3 wears')).toBeVisible()
  const notWorn = screen.getByTestId('closet-insights-not-worn')
  expect(within(notWorn).getByText('Not worn in 30 days')).toBeVisible()
  expect(within(notWorn).getByText('Member A jacket')).toBeVisible()

  try {
    act(() => {
      member = MEMBER_B
      setMobileApplicationUserId(MEMBER_B)
    })
    await waitFor(() => expect(nextRead).toHaveBeenCalledOnce())
    expect(screen.queryByText('Member A top')).toBeNull()
    expect(screen.queryByText('Member A jacket')).toBeNull()
  } finally {
    release()
  }

  expect(await screen.findByText('No garments yet')).toBeVisible()
  expect(screen.queryByText(/of your closet this month/)).toBeNull()
})
