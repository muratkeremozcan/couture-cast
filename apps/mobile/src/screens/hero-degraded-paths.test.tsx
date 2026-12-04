// Covers the hero screen's degraded and native-only paths: a durable cache
// that refuses writes, a widget slot that maps to a named scenario, and the
// iOS accessibility-focus routes the web renderer never takes.
import type * as FocusEffectModule from '@/src/test-utils/focus-effect'
import React from 'react'
import type * as ReactNativeModule from 'react-native'
import type * as EdgeToEdgeTestUtils from '@/src/test-utils/edge-to-edge-modal'
import type * as RitualCacheModule from '@/src/lib/ritual-cache'
import { act, configure, fireEvent, screen, waitFor } from '@testing-library/react'
import { render } from 'vitest-browser-react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { http, HttpResponse } from 'msw'
import { Platform, findNodeHandle } from 'react-native'
import { createWeatherAlertPolledEvent } from '@couture/api-client/testing/deep-link-events'
import {
  EDGE_TO_EDGE_MODAL_PROPS,
  TEST_SAFE_AREA_INSETS,
  modalRenders,
  paddingBottomOf,
} from '@/src/test-utils/edge-to-edge-modal'

const { NATIVE_NODE_HANDLE } = vi.hoisted(() => ({ NATIVE_NODE_HANDLE: 4242 }))

// react-native-web throws from findNodeHandle and no-ops setAccessibilityFocus,
// so the native focus routes can only be observed by standing in for both.
vi.mock('react-native-safe-area-context', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  const { TEST_SAFE_AREA_INSETS } = await vi.importActual<typeof EdgeToEdgeTestUtils>(
    '@/src/test-utils/edge-to-edge-modal'
  )
  return { ...actual, useSafeAreaInsets: () => TEST_SAFE_AREA_INSETS }
})
const setAccessibilityFocusMock = vi.hoisted(() =>
  vi.fn<typeof ReactNativeModule.AccessibilityInfo.setAccessibilityFocus>()
)
vi.mock('react-native', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactNativeModule>()
  const { recordModalProps } = await vi.importActual<typeof EdgeToEdgeTestUtils>(
    '@/src/test-utils/edge-to-edge-modal'
  )
  return {
    ...actual,
    Modal: recordModalProps(actual.Modal),
    findNodeHandle: vi.fn(() => NATIVE_NODE_HANDLE),
    AccessibilityInfo: {
      ...actual.AccessibilityInfo,
      setAccessibilityFocus: setAccessibilityFocusMock,
    },
  }
})

let mockParams: Record<string, string> = {}
const mockSetParams = vi.fn()
const mockPush = vi.fn()

vi.mock('expo-router', async () => ({
  useLocalSearchParams: () => mockParams,
  useRouter: () => ({ setParams: mockSetParams, push: mockPush }),
  useFocusEffect: (
    await vi.importActual<typeof FocusEffectModule>('@/src/test-utils/focus-effect')
  ).useFocusEffect,
}))

vi.mock('expo-localization', () => ({
  getLocales: () => [{ languageTag: 'en-US', languageCode: 'en', regionCode: 'US' }],
}))

const mockCapture = vi.hoisted(() => vi.fn())
vi.mock('@/src/analytics/mobile-analytics', async () =>
  (await import('@/src/test-utils/mobile-analytics.js')).mobileAnalyticsModuleMock({
    capture: mockCapture,
  })
)

const { readLatestRitualCacheMock, saveRitualCacheMock } = vi.hoisted(() => ({
  readLatestRitualCacheMock: vi.fn(),
  saveRitualCacheMock: vi.fn(),
}))

// The durable cache is a storage boundary. Owning it here is what makes a
// failing write reproducible without corrupting real storage.
vi.mock('@/src/lib/ritual-cache', async (importOriginal) => {
  const actual = await importOriginal<typeof RitualCacheModule>()
  return {
    // `withoutShopThisLook` is a pure transform, not a storage boundary, so the
    // real one is kept: mocking it would hide the very stripping the screen is
    // supposed to perform before it writes.
    withoutShopThisLook: actual.withoutShopThisLook,
    // Pure key derivation, not storage: kept real so the screen keys exactly as shipped.
    ritualCacheOwner: actual.ritualCacheOwner,
    readLatestRitualCache: readLatestRitualCacheMock,
    saveRitualCache: saveRitualCacheMock,
    clearRitualMemoryCache: () => undefined,
    forgetLatestRitual: vi.fn().mockResolvedValue(undefined),
  }
})

