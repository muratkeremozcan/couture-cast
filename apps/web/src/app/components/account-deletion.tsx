'use client'
// Story 8.17 owner: the member's deletion screen. It explains, emails a code to the account's own
// address, and one button proves the code and deletes. The final screen belongs to nobody: it
// stays after the session it ended is gone.
// Learning path Step 129: Delete my account.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-129-delete-my-account
import Link from 'next/link'
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import {
  accountDeletionStatusUrl,
  fillAccountDeletionText,
  formatDeletionDate,
  STORE_NAMES,
  STORE_SUBSCRIPTION_URLS,
  type AccountDeletionStrings,
} from '@couture/utils'
import {
  fetchAccountDeletionNotice,
  submitAccountDeletion,
  type AccountDeletionOutcome,
} from '@couture/api-client'
import type {
  AccountDeletionReceiptResponse,
  AccountDeletionSubscription,
} from '@couture/api-client/contracts/http'
import { createWebApiClient } from '../../lib/api-client'
import {
  forgetPendingDeletion,
  hasPendingDeletion,
  recoverWebDeletion,
  rememberPendingDeletion,
} from '../../lib/pending-deletion'
import { ACCOUNT_DELETION_SIGN_IN_HREF } from '../../lib/post-signin-destination'
import { currentWebSessionBearer, useMemberSession } from '../../lib/use-web-session'
import {
  endDeletedWebSession,
  sendWebDeletionCode,
  verifyWebDeletionCode,
  WebSignInError,
  type WebDeletionProof,
} from '../../lib/web-session'
import {
  AccountDeletionFacts,
  DANGER_BUTTON_CLASS,
  DeletionAlert,
  PRIMARY_BUTTON_CLASS,
  SECONDARY_BUTTON_CLASS,
  TEXT_LINK_CLASS,
  useAccountDeletionStrings,
} from './account-deletion-parts'
import { AppPage, APP_MAIN_NARROW_CLASS } from './app-page'
import { AppTopBar } from './app-top-bar'
import { StickyBottomNav } from './sticky-bottom-nav'

export function AccountDeletionScreen() {
  const { strings, language } = useAccountDeletionStrings()
  const session = useMemberSession()
  const [receipt, setReceipt] = useState<AccountDeletionReceiptResponse | null>(null)
  // The member whose deletion is being sent. The server ends the session before it answers, so
  // the screen follows this member until the answer arrives.
  const [sending, setSending] = useState<string | null>(null)
  const owner = sending ?? session.owner
  // A deletion sent before this page was loaded: its answer decides what this screen shows.
  const [recovering, setRecovering] = useState(false)
  useEffect(() => {
    if (!hasPendingDeletion()) return
    let active = true
    setRecovering(true)
    void recoverWebDeletion()
      .then((recovered) => {
        if (!active || !recovered) return
        setReceipt(recovered)
        forgetPendingDeletion(recovered.reference)
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setRecovering(false)
      })
    return () => {
      active = false
    }
  }, [])

  return (
    <AppPage>
      <AppTopBar
        title={receipt ? strings.doneTitle : strings.title}
        parentHref={receipt ? undefined : '/settings/account'}
        wrapTitle
      />
      <main id="main-content" tabIndex={-1} className={`${APP_MAIN_NARROW_CLASS} gap-5`}>
        {receipt ? (
          <Receipt receipt={receipt} strings={strings} language={language} />
        ) : recovering ? (
          <LoadingFacts strings={strings} />
        ) : owner ? (
          <DeletionFlow
            key={owner}
            owner={owner}
            strings={strings}
            onSending={(active) => setSending(active ? owner : null)}
            onAccepted={setReceipt}
          />
        ) : session.status === 'signed_out' ? (
          <>
            <p className="text-base text-ink">{strings.signInNeeded}</p>
            <Link
              href={ACCOUNT_DELETION_SIGN_IN_HREF}
              data-testid="account-deletion-sign-in"
              data-gold="primary"
              className={`${PRIMARY_BUTTON_CLASS} self-start`}
            >
              {strings.signIn}
            </Link>
          </>
        ) : session.status === 'unavailable' ? (
          <LoadFailed strings={strings} onRetry={session.retry} />
        ) : (
          <LoadingFacts strings={strings} />
        )}
      </main>
      {receipt ? null : <StickyBottomNav />}
    </AppPage>
  )
}

function LoadingFacts({ strings }: { strings: AccountDeletionStrings }) {
  return (
    <div aria-busy="true" data-testid="account-deletion-loading" className="contents">
      <AccountDeletionFacts strings={strings} />
    </div>
  )
}

function LoadFailed({
  strings,
  onRetry,
}: {
  strings: AccountDeletionStrings
  onRetry: () => void
}) {
  return (
    <>
      <DeletionAlert>{strings.loadFailed}</DeletionAlert>
      <button
        type="button"
        onClick={onRetry}
        className={`${SECONDARY_BUTTON_CLASS} self-start`}
      >
        {strings.retry}
      </button>
    </>
  )
}

