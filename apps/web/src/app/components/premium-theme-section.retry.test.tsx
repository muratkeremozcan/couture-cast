// Learning path Step 108: Premium state resilience.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-108-premium-state-resilience
// Story CC-8.5 AC1: the palette section's failed read offers the session retry copy, and the retry
// reads again until the section is ready. Before 8.5 the effect re-ran only on a change of the
// translated error string, so a transient failure stranded the member until a full reload.
//
// MSW, no mocked lib: the retry has to issue a real second GET through the same request path.
import { I18nextProvider } from 'react-i18next'
import { http, HttpResponse } from 'msw'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import deCatalog from '../../i18n/locales/de-DE.json'
import { getI18n } from '../../i18n'
import { signInFixtureMember } from '../../test-utils/member-session'
import { useMswHandlers } from '../../test-utils/msw/runtime'
import { PremiumThemeSection } from './premium-theme-section'

const THEME_PATH = '/api/v1/commerce/premium/theme'
const RETRY_LABEL = 'Try again'

function themeBody() {
  return { data: { theme: null, isEntitled: true, themesEnabled: true } }
}

function failure() {
  return HttpResponse.json(
    { statusCode: 500, message: 'Unable to reach the palette service.' },
    { status: 500 }
  )
}

/** Installs a GET handler that answers from a script, one entry per request, and counts requests. */
function useScriptedGet(script: (() => Response | Promise<Response>)[]) {
  const calls = { count: 0 }
  useMswHandlers(
    http.get(THEME_PATH, () => {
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
      <PremiumThemeSection />
    </I18nextProvider>
  )
}

function section() {
  return screen.getByTestId('premium-theme-section')
}

async function findRetry(label = RETRY_LABEL) {
  return within(section()).findByRole('button', { name: label })
}

beforeEach(() => {
  window.sessionStorage.clear()
})

afterEach(async () => {
  window.sessionStorage.clear()
  document.documentElement.removeAttribute('data-theme')
  await getI18n().changeLanguage('en-US')
})

describe('PremiumThemeSection retry after a failed read (CC-8.5 AC1)', () => {
  it('8.5-WEB-RETRY-THEME-01 a failed read offers Try again, and the retry reads once more and reaches the gallery', async () => {
    signInFixtureMember()
    const calls = useScriptedGet([failure, () => HttpResponse.json(themeBody())])

    renderSection()

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Unable to load your interface palette.'
    )
    expect(calls.count).toBe(1)

    fireEvent.click(await findRetry())

    expect(await screen.findByTestId('premium-theme-gallery')).toBeInTheDocument()
    expect(calls.count).toBe(2)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(within(section()).queryByRole('button', { name: RETRY_LABEL })).toBeNull()
    expect(section()).toHaveAttribute('aria-busy', 'false')
  })

  it('8.5-WEB-RETRY-THEME-02 a retry that fails again returns to the failed state with the control still offered', async () => {
    signInFixtureMember()
    const calls = useScriptedGet([failure, failure, () => HttpResponse.json(themeBody())])

    renderSection()
    fireEvent.click(await findRetry())

    await waitFor(() => expect(calls.count).toBe(2))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Unable to load your interface palette.'
    )
    expect(screen.queryByTestId('premium-theme-gallery')).not.toBeInTheDocument()

    // Still recoverable: the third read succeeds.
    fireEvent.click(await findRetry())
    expect(await screen.findByTestId('premium-theme-gallery')).toBeInTheDocument()
    expect(calls.count).toBe(3)
  })

  it('8.5-WEB-RETRY-THEME-03 pressing twice while the retry is out sends one read', async () => {
    signInFixtureMember()
    const held = deferred<void>()
    const calls = useScriptedGet([
      failure,
      async () => {
        await held.promise
        return HttpResponse.json(themeBody())
      },
    ])

    renderSection()
    const retry = await findRetry()
    fireEvent.click(retry)
    await waitFor(() => expect(calls.count).toBe(2))
    // The control is gone or disabled while the read is out; a second press is a no-op.
    fireEvent.click(retry)
    const again = within(section()).queryByRole('button', { name: RETRY_LABEL })
    if (again) fireEvent.click(again)

    held.resolve()
    expect(await screen.findByTestId('premium-theme-gallery')).toBeInTheDocument()
    expect(calls.count).toBe(2)
  })

  it('8.5-WEB-RETRY-THEME-04 a read that ends signed out shows the locked panel and no retry', async () => {
    signInFixtureMember()
    useScriptedGet([
      () =>
        HttpResponse.json({ statusCode: 401, message: 'Unauthorized' }, { status: 401 }),
    ])

    renderSection()

    expect(await screen.findByTestId('premium-theme-locked')).toBeInTheDocument()
    expect(within(section()).queryByRole('button', { name: RETRY_LABEL })).toBeNull()
  })

  it('8.5-WEB-RETRY-THEME-05 the retry label is the catalog session.retry in the reader locale', async () => {
    await getI18n().changeLanguage('de-DE')
    signInFixtureMember()
    useScriptedGet([failure, () => HttpResponse.json(themeBody())])

    renderSection()

    const label = deCatalog.session.retry
    expect(label).not.toBe(RETRY_LABEL)
    fireEvent.click(await findRetry(label))
    expect(await screen.findByTestId('premium-theme-gallery')).toBeInTheDocument()
  })
})
