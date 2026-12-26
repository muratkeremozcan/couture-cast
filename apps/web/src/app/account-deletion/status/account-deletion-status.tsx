'use client'
// Story 8.17 AC14: what a private status link shows. The reference sits in the address fragment,
// which browsers keep to themselves, and reaches the API in a request body.
import { useCallback, useEffect, useState } from 'react'
import { fillAccountDeletionText, formatDeletionDate } from '@couture/utils'
import {
  readAccountDeletionStatus,
  type AccountDeletionStatusOutcome,
} from '@couture/api-client'
import { createWebApiClient } from '../../../lib/api-client'
import {
  DeletionAlert,
  SECONDARY_BUTTON_CLASS,
  useAccountDeletionStrings,
} from '../../components/account-deletion-parts'
import { AppPage, APP_MAIN_NARROW_CLASS } from '../../components/app-page'
import { AppTopBar } from '../../components/app-top-bar'
import { LegalLinks } from '../../components/legal-links'

const STATE_TEXT = {
  in_progress: 'stateInProgress',
  held: 'stateHeld',
  complete: 'stateComplete',
} as const

export function AccountDeletionStatus() {
  const { strings, language } = useAccountDeletionStrings()
  const [outcome, setOutcome] = useState<AccountDeletionStatusOutcome | null>(null)
  const [attempt, setAttempt] = useState(0)
  const readAgain = useCallback(() => setAttempt((count) => count + 1), [])

  useEffect(() => {
    window.addEventListener('hashchange', readAgain)
    return () => window.removeEventListener('hashchange', readAgain)
  }, [readAgain])

  useEffect(() => {
    const controller = new AbortController()
    setOutcome(null)
    const reference = window.location.hash.slice(1)
    if (!reference) {
      setOutcome({ kind: 'unknown' })
      return
    }
    void readAccountDeletionStatus(
      createWebApiClient(),
      reference,
      controller.signal
    ).then((next) => {
      if (!controller.signal.aborted) setOutcome(next)
    })
    return () => controller.abort()
  }, [attempt])

  const date = (text: string, iso: string) =>
    fillAccountDeletionText(text, { date: formatDeletionDate(iso, language) })

  return (
    <AppPage>
      <AppTopBar title={strings.statusTitle} parentHref="/" wrapTitle />
      <main id="main-content" tabIndex={-1} className={`${APP_MAIN_NARROW_CLASS} gap-5`}>
        <div
          role="status"
          aria-busy={outcome === null}
          data-testid="account-deletion-status"
          className="flex min-h-24 flex-col gap-2 text-ink"
        >
          {outcome?.kind === 'found' ? (
            <>
              <p className="text-lg font-semibold">
                {strings[STATE_TEXT[outcome.status.state]]}
              </p>
              <p>{date(strings.requestedOn, outcome.status.requestedAt)}</p>
              {outcome.status.completedAt ? (
                <p>{date(strings.completedOn, outcome.status.completedAt)}</p>
              ) : outcome.status.state === 'in_progress' ? (
                Date.parse(outcome.status.completeBy) < Date.now() ? (
                  <p>{date(strings.overdue, outcome.status.completeBy)}</p>
                ) : (
                  <>
                    <p>{date(strings.finishBy, outcome.status.completeBy)}</p>
                    <p>{strings.exception}</p>
                  </>
                )
              ) : null}
            </>
          ) : null}
        </div>
        {outcome?.kind === 'unknown' ? (
          <DeletionAlert>{strings.statusUnknown}</DeletionAlert>
        ) : null}
        {outcome?.kind === 'unavailable' ? (
          <>
            <DeletionAlert>{strings.statusFailed}</DeletionAlert>
            <button
              type="button"
              onClick={readAgain}
              className={`${SECONDARY_BUTTON_CLASS} self-start`}
            >
              {strings.retry}
            </button>
          </>
        ) : null}
        <LegalLinks home className="mt-auto border-t border-line pt-6" />
      </main>
    </AppPage>
  )
}
