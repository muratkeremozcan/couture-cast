// Learning path Step 108: Premium state resilience.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-108-premium-state-resilience
// Story CC-8.5 AC3, review F1: a plan that will not renew says so. An active (or grace) plan with
// `willRenew: false` (a recorded Stripe cancel included) renders `status.activeEnding`, naming the
// date access lasts until, and keeps every access control; a renewing plan keeps `status.active`.
//
// MSW serves the status GET, so the contract parse of `willRenew` runs too. Expected copy is
// built from the catalog JSON by hand, never through i18next, so the oracle is independent of the
// interpolation the component uses. Catalog presence, placeholder parity and translation in all
// ten web locales are enforced by `src/i18n/premium-locales.spec.ts` (5.2-I18N-WEB-02..06, with
// `status.activeEnding` pinned in 5.2-I18N-WEB-03); 8.5-WEB-F1-07 adds only what that spec cannot
// see: the ending copy is a different sentence from the renewing one in every locale.
import { I18nextProvider } from 'react-i18next'
import { http, HttpResponse } from 'msw'
import { render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import deDE from '../../i18n/locales/de-DE.json'
import enCA from '../../i18n/locales/en-CA.json'
import enUS from '../../i18n/locales/en-US.json'
import es419 from '../../i18n/locales/es-419.json'
import frCA from '../../i18n/locales/fr-CA.json'
import frFR from '../../i18n/locales/fr-FR.json'
import itIT from '../../i18n/locales/it-IT.json'
import ptBR from '../../i18n/locales/pt-BR.json'
import ptPT from '../../i18n/locales/pt-PT.json'
import trTR from '../../i18n/locales/tr-TR.json'
import { getI18n, SUPPORTED_LOCALES, type SupportedLocale } from '../../i18n'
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
const PERIOD_END = '2026-09-12T00:00:00.000Z'
/**
 * The period end as the reader's language writes it (review follow-up: the line used the
 * browser's default locale, so a de-DE reader on an en-US browser read a US date inside the
 * German sentence). Long month, so a locale mix-up shows in the words, not only the order.
 */
const periodEndText = (locale: SupportedLocale) =>
  new Date(PERIOD_END).toLocaleDateString(locale, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  })

type PremiumCopy = {
  planMonthly: string
  planAnnual: string
  manage: string
  status: { active: string; activeEnding: string; gracePeriod: string }
}

const CATALOGS: Record<SupportedLocale, { commerce: { premium: PremiumCopy } }> = {
  'en-US': enUS,
  'en-CA': enCA,
  'de-DE': deDE,
  'es-419': es419,
  'fr-CA': frCA,
  'fr-FR': frFR,
  'it-IT': itIT,
  'pt-BR': ptBR,
  'pt-PT': ptPT,
  'tr-TR': trTR,
}

function premiumCopy(locale: SupportedLocale): PremiumCopy {
  return CATALOGS[locale].commerce.premium
}

/** `{{plan}}` and `{{date}}` filled by hand, the way a reader of `locale` sees the sentence. */
function fill(template: string, plan: string, locale: SupportedLocale = 'en-US'): string {
  return template
    .replaceAll('{{plan}}', plan)
    .replaceAll('{{date}}', periodEndText(locale))
}

function subscription(overrides: Record<string, unknown>) {
  return {
    status: 'active',
    store: 'stripe',
    productId: 'premium_monthly',
    willRenew: true,
    currentPeriodEnd: PERIOD_END,
    syncedAt: '2026-08-12T08:00:00.000Z',
    purchasesEnabled: true,
    ...overrides,
  }
}

function useServedSubscription(body: Record<string, unknown>) {
  useMswHandlers(http.get(SUBSCRIPTION_PATH, () => HttpResponse.json({ data: body })))
}

function renderSection() {
  return render(
    <I18nextProvider i18n={getI18n()}>
      <SubscriptionSection />
    </I18nextProvider>
  )
}

/** The plan read has landed once the manage entry (rendered only for an entitled plan) exists. */
async function settledStatusLine(): Promise<HTMLElement> {
  await screen.findByTestId('premium-manage-button')
  return screen.getByTestId('premium-status-line')
}

const EN = premiumCopy('en-US')

beforeEach(() => {
  window.sessionStorage.clear()
  window.history.replaceState(null, '', '/settings')
})

afterEach(async () => {
  window.sessionStorage.clear()
  window.history.replaceState(null, '', '/')
  await getI18n().changeLanguage('en-US')
})