function DeletionFlow({
  owner,
  strings,
  onSending,
  onAccepted,
}: {
  owner: string
  strings: AccountDeletionStrings
  onSending: (active: boolean) => void
  onAccepted: (receipt: AccountDeletionReceiptResponse) => void
}) {
  const [subscription, setSubscription] = useState<
    AccountDeletionSubscription | 'failed' | null
  >(null)
  const [attempt, setAttempt] = useState(0)
  const [email, setEmail] = useState<string | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    setSubscription(null)
    const accessToken = currentWebSessionBearer() ?? ''
    void fetchAccountDeletionNotice(
      createWebApiClient({ accessToken }),
      controller.signal
    )
      .then((notice) => {
        if (!controller.signal.aborted) setSubscription(notice)
      })
      .catch(() => {
        if (!controller.signal.aborted) setSubscription('failed')
      })
    return () => controller.abort()
  }, [attempt])

  if (subscription === 'failed')
    return (
      <LoadFailed strings={strings} onRetry={() => setAttempt((count) => count + 1)} />
    )
  if (subscription === null) return <LoadingFacts strings={strings} />
  return email === null ? (
    <Overview strings={strings} subscription={subscription} onCodeSent={setEmail} />
  ) : (
    <CodeStep
      owner={owner}
      strings={strings}
      email={email}
      onSending={onSending}
      onAccepted={onAccepted}
    />
  )
}

function Overview({
  strings,
  subscription,
  onCodeSent,
}: {
  strings: AccountDeletionStrings
  subscription: AccountDeletionSubscription
  onCodeSent: (email: string) => void
}) {
  const [understood, setUnderstood] = useState(false)
  const [state, setState] = useState<'idle' | 'sending' | 'failed'>('idle')
  const blocked = subscription.kind === 'store' && !understood

  async function send() {
    setState('sending')
    try {
      onCodeSent(await sendWebDeletionCode())
    } catch {
      setState('failed')
    }
  }

  return (
    <>
      <AccountDeletionFacts strings={strings} />
      {subscription.kind === 'store' ? (
        <div
          data-surface="card"
          data-testid="account-deletion-store-plan"
          className="flex flex-col gap-2 rounded-xl border border-line bg-card p-4 text-ink"
        >
          <p>
            {fillAccountDeletionText(strings.storePlan, {
              store: STORE_NAMES[subscription.store],
            })}
          </p>
          <a
            href={STORE_SUBSCRIPTION_URLS[subscription.store]}
            target="_blank"
            rel="noreferrer"
            className={`${TEXT_LINK_CLASS} self-start`}
          >
            {fillAccountDeletionText(strings.openStore, {
              store: STORE_NAMES[subscription.store],
            })}
          </a>
          <label className="flex min-h-11 items-center gap-3 self-start font-medium">
            <input
              type="checkbox"
              checked={understood}
              onChange={(event) => setUnderstood(event.target.checked)}
              className="h-5 w-5 shrink-0"
            />
            {strings.understand}
          </label>
        </div>
      ) : null}
      {subscription.kind === 'web' ? (
        <p data-testid="account-deletion-web-plan" className="text-base text-ink">
          {strings.webPlan}
        </p>
      ) : null}
      {state === 'failed' ? <DeletionAlert>{strings.sendFailed}</DeletionAlert> : null}
      <div className="flex flex-wrap gap-3">
        <Link href="/settings/account" className={SECONDARY_BUTTON_CLASS}>
          {strings.cancel}
        </Link>
        <button
          type="button"
          data-testid="account-deletion-continue"
          data-gold="primary"
          disabled={blocked || state === 'sending'}
          onClick={() => void send()}
          className={PRIMARY_BUTTON_CLASS}
        >
          {state === 'sending' ? strings.sendingCode : strings.continue}
        </button>
      </div>
    </>
  )
}

type CodeFailure = 'codeInvalid' | 'codeExpired' | 'sendFailed' | 'deleteFailed'