import TabOneScreen from '@/app/(tabs)/index'
import { server } from '@/src/test-utils/msw/server'
import { mockRitualResponse } from '@/src/test-utils/msw/handlers'
import {
  setMobileAccessTokenResolver,
  setMobileApplicationUserId,
} from '@/src/lib/mobile-auth'
import { AccessibilityAnnouncerProvider } from '@/src/hooks/use-accessibility-announcer'
import i18n, { initI18n } from '@/src/lib/i18n'

function renderScreen() {
  return render(
    <AccessibilityAnnouncerProvider>
      <TabOneScreen />
    </AccessibilityAnnouncerProvider>
  )
}

describe('TabOneScreen degraded and native-only paths', () => {
  let restoreAccessTokenResolver: (() => void) | undefined

  beforeAll(async () => {
    process.env.EXPO_PUBLIC_API_BASE_URL =
      typeof window !== 'undefined' ? window.location.origin : 'https://mock-api.test'
    // The swap sheet's open and close each take a render and an MSW round trip,
    // which outran the 1000ms default during a loaded `npm run validate`
    // (3.3-MOB-HERO-21 timed out waiting for the sheet to close).
    configure({ asyncUtilTimeout: 5_000 })
    await initI18n()
  })

  beforeEach(async () => {
    mockParams = {}
    readLatestRitualCacheMock.mockResolvedValue(null)
    saveRitualCacheMock.mockResolvedValue(undefined)
    restoreAccessTokenResolver = setMobileAccessTokenResolver(() => 'session-token')
    setMobileApplicationUserId('degraded-today-member')
    await i18n.changeLanguage('en-US')
  })

  afterEach(() => {
    restoreAccessTokenResolver?.()
    restoreAccessTokenResolver = undefined
    setMobileApplicationUserId(null)
    Object.defineProperty(Platform, 'OS', { value: 'web', configurable: true })
    vi.clearAllMocks()
    vi.mocked(findNodeHandle).mockReturnValue(NATIVE_NODE_HANDLE)
  })

  it('3.3-MOB-HERO-17 still shows today’s ritual when the durable cache refuses the write', async () => {
    // Offline resilience is a nice-to-have; failing to persist it must never
    // cost the user the recommendation they already fetched.
    saveRitualCacheMock.mockRejectedValue(new Error('quota exceeded'))

    await renderScreen()

    await waitFor(() => {
      expect(screen.getByTestId('today-outfit-slot-0')).toHaveAccessibleName(
        /trench coat/i
      )
    })
    expect(screen.queryByTestId('hero-error-state')).toBeNull()
    await waitFor(() => {
      expect(saveRitualCacheMock).toHaveBeenCalled()
    })
  })

  it('3.3-MOB-HERO-18 keeps a garment swap applied when the cache write fails', async () => {
    saveRitualCacheMock.mockRejectedValue(new Error('quota exceeded'))

    await renderScreen()
    await waitFor(() => {
      expect(screen.getByTestId('today-outfit-slot-0')).toHaveAccessibleName(
        /trench coat/i
      )
    })

    fireEvent.click(screen.getByTestId('today-outfit-slot-0'))
    await waitFor(() => {
      expect(screen.getByTestId('today-outfit-swap')).toBeTruthy()
    })
    fireEvent.click(screen.getByTestId('today-outfit-swap-option-1'))

    await waitFor(() => {
      expect(screen.getByTestId('today-outfit-slot-0')).toHaveAccessibleName(
        /denim jacket/i
      )
    })
    expect(mockCapture).toHaveBeenCalledWith(
      'hero_interaction',
      expect.objectContaining({ interactionType: 'garment_swap' })
    )
  })

  it('3.3-MOB-HERO-19 hydrates a named widget slot into its scenario', async () => {
    // now/next slots resolve against the clock; am/pm/evening name a scenario
    // outright and take a different branch of the widget handler.
    mockParams = { source: 'widget', size: 'small', slot: 'evening' }

    await renderScreen()

    fireEvent.click(await screen.findByTestId('today-outfit-details'))
    await waitFor(() => {
      expect(screen.getByTestId('today-outfit-slot-0')).toHaveAccessibleName(
        /merino sweater/i
      )
    })
    expect(mockCapture).toHaveBeenCalledWith(
      'hero_interaction',
      expect.objectContaining({ interactionType: 'widget_tap', slot: 'evening' })
    )
  })

  it('3.3-MOB-HERO-20 moves native accessibility focus to a deep-linked weather alert', async () => {
    // On iOS the alert is reached by measuring its layout and moving the
    // VoiceOver cursor, which is a completely different route from the web
    // renderer's element.focus().
    Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true })
    mockParams = { source: 'notification', type: 'severe_weather', alertId: 'alert-777' }
    server.use(
      http.get('*/api/v1/events/poll', () =>
        HttpResponse.json({
          events: [createWeatherAlertPolledEvent('alert-777', 'test-user-id')],
          nextSince: '2026-07-24T17:29:00.000Z',
        })
      )
    )

    await renderScreen()

    await waitFor(() => {
      expect(screen.getByTestId('severe-weather-alert-focused')).toBeTruthy()
    })
    expect(screen.getByText('A severe thunderstorm warning is active.')).toBeTruthy()
    await waitFor(() => {
      expect(setAccessibilityFocusMock).toHaveBeenCalledWith(NATIVE_NODE_HANDLE)
    })
  })

  it('7.9-NAT-INSET-003 insets the deep-linked Home alert 16 from each edge, the shared tab body inset', async () => {
    mockParams = { source: 'notification', type: 'severe_weather', alertId: 'alert-777' }
    server.use(
      http.get('*/api/v1/events/poll', () =>
        HttpResponse.json({
          events: [createWeatherAlertPolledEvent('alert-777', 'test-user-id')],
          nextSince: '2026-07-24T17:29:00.000Z',
        })
      )
    )

    await renderScreen()

    const alert = await screen.findByTestId('severe-weather-alert-focused')
    const frame = screen.getByTestId('hero-experience-scrollview').getBoundingClientRect()
    const card = alert.getBoundingClientRect()
    expect(card.left - frame.left).toBeCloseTo(16, 0)
    expect(frame.right - card.right).toBeCloseTo(16, 0)
  })

  it('3.3-MOB-HERO-21 moves native accessibility focus into the swap sheet', async () => {
    Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true })

    await renderScreen()
    await waitFor(() => {
      expect(screen.getByTestId('today-outfit-slot-0')).toHaveAccessibleName(
        /trench coat/i
      )
    })

    fireEvent.click(screen.getByTestId('today-outfit-slot-0'))

    await waitFor(() => {
      expect(screen.getByTestId('today-outfit-swap')).toBeTruthy()
    })
    await waitFor(() => {
      expect(setAccessibilityFocusMock).toHaveBeenCalledWith(NATIVE_NODE_HANDLE)
    })
    // The sheet must still be dismissible after the native focus attempt.
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    await waitFor(() => {
      expect(screen.queryByTestId('today-outfit-swap')).toBeNull()
    })
  })

  it('R52 the swap sheet covers the system bars and stays above the gesture bar', async () => {
    await renderScreen()
    await waitFor(() => {
      expect(screen.getByTestId('today-outfit-slot-0')).toHaveAccessibleName(
        /trench coat/i
      )
    })
    fireEvent.click(screen.getByTestId('today-outfit-slot-0'))
    await waitFor(() => {
      expect(screen.getByTestId('today-outfit-swap')).toBeTruthy()
    })
    expect(modalRenders.filter((props) => props.visible).at(-1)).toMatchObject({
      ...EDGE_TO_EDGE_MODAL_PROPS,
      transparent: true,
    })
    expect(paddingBottomOf(screen.getByTestId('today-outfit-swap'))).toBe(
      16 + TEST_SAFE_AREA_INSETS.bottom
    )
  })

  it('3.3-MOB-HERO-22 ignores a superseded ritual load that fails after a newer one succeeded', async () => {
    // Switching language starts a second load. If the first one then fails,
    // its error must not replace the recommendations already on screen; otherwise
    // a slow, dead request retroactively blanks a good render.
    let releaseSupersededLoad: () => void = () => undefined
    let supersededLoadAnswered = false
    const supersededLoadGate = new Promise<void>((resolve) => {
      releaseSupersededLoad = resolve
    })
    server.use(
      http.get('*/api/v1/ritual', async ({ request }) => {
        if (new URL(request.url).searchParams.get('locale') === 'en-US') {
          await supersededLoadGate
          supersededLoadAnswered = true
          return new HttpResponse(null, { status: 503 })
        }
        return HttpResponse.json(mockRitualResponse)
      })
    )

    await renderScreen()
    await act(async () => {
      await i18n.changeLanguage('tr-TR')
    })
    await waitFor(() => {
      expect(screen.getByTestId('today-outfit-slot-0')).toHaveAccessibleName(/trençkot/i)
    })

    releaseSupersededLoad()
    await waitFor(() => {
      expect(supersededLoadAnswered).toBe(true)
    })

    expect(screen.queryByTestId('hero-error-state')).toBeNull()
    expect(screen.getByTestId('today-outfit-slot-0')).toHaveAccessibleName(/trençkot/i)
  })
})
