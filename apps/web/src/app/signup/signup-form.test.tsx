// Learning path Step 104: Email signup and database identity safety.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-104-email-signup-and-database-identity-safety
// Story 8.1 AC4: the email signup screen verifies the code before anything is stored; a
// verified address with no account goes to the finish step, which asks the birthdate.
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getI18n } from '../../i18n'
import type * as NextNavigation from 'next/navigation'
import type * as WebSession from '../../lib/web-session'

const auth = vi.hoisted(() => ({ request: vi.fn(), verify: vi.fn() }))
// Client routing to the finish step keeps the in-memory preview birthdate (6.16 D2).
const navigation = vi.hoisted(() => ({ push: vi.fn() }))
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof NextNavigation>()),
  useRouter: () => ({ push: navigation.push }),
}))
vi.mock('../../lib/web-session', async (importOriginal) => ({
  ...(await importOriginal<typeof WebSession>()),
  requestWebOtp: auth.request,
  verifyWebOtp: auth.verify,
}))
import { WebSignInError } from '../../lib/web-session'
import { SignupForm } from './signup-form'

const label = (key: string) => getI18n().t(`community.notifications.${key}`)
const realLocation = window.location
let assign: ReturnType<typeof vi.fn>

async function verifyCode() {
  fireEvent.change(screen.getByLabelText(label('email')), {
    target: { value: 'new-person@example.test' },
  })
  fireEvent.click(screen.getByRole('button', { name: label('sendCode') }))
  fireEvent.change(await screen.findByLabelText(label('code')), {
    target: { value: '123456' },
  })
  fireEvent.click(screen.getByRole('button', { name: label('verify') }))
}

beforeEach(async () => {
  await getI18n().changeLanguage('en-US')
  auth.request.mockResolvedValue(undefined)
  auth.verify.mockResolvedValue(undefined)
  navigation.push.mockReset()
  assign = vi.fn()
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: { ...realLocation, search: '', assign },
  })
})

afterEach(() => {
  Object.defineProperty(window, 'location', { configurable: true, value: realLocation })
})

describe('SignupForm', () => {
  it('asks for no birthdate before the address is proved', () => {
    render(<SignupForm />)

    expect(screen.queryByLabelText('Birthdate')).toBeNull()
    expect(screen.queryByText(/guardian/i)).toBeNull()
    expect(screen.getByTestId('signup-email-code-form')).toBeInTheDocument()
  })

  it('sends the code, verifies it, then goes to the finish step for a new address', async () => {
    auth.verify.mockRejectedValue(
      new WebSignInError('needs_birthdate', 'This address has no account yet.')
    )
    render(<SignupForm />)

    await verifyCode()

    await waitFor(() =>
      expect(navigation.push).toHaveBeenCalledWith('/signup/finish?door=signup')
    )
    // A full page load would drop the in-memory preview birthdate the finish step reads.
    expect(assign).not.toHaveBeenCalled()
    expect(auth.request).toHaveBeenCalledWith('new-person@example.test')
    expect(auth.verify).toHaveBeenCalledWith('new-person@example.test', '123456', false)
    expect(auth.request.mock.invocationCallOrder[0]).toBeLessThan(
      auth.verify.mock.invocationCallOrder[0]!
    )
  })

  it('keeps the preview hint on the way to the finish step', async () => {
    auth.verify.mockRejectedValue(
      new WebSignInError('needs_birthdate', 'This address has no account yet.')
    )
    render(<SignupForm fromPreview />)

    await verifyCode()

    await waitFor(() =>
      expect(navigation.push).toHaveBeenCalledWith(
        '/signup/finish?door=signup&from=preview'
      )
    )
    // A reload or a resume of the finish step returns to the same door with the preview hint.
    expect(
      JSON.parse(sessionStorage.getItem('couturecast.federated-finish') ?? 'null')
    ).toEqual({ from: 'preview', door: 'signup' })
  })

  it('sends a teen waiting on a guardian to the guardian step', async () => {
    auth.verify.mockRejectedValue(
      new WebSignInError('awaiting_guardian', 'A guardian has to approve this account.')
    )
    render(<SignupForm />)

    await verifyCode()

    await waitFor(() =>
      expect(navigation.push).toHaveBeenCalledWith('/signup/finish?door=signup')
    )
  })

  it('signs an existing member in where sign-in would', async () => {
    render(<SignupForm />)

    await verifyCode()

    await waitFor(() => expect(assign).toHaveBeenCalledWith('/'))
  })

  it('keeps the code step retryable after a wrong code', async () => {
    auth.verify.mockRejectedValue(
      new WebSignInError('code_invalid', 'Sign-in code could not be verified.')
    )
    render(<SignupForm />)

    await verifyCode()

    await screen.findByText(label('signinCodeInvalid'))
    expect(assign).not.toHaveBeenCalled()
    expect(navigation.push).not.toHaveBeenCalled()
    expect(screen.getByLabelText(label('code'))).toHaveValue('123456')
  })

  it('renders in the active language (fr-FR)', async () => {
    await getI18n().changeLanguage('fr-FR')
    render(<SignupForm />)

    expect(screen.getByTestId('google-sign-in')).toHaveTextContent(
      'Continuer avec Google'
    )
    expect(screen.getByRole('separator')).toHaveAttribute('aria-label', 'ou')
    expect(screen.getByRole('button', { name: label('sendCode') })).toBeInTheDocument()
  })

  it('names a Google round trip that signed nobody in', () => {
    render(<SignupForm googleOutcome="cancelled" />)

    expect(screen.getByTestId('google-sign-in-status')).toHaveTextContent(
      'Google sign-in was cancelled.'
    )
  })
})