function CodeStep({
  owner,
  strings,
  email,
  onSending,
  onAccepted,
}: {
  owner: string
  strings: AccountDeletionStrings
  email: string
  onSending: (active: boolean) => void
  onAccepted: (receipt: AccountDeletionReceiptResponse) => void
}) {
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState<'sending' | 'deleting' | null>(null)
  const [failure, setFailure] = useState<CodeFailure | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const errorId = useId()
  // One reference for every try, so a repeat after a lost answer finds the first request.
  const reference = useRef<string | null>(null)
  // A code opens one session. A repeat after a failed request reuses it.
  const proof = useRef<{ code: string; session: WebDeletionProof } | null>(null)

  useEffect(() => inputRef.current?.focus(), [])

  async function sendAnother() {
    setBusy('sending')
    setFailure(null)
    try {
      await sendWebDeletionCode()
      proof.current = null
      setCode('')
      inputRef.current?.focus()
    } catch {
      setFailure('sendFailed')
    } finally {
      setBusy(null)
    }
  }

  /** Null once the request is accepted, or why the account is still there. */
  async function deleteAccount(entered: string): Promise<CodeFailure | null> {
    if (proof.current?.code !== entered) {
      try {
        const session = await verifyWebDeletionCode(email, entered)
        proof.current = { code: entered, session }
      } catch (error) {
        return error instanceof WebSignInError && error.reason === 'code_invalid'
          ? 'codeInvalid'
          : 'deleteFailed'
      }
    }
    const { accessToken, principal } = proof.current.session
    const api = createWebApiClient({ accessToken })
    // Written down before the request leaves: a reload could lose the answer to it.
    // Without that record a lost answer would lose the status link too, so nothing is sent.
    const send = (sent: string): Promise<AccountDeletionOutcome> => {
      const pending = { reference: sent, owner, principal, sentAt: Date.now() }
      return rememberPendingDeletion(pending)
        ? submitAccountDeletion(api, sent)
        : Promise.resolve({ kind: 'unavailable' })
    }
    reference.current ??= crypto.randomUUID()
    let outcome = await send(reference.current)
    if (outcome.kind === 'reference_taken') {
      forgetPendingDeletion(reference.current)
      reference.current = crypto.randomUUID()
      outcome = await send(reference.current)
    }
    if (outcome.kind === 'accepted') {
      onAccepted(outcome.receipt)
      await endDeletedWebSession(principal, owner)
      forgetPendingDeletion(reference.current)
      return null
    }
    if (outcome.kind === 'code_required') {
      forgetPendingDeletion(reference.current)
      proof.current = null
      return 'codeExpired'
    }
    return 'deleteFailed'
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy('deleting')
    setFailure(null)
    onSending(true)
    const failed = await deleteAccount(code.replace(/\s/g, ''))
    if (failed === null) return
    setFailure(failed)
    setBusy(null)
    // After a request with no answer the session may already be gone, and the try that settles it
    // starts from this screen.
    if (failed !== 'deleteFailed') onSending(false)
    inputRef.current?.focus()
  }

  return (
    <form
      className="flex flex-col gap-4"
      data-testid="account-deletion-code-form"
      onSubmit={(event) => void submit(event)}
    >
      <p role="status" className="text-base text-ink">
        {fillAccountDeletionText(strings.codeSent, { email })}
      </p>
      <label className="flex max-w-xs flex-col gap-2 text-sm font-medium text-ink">
        {strings.code}
        <input
          ref={inputRef}
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          required
          value={code}
          readOnly={busy !== null}
          aria-invalid={failure === 'codeInvalid' || failure === 'codeExpired'}
          aria-describedby={failure ? errorId : undefined}
          onChange={(event) => setCode(event.target.value)}
          className="min-h-12 min-w-0 rounded-md border border-line-strong bg-page p-3 text-base text-ink"
        />
      </label>
      {failure ? (
        <div id={errorId}>
          <DeletionAlert>{strings[failure]}</DeletionAlert>
        </div>
      ) : null}
      <button
        type="button"
        disabled={busy !== null}
        onClick={() => void sendAnother()}
        className={`${TEXT_LINK_CLASS} self-start disabled:opacity-50`}
      >
        {busy === 'sending' ? strings.sendingCode : strings.sendAnother}
      </button>
      <div className="flex flex-wrap gap-3">
        <Link
          href="/settings/account"
          aria-disabled={busy === 'deleting'}
          onClick={(event) => {
            // The request may already be accepted, so leaving cannot cancel it.
            if (busy === 'deleting') event.preventDefault()
          }}
          className={`${SECONDARY_BUTTON_CLASS} aria-disabled:opacity-50`}
        >
          {strings.cancel}
        </Link>
        <button
          type="submit"
          data-testid="account-deletion-confirm"
          disabled={busy !== null}
          className={DANGER_BUTTON_CLASS}
        >
          {busy === 'deleting' ? strings.deleting : strings.confirm}
        </button>
      </div>
    </form>
  )
}

function Receipt({
  receipt,
  strings,
  language,
}: {
  receipt: AccountDeletionReceiptResponse
  strings: AccountDeletionStrings
  language: string
}) {
  const bodyRef = useRef<HTMLParagraphElement>(null)
  useEffect(() => bodyRef.current?.focus(), [])
  const statusUrl = accountDeletionStatusUrl(window.location.origin, receipt.reference)
  return (
    <div data-testid="account-deletion-receipt" className="flex flex-col gap-4 text-ink">
      <p ref={bodyRef} tabIndex={-1} className="text-base outline-none">
        {fillAccountDeletionText(strings.doneBody, {
          date: formatDeletionDate(receipt.completeBy, language),
        })}{' '}
        {strings.exception}
      </p>
      <div>
        <p>{strings.statusHint}</p>
        <a
          href={statusUrl}
          data-testid="account-deletion-status-link"
          className={`${TEXT_LINK_CLASS} break-all`}
        >
          {statusUrl}
        </a>
      </div>
      {/* A full page load, so nothing of the account stays in memory. */}
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
      <a href="/" className={`${SECONDARY_BUTTON_CLASS} self-start`}>
        {strings.done}
      </a>
    </div>
  )
}
