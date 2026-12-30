// The Android keyboard covered "Save location" in Places, and the screen did not scroll.
import { createElement, type ComponentType } from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import type * as ReactNative from 'react-native'
import { userEvent } from 'vitest/browser'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

type Props = Record<string, unknown>
const keyboardView = vi.hoisted(() => ({ props: {} as Record<string, unknown> }))

vi.mock('react-native', async (original) => {
  const actual = await original<typeof ReactNative>()
  return {
    ...actual,
    KeyboardAvoidingView: (props: Props) => {
      keyboardView.props = props
      const Real = actual.KeyboardAvoidingView as ComponentType<Props>
      return createElement(Real, { testID: 'keyboard-view', ...props })
    },
  }
})
vi.mock('expo-localization', () => ({
  getLocales: () => [{ languageTag: 'en-US', languageCode: 'en', regionCode: 'US' }],
}))
vi.mock('expo-router', () => ({
  router: { back: vi.fn(), canGoBack: () => true, push: vi.fn() },
}))

import { AccessibilityAnnouncerProvider } from '@/src/hooks/use-accessibility-announcer'
import i18n, { initI18n } from '@/src/lib/i18n'
import { setMobileAccessTokenResolver } from '@/src/lib/mobile-auth'
import { locationCandidate } from '@/src/test-utils/locations'
import { server } from '@/src/test-utils/msw/server'
import { LocationsScreen } from './locations-screen'

const HEADER = 80

describe('the form in Places while the keyboard is open', () => {
  let restoreAccessToken: () => void
  const originalBaseUrl = process.env.EXPO_PUBLIC_API_BASE_URL

  beforeAll(async () => {
    await initI18n()
    await i18n.changeLanguage('en-US')
  })

  beforeEach(() => {
    process.env.EXPO_PUBLIC_API_BASE_URL = window.location.origin
    restoreAccessToken = setMobileAccessTokenResolver(() => 'session-token')
    server.use(
      http.get('*/api/v1/locations', () => HttpResponse.json({ data: [] })),
      http.get('*/api/v1/locations/search', () =>
        HttpResponse.json({ data: [locationCandidate()] })
      )
    )
  })

  afterEach(() => {
    restoreAccessToken()
    if (originalBaseUrl === undefined) delete process.env.EXPO_PUBLIC_API_BASE_URL
    else process.env.EXPO_PUBLIC_API_BASE_URL = originalBaseUrl
    vi.restoreAllMocks()
  })

  it('ends above the keyboard and below its header, with Save inside the scrolling part', async () => {
    render(
      <AccessibilityAnnouncerProvider>
        <LocationsScreen />
      </AccessibilityAnnouncerProvider>
    )
    await userEvent.fill(await screen.findByTestId('locations-search-input'), 'Chicago')
    await userEvent.click(await screen.findByTestId('location-search-option-0'))
    const save = await screen.findByTestId('location-save-button')

    expect(screen.getByTestId('keyboard-view')).toContainElement(save)
    expect(screen.getByTestId('locations-screen')).toContainElement(save)
    expect(keyboardView.props.behavior).toBe('padding')
  })

  it('leaves out the header above it when it measures the keyboard', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, HEADER, 400, 800)
    )
    render(
      <AccessibilityAnnouncerProvider>
        <LocationsScreen />
      </AccessibilityAnnouncerProvider>
    )
    await waitFor(() => expect(keyboardView.props.keyboardVerticalOffset).toBe(HEADER))
  })
})
