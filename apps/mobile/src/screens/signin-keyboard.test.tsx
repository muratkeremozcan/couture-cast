// On the smallest phone the Android keyboard covered "Verify code", and sign-in did not scroll.
import { createElement, type ComponentType } from 'react'
import type * as ReactNative from 'react-native'
import { userEvent } from 'vitest/browser'
import { render, screen } from '@testing-library/react'
import { beforeAll, describe, expect, it, vi } from 'vitest'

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
vi.mock('@/src/lib/native-session', () => ({
  rememberEmailFinishStep: vi.fn(),
  requestNativeOtp: vi.fn().mockResolvedValue(undefined),
  verifyNativeOtp: vi.fn(),
  startNativeGoogleSignIn: vi.fn(),
}))
vi.mock('expo-router', () => ({
  router: { back: vi.fn(), replace: vi.fn(), push: vi.fn() },
  useLocalSearchParams: () => ({}),
}))
vi.mock('expo-localization', () => ({
  getCalendars: () => [{ timeZone: 'America/Chicago' }],
  getLocales: () => [{ languageTag: 'en-US' }],
}))

import i18n, { initI18n } from '@/src/lib/i18n'
import SignInScreen from '../../app/signin'

beforeAll(async () => {
  await initI18n()
  await i18n.changeLanguage('en-US')
})

describe('sign-in while the keyboard is open', () => {
  it('ends above the keyboard, with "Verify code" inside the scrolling part', async () => {
    render(<SignInScreen />)
    await userEvent.fill(screen.getByTestId('signin-email-input'), 'member@example.test')
    await userEvent.click(screen.getByTestId('signin-submit'))
    await screen.findByTestId('signin-code-input')
    const verify = screen.getByTestId('signin-submit')

    expect(verify).toHaveTextContent('Verify code')
    expect(screen.getByTestId('keyboard-view')).toContainElement(verify)
    expect(keyboardView.props.behavior).toBe('padding')
    const form = screen.getByTestId('signin-screen')
    expect(form).toContainElement(verify)
    expect(getComputedStyle(form).overflowY).toBe('auto')
  })
})
