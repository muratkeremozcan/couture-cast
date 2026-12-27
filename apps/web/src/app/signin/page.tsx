'use client'
import Link from 'next/link'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  getFederatedSignInStrings,
  getGuestPreviewStrings,
  parsePreviewFrom,
  type FederatedSignInStrings,
} from '@couture/utils'
import { getI18n } from '../../i18n'
import { rememberSignInIntent } from '../../lib/post-signin-destination'
import { AppPage, APP_MAIN_CLASS } from '../components/app-page'
import { AppTopBar } from '../components/app-top-bar'
import { GoogleSignInButton, SignInDivider } from '../components/google-sign-in-button'
import { LegalLinks } from '../components/legal-page'
import { EmailCodeForm } from '../components/email-code-form'
/**
 * Story 6.17 D5: the callback sends a Google round trip that did not sign anyone in back
 * here with one fixed outcome name; provider text from the URL is never rendered.
 */
const GOOGLE_OUTCOME_KEYS = {
  cancelled: 'cancelled',
  unavailable: 'unavailable',
  refused: 'refused',
} as const satisfies Record<string, keyof FederatedSignInStrings>

function googleOutcomeKey(value: string | null) {
  return value && Object.hasOwn(GOOGLE_OUTCOME_KEYS, value)
    ? GOOGLE_OUTCOME_KEYS[value as keyof typeof GOOGLE_OUTCOME_KEYS]
    : null
}

export default function SignInPage() {
  const { t, i18n } = useTranslation('translation', { i18n: getI18n() })
  const [fromPreview, setFromPreview] = useState(false)
  const [googleMessage, setGoogleMessage] = useState<string | null>(null)
  const googleStrings = getFederatedSignInStrings(i18n.language)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    rememberSignInIntent(params)
    setFromPreview(parsePreviewFrom(params.get('from')) !== null)
    const outcome = googleOutcomeKey(params.get('google'))
    if (outcome) setGoogleMessage(outcome)
  }, [])
  const previewStrings = getGuestPreviewStrings(i18n.language)
  return (
    // Story CC-7.9 D6, D7: the shared top bar owns the page's only heading; the form is one card.
    <AppPage>
      <AppTopBar title={t('community.notifications.signin')} parentHref="/" wrapTitle />
      <main id="main-content" tabIndex={-1} className={APP_MAIN_CLASS}>
        <div className="mx-auto flex w-full max-w-md flex-col gap-5">
          <div
            data-surface="card"
            className="flex flex-col gap-5 rounded-xl border border-line bg-card p-4 sm:p-6"
          >
            <GoogleSignInButton
              from={fromPreview ? 'preview' : null}
              shape="rect"
              onUnavailable={() => setGoogleMessage('unavailable')}
            />
            {googleMessage ? (
              <p
                role="alert"
                data-testid="google-sign-in-status"
                className="rounded-lg border border-danger-line bg-danger-surface px-4 py-3 text-sm text-danger-ink"
              >
                {googleStrings[googleMessage as keyof FederatedSignInStrings]}
              </p>
            ) : null}
            <SignInDivider />
            <EmailCodeForm door="signin" fromPreview={fromPreview} />
            {fromPreview ? (
              <Link
                href="/preview"
                replace
                data-testid="signin-back-to-preview"
                className="inline-flex min-h-11 items-center text-ink underline underline-offset-4"
              >
                {previewStrings.conversionDetail.backToPreview}
              </Link>
            ) : null}
          </div>
          <LegalLinks />
        </div>
      </main>
    </AppPage>
  )
}
