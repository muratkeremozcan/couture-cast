// Learning path Step 104: Email signup and database identity safety.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-104-email-signup-and-database-identity-safety
// Story 8.1 AC7: the guardian proves the invited address before Accept; the accept call
// carries that verified session.
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type * as NextNavigation from 'next/navigation'
import { getI18n } from '../../../i18n'
import type * as WebSession from '../../../lib/web-session'

const auth = vi.hoisted(() => ({ request: vi.fn(), verify: vi.fn() }))
vi.mock('../../../lib/web-session', async (importOriginal) => ({
  ...(await importOriginal<typeof WebSession>()),
  requestWebOtp: auth.request,
  verifyWebOtp: auth.verify,
}))
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof NextNavigation>()),
  useRouter: () => ({ push: vi.fn() }),
}))
import { WebSignInError } from '../../../lib/web-session'
import { GuardianAcceptView } from './guardian-accept-view'

const label = (key: string) => getI18n().t(`community.notifications.${key}`)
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

beforeEach(async () => {
  await getI18n().changeLanguage('en-US')
  auth.request.mockReset().mockResolvedValue(undefined)
  auth.verify.mockReset().mockResolvedValue(undefined)
})

describe('GuardianAcceptView', () => {
  it('accepts with the verified session when the guardian is signed in', async () => {
    const acceptInvitation = vi.fn().mockResolvedValue(accepted)

    render(
      <GuardianAcceptView
        initialToken="signed-token"
        acceptInvitation={acceptInvitation}
        readSession={() => Promise.resolve(guardianSession)}
      />
    )

    expect(await screen.findByTestId('guardian-accept-signed-in')).toHaveTextContent(
      'guardian1@example.com'
    )
    fireEvent.click(screen.getByRole('button', { name: 'Accept invitation' }))

    await waitFor(() => {
      expect(acceptInvitation).toHaveBeenCalledWith(
        { token: 'signed-token' },
        'guardian-session'
      )
    })
    expect(screen.getByTestId('guardian-accept-success')).toHaveTextContent(
      'Consent recorded for teen1@example.com.'
    )
  })

  it('asks for the email code before Accept when nobody is signed in', async () => {
    const acceptInvitation = vi.fn().mockResolvedValue(accepted)
    // No session, then the verified one after the code (a guardian with no account yet).
    const readSession = vi
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValue(guardianSession)
    auth.verify.mockRejectedValue(
      new WebSignInError('needs_birthdate', 'This address has no account yet.')
    )

    render(
      <GuardianAcceptView
        initialToken="signed-token"
        acceptInvitation={acceptInvitation}
        readSession={readSession}
      />
    )

    await screen.findByTestId('guardian-accept-verify')
    expect(screen.queryByRole('button', { name: 'Accept invitation' })).toBeNull()
    fireEvent.change(screen.getByLabelText(label('email')), {
      target: { value: 'guardian1@example.com' },
    })
    fireEvent.click(screen.getByRole('button', { name: label('sendCode') }))
    fireEvent.change(await screen.findByLabelText(label('code')), {
      target: { value: '123456' },
    })
    fireEvent.click(screen.getByRole('button', { name: label('verify') }))

    fireEvent.click(await screen.findByRole('button', { name: 'Accept invitation' }))
    await waitFor(() =>
      expect(acceptInvitation).toHaveBeenCalledWith(
        { token: 'signed-token' },
        'guardian-session'
      )
    )
  })

  it('shows the refusal for a different address and offers another sign-in', async () => {
    const acceptInvitation = vi
      .fn()
      .mockRejectedValue(
        new Error('Sign in with the invited guardian address to accept.')
      )
    const signOut = vi.fn().mockResolvedValue(undefined)

    render(
      <GuardianAcceptView
        initialToken="signed-token"
        acceptInvitation={acceptInvitation}
        readSession={() => Promise.resolve(guardianSession)}
        signOut={signOut}
      />
    )

    fireEvent.click(await screen.findByRole('button', { name: 'Accept invitation' }))
    expect(await screen.findByTestId('guardian-accept-error')).toHaveTextContent(
      'Sign in with the invited guardian address to accept.'
    )
    fireEvent.click(screen.getByRole('button', { name: 'Use a different address' }))
    await screen.findByTestId('guardian-accept-verify')
    expect(signOut).toHaveBeenCalledTimes(1)
  })

  it('shows an error when the token is missing and offers nothing to accept', async () => {
    const acceptInvitation = vi.fn()

    render(
      <GuardianAcceptView
        initialToken={null}
        acceptInvitation={acceptInvitation}
        readSession={() => Promise.resolve(guardianSession)}
      />
    )

    expect(await screen.findByTestId('guardian-accept-error')).toHaveTextContent(
      'Invitation token is missing from this link.'
    )
    expect(screen.queryByRole('button', { name: 'Accept invitation' })).toBeNull()
    expect(acceptInvitation).not.toHaveBeenCalled()
  })
})