describe('SubscriptionSection non-renewing status (CC-8.5 AC3, review F1)', () => {
  it('8.5-WEB-F1-01 an active plan that will not renew names the end date and keeps the manage entry', async () => {
    signInFixtureMember()
    useServedSubscription(subscription({ willRenew: false }))

    renderSection()

    const line = await settledStatusLine()
    expect(line.textContent).toBe(fill(EN.status.activeEnding, EN.planMonthly))
    expect(line).not.toHaveTextContent('The current period ends')
    // Access lasts until the period end: the controls of an entitled plan stay.
    expect(screen.getByTestId('premium-manage-button')).toHaveTextContent(EN.manage)
    expect(screen.queryByTestId('premium-subscribe-monthly')).not.toBeInTheDocument()
    expect(screen.queryByTestId('premium-subscribe-annual')).not.toBeInTheDocument()
    expect(screen.queryByTestId('premium-ended-note')).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('8.5-WEB-F1-02 an active plan that renews keeps the renewing copy', async () => {
    signInFixtureMember()
    useServedSubscription(subscription({ willRenew: true }))

    renderSection()

    const line = await settledStatusLine()
    expect(line.textContent).toBe(fill(EN.status.active, EN.planMonthly))
    expect(line).not.toHaveTextContent("won't renew")
  })

  it('8.5-WEB-F1-03 a grace-period plan that will not renew shows the ending copy beside the grace banner', async () => {
    signInFixtureMember()
    useServedSubscription(subscription({ status: 'grace_period', willRenew: false }))

    renderSection()

    const line = await settledStatusLine()
    expect(line.textContent).toBe(fill(EN.status.activeEnding, EN.planMonthly))
    expect(line).not.toHaveTextContent(EN.status.gracePeriod)
    // The payment warning and the manage entry are unchanged by the non-renewing line.
    expect(screen.getByTestId('premium-grace-banner')).toBeInTheDocument()
    expect(screen.getByTestId('premium-manage-button')).toBeInTheDocument()
    expect(screen.queryByTestId('premium-subscribe-monthly')).not.toBeInTheDocument()
  })

  it('8.5-WEB-F1-04 a grace-period plan that renews keeps the grace copy', async () => {
    signInFixtureMember()
    useServedSubscription(subscription({ status: 'grace_period', willRenew: true }))

    renderSection()

    const line = await settledStatusLine()
    expect(line.textContent).toBe(EN.status.gracePeriod)
  })

  it('8.5-WEB-F1-05 a store-managed annual plan that will not renew shows the ending copy and the store hint', async () => {
    signInFixtureMember()
    useServedSubscription(
      subscription({ store: 'app_store', productId: 'premium_annual', willRenew: false })
    )

    renderSection()

    expect(await screen.findByTestId('premium-manage-in-store')).toBeInTheDocument()
    expect(screen.getByTestId('premium-status-line').textContent).toBe(
      fill(EN.status.activeEnding, EN.planAnnual)
    )
    expect(screen.queryByTestId('premium-subscribe-annual')).not.toBeInTheDocument()
  })

  it('8.5-WEB-F1-06 a de-DE reader sees the de-DE ending sentence with the de-DE plan name', async () => {
    await getI18n().changeLanguage('de-DE')
    signInFixtureMember()
    useServedSubscription(subscription({ willRenew: false }))

    renderSection()

    const de = premiumCopy('de-DE')
    const expected = fill(de.status.activeEnding, de.planMonthly, 'de-DE')
    expect(expected).not.toBe(fill(EN.status.activeEnding, EN.planMonthly))
    const line = await settledStatusLine()
    expect(line.textContent).toBe(expected)
    // The date is German too, whatever the browser's own locale: "12. September 2026" (or the
    // 11th west of UTC), never the US "September 12, 2026" or a numeric 9/12/2026.
    expect(line.textContent).toMatch(/\b\d{1,2}\. September 2026\b/)
    expect(line.textContent).not.toMatch(/September \d{1,2}, 2026|\d{1,2}\/\d{1,2}\/2026/)
    expect(screen.getByTestId('premium-manage-button')).toHaveTextContent(de.manage)
  })

  it('8.5-WEB-F1-07 every web catalog says the ending sentence differently from the renewing one', () => {
    for (const locale of SUPPORTED_LOCALES) {
      const { status } = premiumCopy(locale)
      expect(status.activeEnding, `${locale} status.activeEnding`).not.toBe(status.active)
      expect(status.activeEnding, `${locale} names the plan`).toContain('{{plan}}')
      expect(status.activeEnding, `${locale} names the end date`).toContain('{{date}}')
    }
  })
})
