'use client'

import Link from 'next/link'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { getFederatedSignInStrings, getGuestPreviewStrings } from '@couture/utils'
import { getI18n } from '../../i18n'
import { EmailCodeForm } from '../components/email-code-form'
import { GoogleSignInButton, SignInDivider } from '../components/google-sign-in-button'

// Story CC-7.9 D2: one card on the page surface.
const ERROR_CLASS =
  'rounded-lg border border-danger-line bg-danger-surface px-4 py-3 text-sm text-danger-ink'

type SignupFormProps = {
  /** Story 6.16 D8: the visitor came from the guest preview (`?from=preview`). */
  fromPreview?: boolean
  /** Story 6.17 D5: a Google round trip from this page that signed nobody in. */
  googleOutcome?: 'cancelled' | 'unavailable' | 'refused' | null
}

/**
 * Story 8.1: signup proves the address first. Google or an email code gives a verified
 * identity; the finish step then asks the birthdate, runs the server's age gate and shows the
 * guardian step, so nothing is stored for an address nobody has proved.
 */
export function SignupForm({
  fromPreview = false,
  googleOutcome = null,
}: SignupFormProps) {
  const { i18n } = useTranslation('translation', { i18n: getI18n() })
  const { conversionDetail: previewStrings } = getGuestPreviewStrings(i18n.language)
  const strings = getFederatedSignInStrings(i18n.language)
  const [unavailable, setUnavailable] = useState<string | null>(null)
  const googleMessage = unavailable ?? (googleOutcome ? strings[googleOutcome] : null)

  return (
    <div
      data-surface="card"
      className="space-y-6 rounded-xl border border-line bg-card p-8"
    >
      <GoogleSignInButton
        from={fromPreview ? 'preview' : null}
        door="signup"
        onUnavailable={setUnavailable}
      />
      {googleMessage ? (
        <p data-testid="google-sign-in-status" role="alert" className={ERROR_CLASS}>
          {googleMessage}
        </p>
      ) : null}
      <SignInDivider />
      <EmailCodeForm door="signup" fromPreview={fromPreview} />
      {fromPreview ? (
        <Link
          href="/preview"
          replace
          data-testid="signup-back-to-preview"
          className="inline-flex min-h-11 items-center text-sm text-ink underline underline-offset-4"
        >
          {previewStrings.backToPreview}
        </Link>
      ) : null}
    </div>
  )
}
