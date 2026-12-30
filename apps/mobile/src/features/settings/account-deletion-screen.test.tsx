// Learning path Step 129: Delete my account.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-129-delete-my-account
// Story 8.17: the native deletion screen and the Account row that opens it.
import type { ReactNode } from 'react'
import { act, render, screen, waitFor } from '@testing-library/react'
import { run as runAxe } from 'axe-core'
import { Linking } from 'react-native'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { userEvent } from 'vitest/browser'
import type * as ApiClient from '@couture/api-client'
import type * as ReactNativeModule from 'react-native'
import { liveColorScheme } from '@/src/test-utils/live-color-scheme'
import type * as MobileApiClient from '@/src/lib/api-client'
import { AccessibilityAnnouncerProvider } from '@/src/hooks/use-accessibility-announcer'
import i18n, { initI18n } from '@/src/lib/i18n'
import {
  setMobileAccessTokenResolver,
  setMobileApplicationUserId,
} from '@/src/lib/mobile-auth'
import { expectReachableWithKeyboard } from '@/src/test-utils/keyboard-scroll'
import { NativeSignInError } from '@/src/lib/native-signin-error'
import AccountDeletionRoute from '../../../app/settings-account-delete'
import { AccountDeletionRow } from './account-deletion-row'

const RECEIPT = {
  reference: '3f0b5a54-7a53-4e6e-9f43-0d3b4a1c9b11',
  state: 'in_progress' as const,
  requestedAt: '2026-12-26T12:00:00.000Z',
  completeBy: '2027-01-02T12:00:00.000Z',
  completedAt: null,
}
const EMAIL = 'member@synthetic.test'

const calls = vi.hoisted(() => ({
  notice: vi.fn(),
  submit: vi.fn(),
  send: vi.fn(),
  verify: vi.fn(),
  finish: vi.fn(),
  remember: vi.fn(),
  forget: vi.fn(),
  recover: vi.fn(),
  createClient: vi.fn((options: unknown) => options),
  router: {
    push: vi.fn(),
    back: vi.fn(),
    replace: vi.fn(),
    dismissTo: vi.fn(),
    canGoBack: vi.fn(() => true),
  },
  options: [] as Record<string, unknown>[],
}))
vi.mock('@couture/api-client', async (importOriginal) => ({
  ...(await importOriginal<typeof ApiClient>()),
  fetchAccountDeletionNotice: calls.notice,
  submitAccountDeletion: calls.submit,
}))
vi.mock('@/src/lib/api-client', async (importOriginal) => ({
  ...(await importOriginal<typeof MobileApiClient>()),
  createMobileApiClient: calls.createClient,
}))
vi.mock('@/src/lib/native-session', () => ({
  sendNativeDeletionCode: calls.send,
  verifyNativeDeletionCode: calls.verify,
}))
vi.mock('@/src/lib/pending-deletion', () => ({
  finishNativeDeletion: calls.finish,
  rememberNativeDeletion: calls.remember,
  forgetNativeDeletion: calls.forget,
  recoverNativeDeletion: calls.recover,
}))
vi.mock('react-native', async (importOriginal) => {
  const { liveColorScheme: live } = await import('@/src/test-utils/live-color-scheme.js')
  return {
    ...(await importOriginal<typeof ReactNativeModule>()),
    useColorScheme: live.useColorScheme,
  }
})
vi.mock('@/components/keyboard-scroll', async (original) =>
  (await import('@/src/test-utils/keyboard-scroll.js')).marked(await original())
)
vi.mock('expo-localization', () => ({
  getLocales: () => [{ languageTag: 'en-US', languageCode: 'en', regionCode: 'US' }],
}))
vi.mock('expo-router', () => ({
  router: calls.router,
  Stack: {
    Screen: ({ options }: { options: Record<string, unknown> }) => {
      calls.options.push(options)
      return null
    },
  },
}))

const wrapper = ({ children }: { children: ReactNode }) => (
  <AccessibilityAnnouncerProvider>{children}</AccessibilityAnnouncerProvider>
)
const open = () => render(<AccountDeletionRoute />, { wrapper })
const tap = async (testID: string) => userEvent.click(await screen.findByTestId(testID))

