// The Android keyboard covered "Verify code" on the signup screen, and the screen did not scroll.
import { createElement, type ComponentType } from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import type * as ReactNative from 'react-native'
import { beforeEach, describe, expect, it, vi } from 'vitest'

type Props = Record<string, unknown>
const rendered = vi.hoisted(() => ({
  keyboardView: {} as Record<string, unknown>,
  scrollView: {} as Record<string, unknown>,
}))

vi.mock('react-native', async (original) => {
  const actual = await original<typeof ReactNative>()
  const record =
    (name: keyof typeof rendered, Real: unknown, testID: string) => (props: Props) => {
      rendered[name] = props
      return createElement(Real as ComponentType<Props>, { testID, ...props })
    }
  return {
    ...actual,
    KeyboardAvoidingView: record(
      'keyboardView',
      actual.KeyboardAvoidingView,
      'keyboard-view'
    ),
    ScrollView: record('scrollView', actual.ScrollView, 'scroll-view'),
  }
})
vi.mock('expo-router', () => ({ router: {}, useLocalSearchParams: () => ({}) }))

import { SignupScreen } from './signup-screen'

const HEADER = 80

describe('the signup form while the keyboard is open', () => {
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, HEADER, 400, 800)
    )
  })

  it('ends above the keyboard, below its header', async () => {
    render(<SignupScreen />)
    expect(screen.getByTestId('keyboard-view')).toContainElement(
      screen.getByTestId('signup-submit')
    )
    expect(rendered.keyboardView.behavior).toBe('padding')
    await waitFor(() => expect(rendered.keyboardView.keyboardVerticalOffset).toBe(HEADER))
  })

  it('scrolls, and its button answers the first tap', () => {
    render(<SignupScreen />)
    expect(screen.getByTestId('signup-screen')).toContainElement(
      screen.getByTestId('signup-submit')
    )
    expect(rendered.scrollView.testID).toBe('signup-screen')
    expect(rendered.scrollView.keyboardShouldPersistTaps).toBe('handled')
  })
})
