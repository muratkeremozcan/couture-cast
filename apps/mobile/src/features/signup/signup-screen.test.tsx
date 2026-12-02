// Learning path Step 104: Email signup and database identity safety.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-104-email-signup-and-database-identity-safety
// Story 8.1 AC4: the native email signup verifies the code before anything is stored; a
// verified address with no account goes to the finish step, which asks the birthdate.
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n, { initI18n } from '@/src/lib/i18n'
import type * as NativeSession from '@/src/lib/native-session'

const auth = vi.hoisted(() => ({ request: vi.fn(), verify: vi.fn() }))
vi.mock('@/src/lib/native-session', async (importOriginal) => ({
  ...(await importOriginal<typeof NativeSession>()),
  requestNativeOtp: auth.request,
  verifyNativeOtp: auth.verify,
}))
import { NativeSignInError } from '@/src/lib/native-signin-error'
import { SignupScreen } from './signup-screen'

const label = (key: string) => i18n.t(`community.notifications.${key}`)

async function verifyCode() {
  fireEvent.change(screen.getByTestId('signup-email-input'), {
    target: { value: 'new-person@example.test' },
  })
  fireEvent.click(screen.getByTestId('signup-submit'))
  fireEvent.change(await screen.findByTestId('signup-code-input'), {
    target: { value: '123456' },
  })
  fireEvent.click(screen.getByTestId('signup-submit'))
}

describe('SignupScreen', () => {
  beforeAll(async () => {
    await initI18n()
    await i18n.changeLanguage('en-US')
  })

  beforeEach(() => {
    auth.request.mockReset().mockResolvedValue(undefined)
    auth.verify.mockReset().mockResolvedValue(undefined)
  })

  // Story 6.17 D5 (Antigravity P1-1): a cold OAuth callback returns a signup-door round trip
  // here with a fixed outcome name, shown as the in-process path shows it.
  it('shows the fixed Google outcome a cold callback hands back', () => {
    render(<SignupScreen googleOutcome="cancelled" />)
    expect(screen.getByText('Google sign-in was cancelled.')).toBeTruthy()
    // The Maestro door step asserts this root id positively.
    expect(screen.getByTestId('signup-screen')).toBeTruthy()
  })

  it('asks for no birthdate before the address is proved', () => {
    render(<SignupScreen />)
    expect(screen.queryByLabelText('Birthdate')).toBeNull()
    expect(screen.queryByText(/guardian/i)).toBeNull()
    expect(screen.getByTestId('signup-email-input')).toBeTruthy()
  })

  it('sends the code, verifies it, then hands a new address to the finish step', async () => {
    auth.verify.mockRejectedValue(
      new NativeSignInError('needs_birthdate', 'This address has no account yet.')
    )
    const onSignedIn = vi.fn()
    render(<SignupScreen onSignedIn={onSignedIn} />)

    await verifyCode()

    await waitFor(() => expect(onSignedIn).toHaveBeenCalledWith('no_account'))
    expect(auth.request).toHaveBeenCalledWith('new-person@example.test')
    expect(auth.verify).toHaveBeenCalledWith('new-person@example.test', '123456', false)
    expect(auth.request.mock.invocationCallOrder[0]).toBeLessThan(
      auth.verify.mock.invocationCallOrder[0]!
    )
  })

  it('hands a teen waiting on a guardian to the finish step', async () => {
    auth.verify.mockRejectedValue(
      new NativeSignInError(
        'awaiting_guardian',
        'A guardian has to approve this account.'
      )
    )
    const onSignedIn = vi.fn()
    render(<SignupScreen onSignedIn={onSignedIn} />)

    await verifyCode()

    await waitFor(() => expect(onSignedIn).toHaveBeenCalledWith('no_account'))
  })

  it('signs an existing member in', async () => {
    const onSignedIn = vi.fn()
    render(<SignupScreen onSignedIn={onSignedIn} />)

    await verifyCode()

    await waitFor(() => expect(onSignedIn).toHaveBeenCalledWith('member'))
  })

  it('keeps the code step retryable after a wrong code', async () => {
    auth.verify.mockRejectedValue(
      new NativeSignInError('code_invalid', 'Sign-in code could not be verified.')
    )
    const onSignedIn = vi.fn()
    render(<SignupScreen onSignedIn={onSignedIn} />)

    await verifyCode()

    await waitFor(() =>
      expect(screen.getByTestId('signup-status').textContent).toBe(
        label('signinCodeInvalid')
      )
    )
    expect(onSignedIn).not.toHaveBeenCalled()
  })

  it('renders in the active language (fr-FR)', async () => {
    await i18n.changeLanguage('fr-FR')
    try {
      render(<SignupScreen />)
      expect(screen.getByText('Crée ton compte')).toBeTruthy()
      expect(screen.getByText(label('sendCode'))).toBeTruthy()
    } finally {
      await i18n.changeLanguage('en-US')
    }
  })
})
