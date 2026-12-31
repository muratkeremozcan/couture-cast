// Learning path Step 104: Email signup and database identity safety.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-104-email-signup-and-database-identity-safety
// Story 8.1 AC7: the guardian proves the invited address before Accept; the accept call
// carries that verified session.
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n, { initI18n } from '@/src/lib/i18n'
import type * as NativeSession from '@/src/lib/native-session'
import deDE from '@/assets/locales/de-DE.json'

const auth = vi.hoisted(() => ({ request: vi.fn(), verify: vi.fn() }))
vi.mock('@/src/lib/native-session', async (importOriginal) => ({
  ...(await importOriginal<typeof NativeSession>()),
  requestNativeOtp: auth.request,
  verifyNativeOtp: auth.verify,
}))
vi.mock('@/components/keyboard-scroll', async (original) =>
  (await import('@/src/test-utils/keyboard-scroll.js')).marked(await original())
)
import { expectReachableWithKeyboard } from '@/src/test-utils/keyboard-scroll'
import { NativeSignInError } from '@/src/lib/native-signin-error'
import { GuardianAcceptScreen } from './guardian-accept-screen'

const accepted = {
  teenId: 'teen-1',
  teenEmail: 'teen1@example.com',
  guardianId: 'guardian-1',
  guardianEmail: 'guardian1@example.com',
  consentLevel: 'read_only',
  grantedAt: '2026-04-17T06:00:00.000Z',
}
const guardianSession = {
  accessToken: 'guardian-session',
  email: 'guardian1@example.com',
}

describe('GuardianAcceptScreen', () => {
  // Story CC-7.9 D9: the screen's copy comes from the locale catalog.
  beforeAll(async () => {
    await initI18n()
    await i18n.changeLanguage('en-US')
  })

  beforeEach(() => {
    auth.request.mockReset().mockResolvedValue(undefined)
    auth.verify.mockReset().mockResolvedValue(undefined)
  })

  afterEach(async () => {
    await i18n.changeLanguage('en-US')
  })

  it('accepts with the verified session when the guardian is signed in', async () => {
    const acceptInvitation = vi.fn().mockResolvedValue(accepted)

    render(
      <GuardianAcceptScreen
        token="signed-token"
        acceptInvitation={acceptInvitation}
        readSession={() => Promise.resolve(guardianSession)}
      />
    )

    expect(
      (await screen.findByTestId('guardian-accept-signed-in')).textContent
    ).toContain('guardian1@example.com')
    fireEvent.click(screen.getByTestId('guardian-accept-submit'))

    await waitFor(() => {
      expect(acceptInvitation).toHaveBeenCalledWith(
        { token: 'signed-token' },
        'guardian-session'
      )
    })
    expect(screen.getByTestId('guardian-accept-success').textContent).toContain(
      'Consent recorded for teen1@example.com.'
    )
  })

  it('asks for the email code before Accept when nobody is signed in', async () => {
    const acceptInvitation = vi.fn().mockResolvedValue(accepted)
    const readSession = vi
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValue(guardianSession)
    auth.verify.mockRejectedValue(
      new NativeSignInError('needs_birthdate', 'This address has no account yet.')
    )

    render(
      <GuardianAcceptScreen
        token="signed-token"
        acceptInvitation={acceptInvitation}
        readSession={readSession}
      />
    )

    await screen.findByTestId('guardian-accept-verify')
    expect(screen.queryByTestId('guardian-accept-submit')).toBeNull()
    fireEvent.change(screen.getByTestId('signin-email-input'), {
      target: { value: 'guardian1@example.com' },
    })
    fireEvent.click(screen.getByTestId('signin-submit'))
    fireEvent.change(await screen.findByTestId('signin-code-input'), {
      target: { value: '123456' },
    })
    fireEvent.click(screen.getByTestId('signin-submit'))

    fireEvent.click(await screen.findByTestId('guardian-accept-submit'))
    await waitFor(() =>
      expect(acceptInvitation).toHaveBeenCalledWith(
        { token: 'signed-token' },
        'guardian-session'
      )
    )
  })

  it('offers another sign-in after a refusal for a different address', async () => {
    const acceptInvitation = vi
      .fn()
      .mockRejectedValue(
        new Error('Sign in with the invited guardian address to accept.')
      )
    const signOut = vi.fn().mockResolvedValue(undefined)

    render(
      <GuardianAcceptScreen
        token="signed-token"
        acceptInvitation={acceptInvitation}
        readSession={() => Promise.resolve(guardianSession)}
        signOut={signOut}
      />
    )

    fireEvent.click(await screen.findByTestId('guardian-accept-submit'))
    expect((await screen.findByTestId('guardian-accept-error')).textContent).toBe(
      'Sign in with the invited guardian address to accept.'
    )
    const switchAddress = screen.getByTestId('guardian-accept-switch-address')
    // The refusal lands before the busy state clears; press once the control is enabled.
    await waitFor(() =>
      expect(switchAddress.getAttribute('aria-disabled')).not.toBe('true')
    )
    fireEvent.click(switchAddress)
    await waitFor(() => expect(signOut).toHaveBeenCalledTimes(1))
    await screen.findByTestId('guardian-accept-verify')
  })

  it('CC-7.9 D9: renders its copy and the missing-token error from the de-DE catalog', async () => {
    await i18n.changeLanguage('de-DE')
    const acceptInvitation = vi.fn()

    render(
      <GuardianAcceptScreen
        token={null}
        acceptInvitation={acceptInvitation}
        readSession={() => Promise.resolve(guardianSession)}
      />
    )

    expect(
      screen.getByRole('heading', { name: deDE.guardian.accept.heading })
    ).toBeInTheDocument()
    expect(screen.getByTestId('guardian-accept-error').textContent).toBe(
      deDE.guardian.accept.tokenMissing
    )
    expect(screen.queryByTestId('guardian-accept-submit')).toBeNull()
    expect(acceptInvitation).not.toHaveBeenCalled()
  })

  it('keeps the email, the code and the button reachable while the keyboard is open', async () => {
    render(
      <GuardianAcceptScreen
        token="signed-token"
        acceptInvitation={vi.fn()}
        readSession={() => Promise.resolve(null)}
      />
    )
    const email = await screen.findByTestId('signin-email-input')
    expectReachableWithKeyboard(email, screen.getByTestId('signin-submit'))

    fireEvent.change(email, { target: { value: 'guardian1@example.com' } })
    fireEvent.click(screen.getByTestId('signin-submit'))
    expectReachableWithKeyboard(
      await screen.findByTestId('signin-code-input'),
      screen.getByTestId('signin-submit')
    )
  })
})