async function openCodeStep() {
  const view = open()
  await tap('account-deletion-continue')
  await screen.findByTestId('account-deletion-code')
  return view
}

async function enterCode(code = '123456') {
  await userEvent.fill(screen.getByTestId('account-deletion-code'), code)
  await tap('account-deletion-confirm')
}

const findError = async (text: string) =>
  waitFor(() =>
    expect(screen.getByTestId('account-deletion-error')).toHaveTextContent(text)
  )

/**
 * Both schemes: axe (contrast included) and the 44-point touch target. Native owns the page
 * landmarks, so only the screen's own rules apply.
 */
async function expectAccessible(container: HTMLElement) {
  const pages = new Set<string>()
  for (const scheme of ['light', 'dark'] as const) {
    act(() => liveColorScheme.set(scheme))
    const page = screen.getByTestId('account-deletion-screen')
    pages.add(getComputedStyle(page).backgroundColor)
    await expectAccessibleNow(container)
  }
  // Two different pages were checked, one per scheme.
  expect(pages.size).toBe(2)
  act(() => liveColorScheme.set('light'))
}

async function expectAccessibleNow(container: HTMLElement) {
  const { violations } = await runAxe(container, {
    rules: { region: { enabled: false }, 'page-has-heading-one': { enabled: false } },
  })
  expect(violations.map(({ id, nodes }) => [id, nodes.map((n) => n.html)])).toEqual([])
  container
    .querySelectorAll('[role="button"], [role="link"], [role="checkbox"], input')
    .forEach((control) =>
      expect(control.getBoundingClientRect().height).toBeGreaterThanOrEqual(44)
    )
}

let restoreToken: () => void
beforeAll(async () => {
  await initI18n()
})
beforeEach(async () => {
  await i18n.changeLanguage('en-US')
  calls.options.length = 0
  for (const mock of [
    calls.notice,
    calls.submit,
    calls.send,
    calls.verify,
    calls.finish,
    calls.remember,
    calls.forget,
    calls.recover,
  ])
    mock.mockReset()
  for (const mock of Object.values(calls.router)) mock.mockClear()
  calls.createClient.mockClear()
  calls.notice.mockResolvedValue({ kind: 'none' })
  calls.send.mockResolvedValue(EMAIL)
  calls.verify.mockResolvedValue({ accessToken: 'coded-bearer', principal: 'auth-a' })
  calls.submit.mockResolvedValue({ kind: 'accepted', receipt: RECEIPT })
  calls.recover.mockResolvedValue(null)
  calls.remember.mockResolvedValue(true)
  restoreToken = setMobileAccessTokenResolver(() => 'member-bearer')
  act(() => setMobileApplicationUserId('member-a'))
})
afterEach(() => {
  restoreToken()
  act(() => setMobileApplicationUserId(null))
})

