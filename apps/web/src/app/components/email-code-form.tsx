'use client'
// Story 8.1: the email code form shared by sign-in and signup. The code proves the address
// before anything is stored; a verified address with no account goes to the finish step,
// which asks the birthdate, exactly as a Google identity does.
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { finishStepHref, type SignInDoor } from '@couture/utils'
import { getI18n } from '../../i18n'
import { destinationAfterSignIn } from '../../lib/post-signin-destination'
import {
  rememberEmailFinishStep,
  requestWebOtp,
  verifyWebOtp,
  WebSignInError,
  type WebSignInFailure,
} from '../../lib/web-session'

const FAILURE_KEYS: Record<
  Exclude<WebSignInFailure, 'awaiting_guardian' | 'needs_birthdate'>,
  string
> = {
  denied: 'community.notifications.signinDenied',
  code_invalid: 'community.notifications.signinCodeInvalid',
  unavailable: 'community.notifications.signinUnavailable',
}

const FIELD_CLASS =
  'min-h-12 min-w-0 rounded-md border border-line-strong bg-page p-3 text-base text-ink'

export function EmailCodeForm({
  door,
  fromPreview,
  onVerified,
}: {
  /** The page that started; the finish step returns to it on Cancel. */
  door: SignInDoor
  fromPreview: boolean
  /**
   * Story 8.1 AC7: a page that only needs the address proved (guardian acceptance) stays put
   * once the code verifies, with or without an account behind it.
   */
  onVerified?: () => void
}) {
  const { t } = useTranslation('translation', { i18n: getI18n() })
  // Client routing to the finish step keeps the in-memory guest preview birthdate (6.16 D2),
  // which a full page load would drop; the birthdate is never written to storage.
  const router = useRouter()
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  async function submit() {
    if (!sent) {
      await requestWebOtp(email)
      setSent(true)
      setMessage('community.notifications.codeSent')
      return
    }
    await verifyWebOtp(email, code, fromPreview)
    if (onVerified) onVerified()
    else window.location.assign(await destinationAfterSignIn(fromPreview))
  }

  return (
    <>
      <form
        className="flex flex-col gap-4"
        data-testid={`${door}-email-code-form`}
        onSubmit={(event) => {
          event.preventDefault()
          setBusy(true)
          setMessage(null)
          void submit()
            .catch((error: unknown) => {
              const reason =
                error instanceof WebSignInError ? error.reason : 'unavailable'
              if (onVerified && reason === 'needs_birthdate') {
                onVerified()
                return
              }
              // A teen waiting on a guardian gets the invitation, and an address with no
              // account yet gets the birthdate question, both on the finish step.
              if (reason === 'awaiting_guardian' || reason === 'needs_birthdate') {
                const from = fromPreview ? 'preview' : null
                if (reason === 'needs_birthdate') rememberEmailFinishStep(from, door)
                router.push(finishStepHref(from, door))
              }
              // Anything unclassified is treated as temporary, so the person retries.
              else setMessage(FAILURE_KEYS[reason])
            })
            .finally(() => setBusy(false))
        }}
      >
        <label className="flex flex-col gap-2 text-sm font-medium text-ink">
          {t('community.notifications.email')}
          <input
            name="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            disabled={sent || busy}
            onChange={(event) => setEmail(event.target.value)}
            className={FIELD_CLASS}
          />
        </label>
        {sent && (
          <label className="flex flex-col gap-2 text-sm font-medium text-ink">
            {t('community.notifications.code')}
            <input
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              required
              value={code}
              onChange={(event) => setCode(event.target.value)}
              className={FIELD_CLASS}
            />
          </label>
        )}
        <button
          type="submit"
          disabled={busy}
          data-gold="primary"
          className="min-h-12 rounded-md bg-primary px-4 py-3 font-semibold text-on-primary hyphens-auto [overflow-wrap:anywhere] disabled:opacity-70"
        >
          {t(
            sent ? 'community.notifications.verify' : 'community.notifications.sendCode'
          )}
        </button>
      </form>
      <p role="status" aria-live="polite" className="text-sm text-ink-soft">
        {message ? t(message) : ''}
      </p>
    </>
  )
}
