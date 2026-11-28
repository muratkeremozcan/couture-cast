// Learning path Step 89: Closet insights.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-89-closet-insights
// Test design: _bmad-output/test-artifacts/test-design-7-32-closet-insights.md.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { router } from 'expo-router'
import { http, HttpResponse } from 'msw'
import { AppState } from 'react-native'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import type * as MobileApiClientModule from '@/src/lib/api-client'
import type * as MemberSessionModule from '@/src/lib/member-session'

vi.mock('expo-localization', () => ({
  getLocales: () => [{ languageTag: 'en-US', languageCode: 'en', regionCode: 'US' }],
}))
vi.mock('expo-router', async () => ({
  Stack: { Screen: () => null },
  router: { push: vi.fn(), replace: vi.fn() },
  useFocusEffect: (await import('../../test-utils/focus-effect.js')).useFocusEffect,
}))
vi.mock('@expo/vector-icons/FontAwesome', () => ({ default: () => null }))
vi.mock('@/src/lib/member-session', async (importOriginal) => {
  const actual = await importOriginal<typeof MemberSessionModule>()
  return { ...actual, useMemberSessionState: vi.fn(actual.useMemberSessionState) }
})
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
import { useMemberSessionState } from '@/src/lib/member-session'
import {
  setMobileAccessTokenResolver,
  setMobileApplicationUserId,
} from '@/src/lib/mobile-auth'
import { notifyWardrobeChanged } from '@/src/lib/wardrobe-changes'
import { AppThemeProvider } from '@/src/theme/theme-context'
import { screenFocus } from '@/src/test-utils/focus-effect'
import { server } from '@/src/test-utils/msw/server'

const PATH = '*/api/v1/wardrobe/closet-insights'
const MEMBER_A = 'insights-member-a'
const MEMBER_B = 'insights-member-b'
const populated = {
  data: {
    activeGarmentCount: 2,
    wornGarmentCount: 1,
    usagePercent: 50,
    mostWorn: [{ garmentId: 'member-a-top', label: 'Member A top', wearCount: 3 }],
    notWorn: [{ garmentId: 'member-a-jacket', label: 'Member A jacket' }],
  },
}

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
  vi.restoreAllMocks()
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
          return HttpResponse.json(populated)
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
  vi.mocked(router.push).mockClear()
  fireEvent.click(within(mostWorn).getByTestId('closet-insights-garment-member-a-top'))
  expect(router.push).toHaveBeenCalledWith({
    pathname: '/wardrobe-garment',
    params: { id: 'member-a-top' },
  })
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
  expect(screen.queryByText(/of your closet in the last 30 days/)).toBeNull()
})

it('[P0] [7.32-PRIVATE] hides prior native insights during a same-member focus recheck that denies access', async () => {
  restoreToken = setMobileAccessTokenResolver(() => MEMBER_A)
  setMobileApplicationUserId(MEMBER_A)
  const recheck = vi.fn()
  let refreshed = false
  let release!: () => void
  const answer = new Promise<void>((resolve) => {
    release = resolve
  })
  server.use(
    http.get(PATH, async ({ request }) => {
      if (request.headers.get('Authorization') !== `Bearer ${MEMBER_A}`) {
        return new HttpResponse(null, { status: 401 })
      }
      if (!refreshed) return HttpResponse.json(populated)
      recheck()
      await answer
      return new HttpResponse(null, { status: 403 })
    })
  )

  render(
    <AppThemeProvider>
      <ClosetInsightsRoute />
    </AppThemeProvider>
  )

  expect(await screen.findByText('Member A top')).toBeVisible()
  try {
    refreshed = true
    act(() => {
      screenFocus.set(false)
      screenFocus.set(true)
    })
    await waitFor(() => expect(recheck).toHaveBeenCalledOnce())
    expect(screen.queryByText('Member A top')).toBeNull()
    expect(screen.queryByText('Member A jacket')).toBeNull()
    expect(screen.getByText(/loading closet insights/i)).toBeVisible()
  } finally {
    release()
  }

  expect(await screen.findByText('Closet insights are unavailable.')).toBeVisible()
  expect(screen.queryByTestId('closet-insights-most-worn')).toBeNull()
  expect(screen.queryByTestId('closet-insights-not-worn')).toBeNull()
})

it('[7.32-NATIVE] retries, keeps the empty ranking readable, and refreshes after wardrobe and foreground changes', async () => {
  restoreToken = setMobileAccessTokenResolver(() => MEMBER_A)
  setMobileApplicationUserId(MEMBER_A)
  const appState = vi.spyOn(AppState, 'addEventListener')
  const unworn = {
    activeGarmentCount: 1,
    wornGarmentCount: 0,
    usagePercent: 0,
    mostWorn: [],
    notWorn: [{ garmentId: 'member-a-jacket', label: 'Member A jacket' }],
  }
  let reply: Response = new HttpResponse(null, { status: 503 })
  server.use(http.get(PATH, () => reply.clone()))
  render(
    <AppThemeProvider>
      <ClosetInsightsRoute />
    </AppThemeProvider>
  )

  expect(await screen.findByText('Could not load closet insights.')).toBeVisible()
  reply = HttpResponse.json({ data: unworn })
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  const mostWorn = await screen.findByTestId('closet-insights-most-worn')
  expect(within(mostWorn).getByText('None yet')).toBeVisible()
  expect(screen.getByText('You wore 0% of your closet in the last 30 days')).toBeVisible()
  reply = HttpResponse.json(populated)
  act(() => notifyWardrobeChanged())
  expect(await screen.findByText('Member A top')).toBeVisible()

  reply = HttpResponse.json({ data: unworn })
  const onForeground = appState.mock.calls.findLast(([event]) => event === 'change')?.[1]
  expect(onForeground).toBeDefined()
  act(() => onForeground?.('active'))
  expect(
    await screen.findByText('You wore 0% of your closet in the last 30 days')
  ).toBeVisible()
  expect(screen.queryByText('Member A top')).toBeNull()
})

it('[7.32-PRIVATE] denies access on a direct native visit signed out', async () => {
  restoreToken = setMobileAccessTokenResolver(() => undefined)
  render(
    <AppThemeProvider>
      <ClosetInsightsRoute />
    </AppThemeProvider>
  )

  expect(await screen.findByText('Closet insights are unavailable.')).toBeVisible()
  expect(screen.queryByTestId('closet-insights-most-worn')).toBeNull()
})

it('[7.32-NATIVE] delegates the retry to native session recovery', () => {
  const retrySession = vi.fn()
  vi.mocked(useMemberSessionState).mockReturnValueOnce(['unavailable', retrySession])
  render(
    <AppThemeProvider>
      <ClosetInsightsRoute />
    </AppThemeProvider>
  )

  expect(screen.getByText('Could not load closet insights.')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(retrySession).toHaveBeenCalledOnce()
})