describe('native account deletion (Story 8.17)', () => {
  it('[8.17-NAT-01] the Account row opens the screen for a signed-in member only', async () => {
    render(<AccountDeletionRow />)
    await tap('account-delete-row')
    expect(calls.router.push).toHaveBeenCalledWith('/settings-account-delete')
    act(() => setMobileApplicationUserId(null))
    expect(screen.queryByTestId('account-delete-row')).toBeNull()
  })

  it('[8.17-NAT-02] explains first and changes nothing until a code is confirmed', async () => {
    const { container } = open()
    await screen.findByTestId('account-deletion-continue')
    expect(screen.getByTestId('account-deletion-timing')).toHaveTextContent(
      'within 7 days'
    )
    expect(screen.getByTestId('account-deletion-timing')).toHaveTextContent(
      'The law can require us to keep an item for longer'
    )
    expect(screen.getByRole('heading', { name: 'What we delete' })).toBeVisible()
    expect(screen.getByRole('heading', { name: 'What we keep, and why' })).toBeVisible()
    await expectAccessible(container)
    await tap('account-deletion-cancel')
    expect(calls.router.back).toHaveBeenCalled()
    expect(calls.send).not.toHaveBeenCalled()
    expect(calls.submit).not.toHaveBeenCalled()
  })

  it('[8.17-NAT-03] one button proves the code, deletes, signs out and shows the link', async () => {
    const openURL = vi.spyOn(Linking, 'openURL').mockResolvedValue(undefined)
    const { container } = await openCodeStep()
    expect(screen.getByTestId('account-deletion-code-sent')).toHaveTextContent(EMAIL)
    // The step says what happened and is ready to type.
    expect(screen.getByTestId('account-deletion-code')).toHaveFocus()
    await waitFor(() =>
      expect(document.getElementById('a11y-live-announcer')).toHaveTextContent(EMAIL)
    )
    await expectAccessible(container)
    await enterCode()
    expect(await screen.findByTestId('account-deletion-receipt')).toHaveTextContent(
      'January 2, 2027'
    )
    expect(screen.getByTestId('account-deletion-receipt')).toHaveTextContent(
      'The law can require us to keep an item for longer'
    )
    expect(calls.verify).toHaveBeenCalledWith(EMAIL, '123456')
    expect(calls.createClient).toHaveBeenLastCalledWith({ accessToken: 'coded-bearer' })
    expect(calls.finish).toHaveBeenCalledWith({
      reference: calls.submit.mock.calls[0]![1] as string,
      owner: 'member-a',
      principal: 'auth-a',
      sentAt: expect.any(Number) as number,
    })
    const url = `https://couture-cast-web.vercel.app/account-deletion/status#${RECEIPT.reference}`
    expect(screen.getByTestId('account-deletion-status-link')).toHaveTextContent(url)
    await tap('account-deletion-open-status')
    expect(openURL).toHaveBeenCalledWith(url)
    // Nothing leads back to a screen of the deleted account.
    expect(calls.options.at(-1)).toMatchObject({
      title: 'Your account is being deleted',
      headerBackVisible: false,
      gestureEnabled: false,
    })
    await expectAccessible(container)
    await tap('account-deletion-done')
    expect(calls.router.dismissTo).toHaveBeenCalledWith('/')
  })

  it('[8.17-NAT-04] keeps the final screen after the session it ended is gone', async () => {
    let answer!: (value: unknown) => void
    calls.submit.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    await openCodeStep()
    await enterCode()
    act(() => setMobileApplicationUserId(null))
    expect(screen.getByTestId('account-deletion-confirm')).toHaveTextContent('Deleting')
    await act(async () => {
      answer({ kind: 'accepted', receipt: RECEIPT })
      await Promise.resolve()
    })
    expect(await screen.findByTestId('account-deletion-receipt')).toBeVisible()
  })

  it('[8.17-NAT-05] a wrong code deletes nothing and is announced', async () => {
    calls.verify.mockRejectedValueOnce(new NativeSignInError('code_invalid', 'wrong'))
    const { container } = await openCodeStep()
    await enterCode('000000')
    await findError('Nothing was deleted')
    await expectAccessible(container)
    await waitFor(() =>
      expect(document.getElementById('a11y-live-announcer')).toHaveTextContent(
        'Nothing was deleted'
      )
    )
    expect(calls.submit).not.toHaveBeenCalled()
    expect(calls.finish).not.toHaveBeenCalled()
  })

  it('[8.17-NAT-06] a repeat after a lost answer reuses the code session and the reference', async () => {
    calls.submit.mockResolvedValueOnce({ kind: 'unavailable' })
    await openCodeStep()
    await enterCode()
    await findError('Try again soon')
    await tap('account-deletion-confirm')
    await screen.findByTestId('account-deletion-receipt')
    expect(calls.verify).toHaveBeenCalledTimes(1)
    const [first, second] = calls.submit.mock.calls.map((call) => call[1] as string)
    expect(first).toMatch(/^[0-9a-f-]{36}$/)
    expect(second).toBe(first)
  })

  it('[8.17-NAT-07] an old code asks for a new one, which is verified afresh', async () => {
    calls.submit.mockResolvedValueOnce({ kind: 'code_required' })
    await openCodeStep()
    await enterCode()
    await findError('more than 10 minutes old')
    await tap('account-deletion-send-another')
    await waitFor(() =>
      expect(screen.getByTestId('account-deletion-code')).toHaveValue('')
    )
    await enterCode()
    await screen.findByTestId('account-deletion-receipt')
    expect(calls.send).toHaveBeenCalledTimes(2)
    expect(calls.verify).toHaveBeenCalledTimes(2)
  })

  it('[8.17-NAT-08] a used reference is replaced once', async () => {
    calls.submit.mockResolvedValueOnce({ kind: 'reference_taken' })
    await openCodeStep()
    await enterCode()
    await screen.findByTestId('account-deletion-receipt')
    const [first, second] = calls.submit.mock.calls.map((call) => call[1] as string)
    expect(second).not.toBe(first)
  })

  it.each([
    ['app_store', 'App Store', 'https://apps.apple.com/account/subscriptions'],
    ['play_store', 'Google Play', 'https://play.google.com/store/account/subscriptions'],
  ])('[8.17-NAT-09] a live %s plan needs the tick first', async (store, name, href) => {
    const openURL = vi.spyOn(Linking, 'openURL').mockResolvedValue(undefined)
    calls.notice.mockResolvedValue({ kind: 'store', store })
    const { container } = open()
    expect(await screen.findByTestId('account-deletion-store-plan')).toHaveTextContent(
      `Your ${name} subscription is active`
    )
    await tap('account-deletion-open-store')
    expect(openURL).toHaveBeenCalledWith(href)
    const next = screen.getByTestId('account-deletion-continue')
    expect(next).toHaveAttribute('aria-disabled', 'true')
    await tap('account-deletion-understand')
    expect(screen.getByRole('checkbox', { name: 'I understand' })).toBeChecked()
    expect(next).not.toHaveAttribute('aria-disabled', 'true')
    await expectAccessible(container)
  })

  it('[8.17-NAT-10] a website plan says it ends without a refund', async () => {
    calls.notice.mockResolvedValue({ kind: 'web' })
    open()
    expect(await screen.findByTestId('account-deletion-web-plan')).toHaveTextContent(
      'do not refund'
    )
  })

  it('[8.17-NAT-11] never offers Continue while the plan is unknown', async () => {
    calls.notice.mockRejectedValueOnce(new Error('offline'))
    open()
    await findError('could not load')
    expect(screen.queryByTestId('account-deletion-continue')).toBeNull()
    await tap('account-deletion-retry')
    expect(await screen.findByTestId('account-deletion-continue')).toBeVisible()
  })

  it('[8.17-NAT-25] writes the reference and the owner down before the request leaves', async () => {
    calls.submit.mockImplementation(() => {
      expect(calls.remember).toHaveBeenCalledTimes(1)
      return Promise.resolve({ kind: 'code_required' })
    })
    await openCodeStep()
    await enterCode()
    await findError('more than 10 minutes old')
    expect(calls.remember).toHaveBeenCalledWith(
      expect.objectContaining({ owner: 'member-a', principal: 'auth-a' })
    )
    expect(calls.forget).toHaveBeenCalledExactlyOnceWith(calls.submit.mock.calls[0]![1])
  })

  it('[8.17-NAT-32] sends nothing when the phone cannot keep the record', async () => {
    calls.remember.mockResolvedValueOnce(false)
    await openCodeStep()
    await enterCode()
    expect(await screen.findByTestId('account-deletion-error')).toBeVisible()
    expect(calls.submit).not.toHaveBeenCalled()
  })

  it('[8.17-NAT-26] shows the receipt after a restart lost the answer', async () => {
    const pending = { reference: RECEIPT.reference, owner: 'member-a' }
    restoreToken()
    restoreToken = setMobileAccessTokenResolver(() => undefined)
    act(() => setMobileApplicationUserId(null))
    calls.recover.mockResolvedValue({ pending, receipt: RECEIPT })
    open()
    expect(await screen.findByTestId('account-deletion-receipt')).toBeVisible()
    expect(calls.finish).toHaveBeenCalledExactlyOnceWith(pending)
  })

  it('[8.17-NAT-12] a signed-out person is sent to sign in', async () => {
    restoreToken()
    restoreToken = setMobileAccessTokenResolver(() => undefined)
    act(() => setMobileApplicationUserId(null))
    open()
    await tap('account-deletion-sign-in')
    expect(calls.router.push).toHaveBeenCalledWith('/signin')
    expect(calls.notice).not.toHaveBeenCalled()
  })

  it('keeps the code and the last button reachable while the keyboard is open', async () => {
    await openCodeStep()
    expectReachableWithKeyboard(
      screen.getByTestId('account-deletion-code'),
      screen.getByTestId('account-deletion-confirm')
    )
  })
})
