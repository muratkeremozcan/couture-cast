'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type {
  GuardianInvitationAcceptInput,
  GuardianInvitationAcceptResponse,
} from '@couture/api-client/contracts/http'
import { getI18n } from '../../../i18n'
import { acceptGuardianInvitationFromWeb } from '../../../lib/guardian'
import { readWebFederatedIdentity, signOutWebSession } from '../../../lib/web-session'
import { EmailCodeForm } from '../../components/email-code-form'

type VerifiedSession = { accessToken: string; email: string | null }

type GuardianAcceptViewProps = {
  initialToken?: string | null
  acceptInvitation?: (
    input: GuardianInvitationAcceptInput,
    accessToken: string
  ) => Promise<GuardianInvitationAcceptResponse>
  readSession?: () => Promise<VerifiedSession | null>
  signOut?: () => Promise<void>
}

/**
 * Story 8.1 AC7: the guardian proves the invited address with an email code (or an existing
 * session for it) before Accept; the API grants consent only to that verified identity.
 */
export function GuardianAcceptView({
  initialToken,
  acceptInvitation = acceptGuardianInvitationFromWeb,
  readSession = readWebFederatedIdentity,
  signOut = signOutWebSession,
}: GuardianAcceptViewProps) {
  const { t } = useTranslation('translation', { i18n: getI18n() })
  const [session, setSession] = useState<VerifiedSession | null | undefined>(undefined)
  // A link without its token cannot be accepted, whoever signs in.
  const [errorMessage, setErrorMessage] = useState<string | null>(() =>
    initialToken ? null : t('guardian.accept.tokenMissing')
  )
  const [successMessage, setSuccessMessage] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)

  // The first reader stays: a new function each render must not re-read the session after the
  // guardian chose to sign in with a different address.
  const reader = useRef(readSession)
  const refreshSession = useCallback(() => {
    void reader
      .current()
      .then((next) => setSession(next))
      .catch(() => setSession(null))
  }, [])

  useEffect(refreshSession, [refreshSession])

  async function handleAccept() {
    if (!initialToken) {
      setErrorMessage(t('guardian.accept.tokenMissing'))
      return
    }
    if (!session) return

    setErrorMessage(null)
    setSuccessMessage(null)
    setIsSubmitting(true)

    try {
      const response = await acceptInvitation(
        { token: initialToken },
        session.accessToken
      )
      setSuccessMessage(
        t('guardian.accept.success', {
          teenEmail: response.teenEmail,
          guardianEmail: response.guardianEmail,
        })
      )
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : t('guardian.accept.failed')
      )
    } finally {
      setIsSubmitting(false)
    }
  }

  async function switchAddress() {
    setErrorMessage(null)
    await signOut().catch(() => undefined)
    setSession(null)
  }

  return (
    // Story CC-7.9 D6, D7: the one card on the page; the top bar shows "Guardian consent" and
    // owns the only h1, so the eyebrow is gone and the heading is an h2.
    <section
      data-surface="card"
      className="mx-auto w-full max-w-2xl space-y-6 rounded-xl border border-line bg-card p-8"
    >
      <div className="space-y-2">
        <h2 className="text-3xl font-semibold text-ink">
          {t('guardian.accept.heading')}
        </h2>
        <p className="text-sm leading-6 text-ink-soft">{t('guardian.accept.intro')}</p>
      </div>

      {errorMessage ? (
        <p
          data-testid="guardian-accept-error"
          className="rounded-lg border border-danger-line bg-danger-surface px-4 py-3 text-sm text-danger-ink"
          aria-live="assertive"
        >
          {errorMessage}
        </p>
      ) : null}

      {successMessage ? (
        <p
          data-testid="guardian-accept-success"
          className="rounded-lg border border-line px-4 py-3 text-sm text-success-ink"
          aria-live="polite"
        >
          {successMessage}
        </p>
      ) : null}

      {session === null && initialToken ? (
        <div className="space-y-4" data-testid="guardian-accept-verify">
          <p className="text-sm text-ink-soft">{t('guardian.accept.verifyIntro')}</p>
          <EmailCodeForm door="signin" fromPreview={false} onVerified={refreshSession} />
        </div>
      ) : null}

      {session && initialToken ? (
        <div className="space-y-4">
          <p data-testid="guardian-accept-signed-in" className="text-sm text-ink-soft">
            {t('guardian.accept.signedInAs', { email: session.email ?? '' })}
          </p>
          {successMessage ? null : (
            <div className="flex flex-wrap items-center gap-4">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => {
                  void handleAccept()
                }}
                data-gold="primary"
                className="rounded-full bg-primary px-6 py-3 text-sm font-semibold uppercase tracking-[0.24em] text-on-primary transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-70"
              >
                {isSubmitting
                  ? t('guardian.accept.accepting')
                  : t('guardian.accept.accept')}
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => {
                  void switchAddress()
                }}
                className="inline-flex min-h-11 items-center text-sm text-ink underline underline-offset-4"
              >
                {t('guardian.accept.useDifferentAddress')}
              </button>
            </div>
          )}
        </div>
      ) : null}
    </section>
  )
}
