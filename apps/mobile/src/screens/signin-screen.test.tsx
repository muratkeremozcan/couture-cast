// Learning path Step 43: Realtime engagement and push notifications.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-43-realtime-engagement-and-push-notifications
// Story 6.5: native sign-in tells denial, a wrong code and a temporary failure apart.
import { fireEvent, screen } from '@testing-library/react'
import { render } from 'vitest-browser-react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n, { initI18n } from '../lib/i18n'
import { installShareCardOpenerTrace } from '../lib/share-card-presentation-trace'

const auth = vi.hoisted(() => ({ request: vi.fn(), verify: vi.fn() }))
vi.mock('../lib/native-session', () => ({
  // Story 8.1: the shared email code form records the finish-step door.
  rememberEmailFinishStep: vi.fn(),
  requestNativeOtp: auth.request,
  verifyNativeOtp: auth.verify,
}))
vi.mock('expo-router', () => ({
  router: { back: vi.fn(), replace: vi.fn() },
  useLocalSearchParams: () => ({}),
}))
vi.mock('expo-localization', () => ({
  getCalendars: () => [{ timeZone: 'America/Chicago' }],
  getLocales: () => [{ languageTag: 'en-US' }],
}))
import { NativeSignInError } from '../lib/native-signin-error'
import SignInScreen from '../../app/signin'

const label = (key: string) => i18n.t(`community.notifications.${key}`)

beforeAll(async () => {
  await initI18n()
  await i18n.changeLanguage('en-US')
})
beforeEach(() => {
  auth.request.mockReset().mockResolvedValue(undefined)
  auth.verify.mockReset().mockResolvedValue(undefined)
})

async function submitCode() {
  await render(<SignInScreen />)
  fireEvent.change(screen.getByLabelText(label('email')), {
    target: { value: 'member@example.test' },
  })
  fireEvent.click(screen.getByText(label('sendCode')))
  fireEvent.change(await screen.findByLabelText(label('code')), {
    target: { value: '123456' },
  })
  fireEvent.click(screen.getByText(label('verify')))
}

describe('native sign-in failures', () => {
  it.each([
    ['denied', 'signinDenied'],
    ['code_invalid', 'signinCodeInvalid'],
    ['unavailable', 'signinUnavailable'],
  ] as const)('shows the %s message, never the settings failure', async (reason, key) => {
    auth.verify.mockRejectedValueOnce(new NativeSignInError(reason, 'Sign-in failed.'))
    await submitCode()
    await screen.findByText(label(key))
    expect(screen.queryByText(label('failed'))).toBeNull()
  })

  it('treats a code that could not be sent, or any unclassified failure, as temporary', async () => {
    auth.request.mockRejectedValueOnce(new TypeError('Network request failed'))
    await render(<SignInScreen />)
    fireEvent.change(screen.getByLabelText(label('email')), {
      target: { value: 'member@example.test' },
    })
    fireEvent.click(screen.getByText(label('sendCode')))
    await screen.findByText(label('signinUnavailable'))
  })
})

// Nightly iOS run 44532964440 shard 3 tapped Send and no code request followed, with nothing to
// say whether the address reached the field or the press reached the screen. The native test
// build records these closed events; the flow reads Send and the status by their ids.
describe('native sign-in request trace', () => {
  const events: [string, number | undefined][] = []
  beforeEach(() => {
    events.length = 0
    installShareCardOpenerTrace((event, length) => events.push([event, length]))
  })
  afterEach(() => installShareCardOpenerTrace(null))

  async function requestCode() {
    await render(<SignInScreen />)
    const field = screen.getByTestId('signin-email-input')
    fireEvent.focus(field)
    expect(screen.getByTestId('signin-submit').getAttribute('aria-disabled')).toBe('true')
    fireEvent.change(field, { target: { value: 'member@example.test' } })
    expect(screen.getByTestId('signin-submit').getAttribute('aria-disabled')).not.toBe(
      'true'
    )
    fireEvent.click(screen.getByTestId('signin-submit'))
  }

  it('records the focus, the press with the address length and the request outcome', async () => {
    await requestCode()
    await screen.findByLabelText(label('code'))
    expect(screen.getByTestId('signin-status').textContent).toBe(label('codeSent'))
    expect(events).toEqual([
      ['signin-email-focus', undefined],
      ['signin-request-press', 'member@example.test'.length],
      ['signin-request-ok', undefined],
    ])
  })

  it('names a request that failed, and never the verify step', async () => {
    auth.request.mockRejectedValueOnce(new TypeError('Network request failed'))
    await requestCode()
    await screen.findByText(label('signinUnavailable'))
    expect(screen.getByTestId('signin-status').textContent).toBe(
      label('signinUnavailable')
    )
    expect(events.map(([event]) => event)).toEqual([
      'signin-email-focus',
      'signin-request-press',
      'signin-request-unavailable',
    ])
  })
})
