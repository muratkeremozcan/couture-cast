// Learning path Step 108: Premium state resilience.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-108-premium-state-resilience
// Story CC-8.5 AC1: the Premium section's failed status read offers the session retry copy, and
// the retry reads again until the section is ready. Same convention as the palette section
// (premium-theme-section.retry.test.tsx): the two sections changed together.
//
// MSW, no mocked lib: the retry has to issue a real second GET through the same request path.
import { I18nextProvider } from 'react-i18next'
import { http, HttpResponse } from 'msw'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import deCatalog from '../../i18n/locales/de-DE.json'
import { getI18n } from '../../i18n'
import { signInFixtureMember } from '../../test-utils/member-session'
import { useMswHandlers } from '../../test-utils/msw/runtime'
import { SubscriptionSection } from './subscription-section'

const router = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn() }))
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  useSearchParams: () => new URLSearchParams(window.location.search),
  usePathname: () => window.location.pathname,
}))

const SUBSCRIPTION_PATH = '/api/v1/commerce/subscription'
const RETRY_LABEL = 'Try again'

const ACTIVE_SUBSCRIPTION = {
  status: 'active',
  store: 'stripe',
  productId: 'premium_monthly',
  willRenew: true,
  currentPeriodEnd: '2026-09-12T00:00:00.000Z',
  syncedAt: '2026-08-12T08:00:00.000Z',
  purchasesEnabled: true,
}

function failure() {
  return HttpResponse.json(
    { statusCode: 500, message: 'Unable to reach subscriptions.' },
    { status: 500 }
  )
}

function active() {
  return HttpResponse.json({ data: ACTIVE_SUBSCRIPTION })
}

/** Installs a GET handler that answers from a script, one entry per request, and counts requests. */
function useScriptedGet(script: (() => Response | Promise<Response>)[]) {
  const calls = { count: 0 }
  useMswHandlers(
    http.get(SUBSCRIPTION_PATH, () => {
      const answer = script[Math.min(calls.count, script.length - 1)]!
      calls.count += 1
      return answer()
    })
  )
  return calls
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((settle) => {
    resolve = settle
  })
  return { promise, resolve }
}

function renderSection() {
  return render(
    <I18nextProvider i18n={getI18n()}>
      <SubscriptionSection />
    </I18nextProvider>
  )
}

function section() {
  return screen.getByTestId('premium-subscription-section')
}

async function findRetry(label = RETRY_LABEL) {
  return within(section()).findByRole('button', { name: label })
}

beforeEach(() => {
  window.sessionStorage.clear()
  window.history.replaceState(null, '', '/settings')
})

afterEach(async () => {
  window.sessionStorage.clear()
  window.history.replaceState(null, '', '/')
  await getI18n().changeLanguage('en-US')
})

describe('SubscriptionSection retry after a failed read (CC-8.5 AC1)', () => {
  it('8.5-WEB-RETRY-SUB-01 a failed status read offers Try again, and the retry reads once more and shows the plan', async () => {
    signInFixtureMember()
    const calls = useScriptedGet([failure, active])

    renderSection()

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Unable to load subscription status.'
    )
    expect(screen.queryByTestId('premium-status-line')).not.toBeInTheDocument()
    expect(calls.count).toBe(1)

    fireEvent.click(await findRetry())

    expect(await screen.findByTestId('premium-status-line')).toBeInTheDocument()
    expect(calls.count).toBe(2)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(within(section()).queryByRole('button', { name: RETRY_LABEL })).toBeNull()
    expect(section()).toHaveAttribute('aria-busy', 'false')
  })

  it('8.5-WEB-RETRY-SUB-02 a retry that fails again returns to the failed state with the control still offered', async () => {
    signInFixtureMember()
    const calls = useScriptedGet([failure, failure, active])

    renderSection()
    fireEvent.click(await findRetry())

    await waitFor(() => expect(calls.count).toBe(2))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Unable to load subscription status.'
    )
    expect(screen.queryByTestId('premium-status-line')).not.toBeInTheDocument()

    fireEvent.click(await findRetry())
    expect(await screen.findByTestId('premium-status-line')).toBeInTheDocument()
    expect(calls.count).toBe(3)
  })

  it('8.5-WEB-RETRY-SUB-03 pressing twice while the retry is out sends one read', async () => {
    signInFixtureMember()
    const held = deferred<void>()
    const calls = useScriptedGet([
      failure,
      async () => {
        await held.promise
        return active()
      },
    ])

    renderSection()
    const retry = await findRetry()
    fireEvent.click(retry)
    await waitFor(() => expect(calls.count).toBe(2))
    fireEvent.click(retry)
    const again = within(section()).queryByRole('button', { name: RETRY_LABEL })
    if (again) fireEvent.click(again)

    held.resolve()
    expect(await screen.findByTestId('premium-status-line')).toBeInTheDocument()
    expect(calls.count).toBe(2)
  })

  it('8.5-WEB-RETRY-SUB-04 a read that ends signed out shows the sign-in hint and no retry', async () => {
    signInFixtureMember()
    useScriptedGet([
      () =>
        HttpResponse.json({ statusCode: 401, message: 'Unauthorized' }, { status: 401 }),
    ])

    renderSection()

    expect(await screen.findByTestId('premium-signed-out-hint')).toBeInTheDocument()
    expect(within(section()).queryByRole('button', { name: RETRY_LABEL })).toBeNull()
  })

  it('8.5-WEB-RETRY-SUB-05 the retry label is the catalog session.retry in the reader locale', async () => {
    await getI18n().changeLanguage('de-DE')
    signInFixtureMember()
    useScriptedGet([failure, active])

    renderSection()

    const label = deCatalog.session.retry
    expect(label).not.toBe(RETRY_LABEL)
    fireEvent.click(await findRetry(label))
    expect(await screen.findByTestId('premium-status-line')).toBeInTheDocument()
  })
})
