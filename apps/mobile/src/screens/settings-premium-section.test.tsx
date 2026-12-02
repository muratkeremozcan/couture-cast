// Learning path Step 108: Premium state resilience.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-108-premium-state-resilience
// Story 5.2 Task 6: the settings Premium section.
//
// The premium network/SDK boundary is owned here the way the commerce
// preference boundary is owned in `tab-two-screen.test.tsx`; the render-state
// resolver and entitlement predicate stay real. Purchase outcome mapping from
// the raw SDK is covered in `src/lib/premium.test.ts`; this suite drives the
// section through all five purchase outcomes and the per-status renders. The
// bounded poll is mocked at the boundary (its timing contract is fake-timer
// tested in the lib suite), so nothing here sleeps.
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { render } from 'vitest-browser-react'
import { beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import type { Subscription } from '@couture/api-client/contracts/http'
import type * as PremiumModule from '../lib/premium'

/*
 * Story 5.4: `settings.tsx` gained an `expo-router` import for the palette advisor
 * link row. `expo-router` transitively pulls in `expo-asset`, which cannot be
 * evaluated in this browser test bundle ("Cannot read properties of undefined
 * (reading 'EventEmitter')"), so every suite that renders the settings screen has to
 * stub it. Navigation itself is not what these suites are about; the row's own
 * behaviour is covered by `palette-advisor-screen.test.tsx` and the Maestro flow.
 */
vi.mock('expo-router', async () => ({
  router: { push: vi.fn() },
  // Story CC-7.7 D5: Profile re-reads its sections when the tab regains focus.
  useFocusEffect: (await import('../test-utils/focus-effect.js')).useFocusEffect,
}))

vi.mock('expo-localization', () => ({
  getLocales: () => [{ languageTag: 'en-US', languageCode: 'en', regionCode: 'US' }],
}))

vi.mock('@/components/edit-screen-info', () => ({
  default: () => null,
}))

const {
  analyticsCaptureMock,
  analyticsDistinctIdMock,
  loadMobileApiHealthMock,
  updatePreferredLocaleMock,
  getCommercePreferenceMock,
  updateCommercePreferenceMock,
  getSubscriptionMock,
  ensurePurchasesConfiguredMock,
  refreshSubscriptionMock,
  pollSubscriptionMock,
  purchasePremiumPlanMock,
  restorePremiumPurchasesMock,
  showManageSubscriptionsMock,
  resolvePremiumSectionStateMock,
  isEntitledSubscriptionMock,
  getPremiumAccessMock,
  isComplimentaryAccessMock,
} = vi.hoisted(() => ({
  analyticsCaptureMock: vi.fn(),
  analyticsDistinctIdMock: vi.fn(() => 'test-user-id'),
  loadMobileApiHealthMock: vi.fn(),
  updatePreferredLocaleMock: vi.fn(),
  getCommercePreferenceMock: vi.fn(),
  updateCommercePreferenceMock: vi.fn(),
  getSubscriptionMock: vi.fn(),
  ensurePurchasesConfiguredMock: vi.fn(),
  refreshSubscriptionMock: vi.fn(),
  pollSubscriptionMock: vi.fn(),
  purchasePremiumPlanMock: vi.fn(),
  restorePremiumPurchasesMock: vi.fn(),
  showManageSubscriptionsMock: vi.fn(),
  resolvePremiumSectionStateMock: vi.fn(),
  isEntitledSubscriptionMock: vi.fn(),
  getPremiumAccessMock: vi.fn(),
  isComplimentaryAccessMock: vi.fn(),
}))

vi.mock('@/src/analytics/mobile-analytics', async () =>
  (await import('@/src/test-utils/mobile-analytics.js')).mobileAnalyticsModuleMock({
    capture: analyticsCaptureMock,
    getDistinctId: analyticsDistinctIdMock,
  })
)

vi.mock('@/src/lib/api-health', () => ({
  loadMobileApiHealth: loadMobileApiHealthMock,
}))

vi.mock('@/src/lib/user', () => ({
  updatePreferredLocaleFromMobile: updatePreferredLocaleMock,
  // The real premium lib (loaded via vi.importActual for its pure exports)
  // imports this from './user'; the mocked module has to keep the name.
  getUserProfileFromMobile: vi.fn(),
}))

vi.mock('@/src/lib/commerce', () => ({
  getCommercePreferenceFromMobile: getCommercePreferenceMock,
  updateCommercePreferenceFromMobile: updateCommercePreferenceMock,
  // The real premium lib (loaded via vi.importActual for its pure exports)
  // imports this from './commerce'; the mocked module has to keep the name.
  withRequestTimeout: vi.fn(),
}))

// A static factory: browser-mode module mocking cannot resolve importOriginal
// factories. The two pure exports (resolver + entitlement predicate) get their
// REAL implementations wired in beforeAll via vi.importActual, so the section
// still renders from the actual render-state logic.
// Premium belongs to a signed-in member; the screen only reads it with an access token.
// Plain functions, not vi.fn: restoreMocks would strip a mock implementation per test.
vi.mock('@/src/lib/mobile-auth', () => ({
  resolveMobileAccessToken: () => Promise.resolve('member-token'),
  subscribeMobileApplicationUser: () => () => undefined,
  mobileApplicationUserId: () => null,
  // Settings drops a return read whose member changed; no member change happens here.
  mobileIdentityEpoch: () => 0,
  setMobileApplicationUserId: () => undefined,
  setMobileAccessTokenResolver: () => undefined,
}))

vi.mock('@/src/lib/premium', () => ({
  getSubscriptionFromMobile: getSubscriptionMock,
  // Story 6.14: the access source; most suites cover members with no grant (beforeEach).
  getPremiumAccessFromMobile: getPremiumAccessMock,
  isComplimentaryAccess: isComplimentaryAccessMock,
  ensurePurchasesConfigured: ensurePurchasesConfiguredMock,
  refreshSubscriptionFromMobile: refreshSubscriptionMock,
  pollSubscriptionUntilEntitled: pollSubscriptionMock,
  purchasePremiumPlan: purchasePremiumPlanMock,
  restorePremiumPurchases: restorePremiumPurchasesMock,
  showManageSubscriptionsInStore: showManageSubscriptionsMock,
  resolvePremiumSectionState: resolvePremiumSectionStateMock,
  isEntitledSubscription: isEntitledSubscriptionMock,
}))

// Story CC-8.5 AC4: the `/premium` socket subscription is the replaced seam; a test rings the
// bell by hand. A static factory (browser-mode mocking cannot resolve importOriginal), and the
// hook keeps React's effect semantics so a listener exists only while the section enables it.
const premiumBell = vi.hoisted(() => {
  const listeners = new Set<() => void>()
  return {
    listeners,
    ring() {
      for (const listener of [...listeners]) listener()
    },
  }
})
vi.mock('@/src/lib/premium-realtime', async () => {
  const { useEffect, useRef } = await import('react')
  return {
    usePremiumUpdates(onUpdate: () => void, enabled: boolean) {
      const latest = useRef(onUpdate)
      latest.current = onUpdate
      useEffect(() => {
        if (!enabled) return
        const listener = () => latest.current()
        premiumBell.listeners.add(listener)
        return () => {
          premiumBell.listeners.delete(listener)
        }
      }, [enabled])
    },
  }
})

import i18n, { initI18n } from '../lib/i18n'
import { mockSubscriptionActive, mockSubscriptionNone } from '../test-utils/msw/handlers'
import SettingsScreen from '../../app/settings-premium'
import { screenFocus } from '../test-utils/focus-effect'
import { drainMacrotask } from '../test-utils/drain-macrotask'

type EntitledSubscription = Exclude<Subscription, { status: 'none' }>

const entitled = (overrides: Partial<EntitledSubscription> = {}) => ({
  ...mockSubscriptionActive.data,
  ...overrides,
})

describe('SettingsScreen premium section', () => {
  let actualPremium: typeof PremiumModule

  beforeAll(async () => {
    await initI18n()
    await i18n.changeLanguage('en-US')
    actualPremium = await vi.importActual<typeof PremiumModule>('@/src/lib/premium')
  })

  beforeEach(() => {
    // Re-wired every test: restoreMocks strips implementations between tests.
    resolvePremiumSectionStateMock.mockImplementation(
      actualPremium.resolvePremiumSectionState
    )
    isEntitledSubscriptionMock.mockImplementation(actualPremium.isEntitledSubscription)
    isComplimentaryAccessMock.mockImplementation(actualPremium.isComplimentaryAccess)
    getPremiumAccessMock.mockReset()
    getPremiumAccessMock.mockResolvedValue({ premium: false, source: 'none' })
    localStorage.clear()
    analyticsCaptureMock.mockReset()
    analyticsDistinctIdMock.mockReturnValue('test-user-id')
    loadMobileApiHealthMock.mockReset()
    loadMobileApiHealthMock.mockResolvedValue({ status: 'ok' })
    updatePreferredLocaleMock.mockReset()
    updatePreferredLocaleMock.mockResolvedValue({ success: true })
    getCommercePreferenceMock.mockReset()
    getCommercePreferenceMock.mockResolvedValue({ affiliateCtasEnabled: true })
    updateCommercePreferenceMock.mockReset()
    getSubscriptionMock.mockReset()
    getSubscriptionMock.mockResolvedValue(mockSubscriptionNone.data)
    ensurePurchasesConfiguredMock.mockReset()
    ensurePurchasesConfiguredMock.mockResolvedValue('ready')
    refreshSubscriptionMock.mockReset()
    refreshSubscriptionMock.mockResolvedValue(mockSubscriptionNone.data)
    pollSubscriptionMock.mockReset()
    pollSubscriptionMock.mockResolvedValue(null)
    purchasePremiumPlanMock.mockReset()
    restorePremiumPurchasesMock.mockReset()
    showManageSubscriptionsMock.mockReset()
    showManageSubscriptionsMock.mockResolvedValue(true)
  })

  describe('per-status rendering', () => {
    it('renders both plan CTAs, restore, and the none status for a fresh account', async () => {
      await render(<SettingsScreen />)

      const statusLine = await screen.findByTestId('premium-status-line')
      expect(statusLine.textContent).toBe('You don’t have a Premium subscription.')
      expect(await screen.findByTestId('premium-subscribe-monthly')).toBeTruthy()
      expect(screen.getByTestId('premium-subscribe-annual')).toBeTruthy()
      expect(screen.getByTestId('premium-restore')).toBeTruthy()
      expect(screen.getByTestId('premium-settings-disclosure').textContent).toContain(
        'RevenueCat'
      )
    })

    it('hides the buy controls when the kill switch is off but KEEPS restore', async () => {
      // AC 5: purchasesEnabled on the status response is the ONLY kill-switch
      // exposure, read before rendering any subscribe control.
      //
      // Restore is deliberately NOT gated. It mints no purchase; it re-reads
      // what the store already sold this user, so gating it would strand a
      // subscriber whose entitlement is missing from our mirror with no way to
      // recover access while the switch is off, which is precisely the
      // lock-out AC 5 forbids. AC 1 lists restore as its own entry point, and
      // Decision 11 gates "the subscribe CTA", not this.
      getSubscriptionMock.mockResolvedValue({
        ...mockSubscriptionNone.data,
        purchasesEnabled: false,
      })

      await render(<SettingsScreen />)

      await screen.findByTestId('premium-status-line')
      expect(screen.queryByTestId('premium-subscribe-monthly')).toBeNull()
      expect(screen.queryByTestId('premium-subscribe-annual')).toBeNull()
      expect(screen.queryByTestId('premium-restore')).not.toBeNull()
      expect(screen.queryByTestId('premium-unavailable')).toBeNull()
    })

    it('renders the graceful fallback instead of CTAs when the SDK is absent (Expo Go)', async () => {
      ensurePurchasesConfiguredMock.mockResolvedValue('unavailable')

      await render(<SettingsScreen />)

      const fallback = await screen.findByTestId('premium-unavailable')
      expect(fallback.textContent).toContain('Purchases')
      expect(screen.queryByTestId('premium-subscribe-monthly')).toBeNull()
      expect(screen.queryByTestId('premium-subscribe-annual')).toBeNull()
    })

    it('renders plan, period end, and a native manage entry for an active store subscription', async () => {
      getSubscriptionMock.mockResolvedValue(entitled())

      await render(<SettingsScreen />)

      const statusLine = await screen.findByTestId('premium-status-line')
      expect(statusLine.textContent).toContain('Premium Monthly')
      expect(statusLine.textContent).toContain('September')
      expect(screen.queryByTestId('premium-subscribe-monthly')).toBeNull()
      expect(screen.queryByTestId('premium-grace-banner')).toBeNull()

      fireEvent.click(screen.getByTestId('premium-manage'))
      await waitFor(() => {
        expect(showManageSubscriptionsMock).toHaveBeenCalledTimes(1)
      })
    })

    it('renders a web-manage hint instead of the native flow for a Stripe subscription', async () => {
      getSubscriptionMock.mockResolvedValue(entitled({ store: 'stripe' }))

      await render(<SettingsScreen />)

      const hint = await screen.findByTestId('premium-manage-web-hint')
      expect(hint.textContent).toContain('web')
      expect(screen.queryByTestId('premium-manage')).toBeNull()
    })

    it('keeps the active UI and adds the payment-issue banner in a grace period', async () => {
      getSubscriptionMock.mockResolvedValue(entitled({ status: 'grace_period' }))

      await render(<SettingsScreen />)

      const banner = await screen.findByTestId('premium-grace-banner')
      expect(banner.textContent).toContain('payment')
      expect(screen.getByTestId('premium-manage')).toBeTruthy()
      expect(screen.queryByTestId('premium-subscribe-monthly')).toBeNull()
    })

    it('renders the ended note plus subscribe CTAs after expiry', async () => {
      getSubscriptionMock.mockResolvedValue(
        entitled({ status: 'expired', willRenew: false })
      )

      await render(<SettingsScreen />)

      expect(await screen.findByTestId('premium-ended-note')).toBeTruthy()
      expect((await screen.findByTestId('premium-status-line')).textContent).toContain(
        'expired'
      )
      expect(await screen.findByTestId('premium-subscribe-monthly')).toBeTruthy()
    })

    it('alerts when the subscription status cannot be loaded', async () => {
      getSubscriptionMock.mockRejectedValue(new Error('status down'))

      await render(<SettingsScreen />)

      const alert = await screen.findByTestId('premium-load-error')
      expect(alert).toHaveAttribute('role', 'alert')
      expect(screen.queryByTestId('premium-subscribe-monthly')).toBeNull()
    })
  })

  // Story CC-8.5 AC3, review F1: a plan that will not renew (a recorded Stripe cancel
  // included) says so while access lasts, on the same status line the renewing plan uses.
  describe('non-renewing plans (review F1)', () => {
    const periodEnd = (iso: string) =>
      new Date(iso).toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      })
    const endingCopy = (plan: string, iso: string) =>
      `Premium is active on the ${plan} plan. It won't renew; access continues until ${periodEnd(iso)}.`
    const renewingCopy = (plan: string, iso: string) =>
      `Premium is active on the ${plan} plan. The current period ends ${periodEnd(iso)}.`
    const { currentPeriodEnd } = mockSubscriptionActive.data

    it('8.5-MOB-F1-01 an active plan that will not renew says access ends, and keeps the manage control', async () => {
      getSubscriptionMock.mockResolvedValue(entitled({ willRenew: false }))

      await render(<SettingsScreen />)

      const statusLine = await screen.findByTestId('premium-status-line')
      await waitFor(() =>
        expect(statusLine.textContent).toBe(
          endingCopy('Premium Monthly', currentPeriodEnd)
        )
      )
      expect(statusLine.textContent).not.toContain('The current period ends')
      expect(screen.getByTestId('premium-manage')).toBeTruthy()
      expect(screen.queryByTestId('premium-subscribe-monthly')).toBeNull()
      expect(screen.queryByTestId('premium-grace-banner')).toBeNull()
    })

    it('8.5-MOB-F1-02 an active plan that renews keeps the renewing copy', async () => {
      getSubscriptionMock.mockResolvedValue(entitled({ willRenew: true }))

      await render(<SettingsScreen />)

      const statusLine = await screen.findByTestId('premium-status-line')
      await waitFor(() =>
        expect(statusLine.textContent).toBe(
          renewingCopy('Premium Monthly', currentPeriodEnd)
        )
      )
      expect(statusLine.textContent).not.toContain("won't renew")
      expect(screen.getByTestId('premium-manage')).toBeTruthy()
    })

    it('8.5-MOB-F1-03 a grace period that will not renew says access ends and keeps the payment banner and manage control', async () => {
      getSubscriptionMock.mockResolvedValue(
        entitled({ status: 'grace_period', willRenew: false })
      )

      await render(<SettingsScreen />)

      const banner = await screen.findByTestId('premium-grace-banner')
      expect(banner.textContent).toContain('payment')
      expect(screen.getByTestId('premium-status-line').textContent).toBe(
        endingCopy('Premium Monthly', currentPeriodEnd)
      )
      expect(screen.getByTestId('premium-manage')).toBeTruthy()
    })

    it('8.5-MOB-F1-04 a canceled Stripe plan says access ends and still points to web management', async () => {
      getSubscriptionMock.mockResolvedValue(
        entitled({ store: 'stripe', productId: 'premium_annual', willRenew: false })
      )

      await render(<SettingsScreen />)

      const hint = await screen.findByTestId('premium-manage-web-hint')
      expect(hint.textContent).toContain('web')
      expect(screen.getByTestId('premium-status-line').textContent).toBe(
        endingCopy('Premium Annual', currentPeriodEnd)
      )
      expect(screen.queryByTestId('premium-manage')).toBeNull()
    })
  })

  describe('purchase outcomes (5.2-MOB-002..006)', () => {
    it('5.2-MOB-002 success: tracks the tap, refreshes, and renders the entitlement without polling', async () => {
      purchasePremiumPlanMock.mockResolvedValue({ kind: 'success' })
      refreshSubscriptionMock.mockResolvedValue(entitled())

      await render(<SettingsScreen />)
      fireEvent.click(await screen.findByTestId('premium-subscribe-monthly'))

      const statusLine = await screen.findByTestId('premium-status-line')
      await waitFor(() => {
        expect(statusLine.textContent).toContain('Premium Monthly')
      })
      expect(analyticsCaptureMock).toHaveBeenCalledWith('premium_subscribe_tapped', {
        plan: 'premium_monthly',
        surface: 'mobile_settings',
      })
      // The refresh already answered entitled; the poll must not start.
      expect(pollSubscriptionMock).not.toHaveBeenCalled()
      expect(screen.queryByTestId('premium-still-processing')).toBeNull()
    })

    it('5.2-MOB-002a success with webhook lag: polls after refresh and renders the polled entitlement', async () => {
      purchasePremiumPlanMock.mockResolvedValue({ kind: 'success' })
      refreshSubscriptionMock.mockResolvedValue(mockSubscriptionNone.data)
      pollSubscriptionMock.mockResolvedValue(entitled({ productId: 'premium_annual' }))

      await render(<SettingsScreen />)
      fireEvent.click(await screen.findByTestId('premium-subscribe-annual'))

      await waitFor(() => {
        expect(screen.getByTestId('premium-status-line').textContent).toContain(
          'Premium Annual'
        )
      })
      expect(pollSubscriptionMock).toHaveBeenCalledTimes(1)
    })

    it('5.2-MOB-001 terminal state: renders "still processing" when the bounded poll caps out', async () => {
      purchasePremiumPlanMock.mockResolvedValue({ kind: 'success' })
      refreshSubscriptionMock.mockRejectedValue(new Error('refresh down'))
      pollSubscriptionMock.mockResolvedValue(null)

      await render(<SettingsScreen />)
      fireEvent.click(await screen.findByTestId('premium-subscribe-monthly'))

      const terminal = await screen.findByTestId('premium-still-processing')
      expect(terminal.textContent).toContain('Still processing')
      // A none mid-poll never renders as failure (Decision 11).
      expect(screen.queryByTestId('premium-purchase-error')).toBeNull()
    })

    it('5.2-MOB-003 user-cancelled: returns quietly to idle with no error banner', async () => {
      purchasePremiumPlanMock.mockResolvedValue({ kind: 'user-cancelled' })

      await render(<SettingsScreen />)
      const monthly = await screen.findByTestId('premium-subscribe-monthly')
      fireEvent.click(monthly)

      await waitFor(() => {
        expect(purchasePremiumPlanMock).toHaveBeenCalledTimes(1)
      })
      await waitFor(() => {
        // react-native-web drops aria-disabled entirely once false.
        expect(monthly).not.toHaveAttribute('aria-disabled', 'true')
      })
      expect(screen.queryByTestId('premium-purchase-error')).toBeNull()
      expect(refreshSubscriptionMock).not.toHaveBeenCalled()
      expect(pollSubscriptionMock).not.toHaveBeenCalled()
    })

    it('5.2-MOB-004 sdk-unavailable: swaps the CTAs for the informational fallback', async () => {
      purchasePremiumPlanMock.mockResolvedValue({ kind: 'sdk-unavailable' })

      await render(<SettingsScreen />)
      fireEvent.click(await screen.findByTestId('premium-subscribe-monthly'))

      expect(await screen.findByTestId('premium-unavailable')).toBeTruthy()
      expect(screen.queryByTestId('premium-subscribe-monthly')).toBeNull()
      expect(screen.queryByTestId('premium-purchase-error')).toBeNull()
    })

    it('5.2-MOB-005 deferred (Ask to Buy): shows pending approval and never starts the poll', async () => {
      purchasePremiumPlanMock.mockResolvedValue({ kind: 'deferred' })

      await render(<SettingsScreen />)
      fireEvent.click(await screen.findByTestId('premium-subscribe-monthly'))

      const pending = await screen.findByTestId('premium-pending-approval')
      expect(pending.textContent).toContain('approval')
      expect(refreshSubscriptionMock).not.toHaveBeenCalled()
      expect(pollSubscriptionMock).not.toHaveBeenCalled()
      expect(screen.queryByTestId('premium-purchase-error')).toBeNull()
    })

    it('5.2-MOB-006 error: renders the localized purchase error as an alert', async () => {
      purchasePremiumPlanMock.mockResolvedValue({ kind: 'error' })

      await render(<SettingsScreen />)
      fireEvent.click(await screen.findByTestId('premium-subscribe-monthly'))

      const alert = await screen.findByTestId('premium-purchase-error')
      expect(alert).toHaveAttribute('role', 'alert')
      expect(alert.textContent).toBe(
        'The purchase could not be completed. Please try again.'
      )
      expect(pollSubscriptionMock).not.toHaveBeenCalled()
    })

    it('marks the tapped CTA busy while the store is answering, with no optimistic UI', async () => {
      let resolvePurchase: (outcome: { kind: 'user-cancelled' }) => void = () => undefined
      purchasePremiumPlanMock.mockImplementation(
        () =>
          new Promise((resolve) => {
            resolvePurchase = resolve
          })
      )

      await render(<SettingsScreen />)
      const monthly = await screen.findByTestId('premium-subscribe-monthly')
      fireEvent.click(monthly)

      await waitFor(() => {
        expect(monthly).toHaveAttribute('aria-busy', 'true')
      })
      expect(monthly).toHaveAttribute('aria-disabled', 'true')
      expect(screen.getByTestId('premium-restore')).toHaveAttribute(
        'aria-disabled',
        'true'
      )
      // Still the none status: nothing pretended the purchase already worked.
      expect(screen.getByTestId('premium-status-line').textContent).toBe(
        'You don’t have a Premium subscription.'
      )

      resolvePurchase({ kind: 'user-cancelled' })
      await waitFor(() => {
        expect(monthly).toHaveAttribute('aria-busy', 'false')
      })
    })

    it('ignores a second tap while a purchase is already in flight', async () => {
      let resolvePurchase: (outcome: { kind: 'user-cancelled' }) => void = () => undefined
      purchasePremiumPlanMock.mockImplementation(
        () =>
          new Promise((resolve) => {
            resolvePurchase = resolve
          })
      )

      await render(<SettingsScreen />)
      const monthly = await screen.findByTestId('premium-subscribe-monthly')
      fireEvent.click(monthly)
      fireEvent.click(monthly)
      fireEvent.click(screen.getByTestId('premium-subscribe-annual'))

      resolvePurchase({ kind: 'user-cancelled' })
      await waitFor(() => {
        expect(monthly).toHaveAttribute('aria-busy', 'false')
      })
      expect(purchasePremiumPlanMock).toHaveBeenCalledTimes(1)
    })
  })

  describe('restore purchases', () => {
    it('refreshes the server state after a successful store restore', async () => {
      restorePremiumPurchasesMock.mockResolvedValue({ kind: 'success' })
      refreshSubscriptionMock.mockResolvedValue(entitled())

      await render(<SettingsScreen />)
      fireEvent.click(await screen.findByTestId('premium-restore'))

      await waitFor(() => {
        expect(screen.getByTestId('premium-status-line').textContent).toContain(
          'Premium Monthly'
        )
      })
      expect(refreshSubscriptionMock).toHaveBeenCalledTimes(1)
    })

    it('surfaces a restore failure as the purchase error alert', async () => {
      restorePremiumPurchasesMock.mockResolvedValue({ kind: 'error' })

      await render(<SettingsScreen />)
      fireEvent.click(await screen.findByTestId('premium-restore'))

      expect(await screen.findByTestId('premium-purchase-error')).toBeTruthy()
    })

    it('falls back to the unavailable state when restore finds no SDK', async () => {
      restorePremiumPurchasesMock.mockResolvedValue({ kind: 'sdk-unavailable' })

      await render(<SettingsScreen />)
      fireEvent.click(await screen.findByTestId('premium-restore'))

      expect(await screen.findByTestId('premium-unavailable')).toBeTruthy()
    })

    // Story CC-7.7, CodeRabbit r2: a return to Profile re-reads the subscription. A restore that
    // starts and lands while that read is out owns the answer; the older read is dropped.
    it('7.7-NAT-017 a return read that answers after a restore keeps the restored subscription', async () => {
      onTestFinished(() => screenFocus.reset())
      restorePremiumPurchasesMock.mockResolvedValue({ kind: 'success' })
      refreshSubscriptionMock.mockResolvedValue(entitled())
      const statusLine = () => screen.getByTestId('premium-status-line').textContent

      await render(<SettingsScreen />)
      await screen.findByTestId('premium-restore')
      const noneStatus = statusLine()
      expect(noneStatus).not.toContain('Premium Monthly')

      let answerReturnRead!: (subscription: Subscription) => void
      getSubscriptionMock.mockReturnValueOnce(
        new Promise<Subscription>((resolve) => {
          answerReturnRead = resolve
        })
      )
      const readsBeforeReturn = getSubscriptionMock.mock.calls.length
      act(() => screenFocus.set(false))
      act(() => screenFocus.set(true))
      await waitFor(() =>
        expect(getSubscriptionMock).toHaveBeenCalledTimes(readsBeforeReturn + 1)
      )

      fireEvent.click(screen.getByTestId('premium-restore'))
      await waitFor(() => expect(statusLine()).toContain('Premium Monthly'))
      expect(refreshSubscriptionMock).toHaveBeenCalledTimes(1)

      // The return read answers with the pre-restore subscription, after the restore ended.
      await act(async () => {
        answerReturnRead(mockSubscriptionNone.data)
        await new Promise((resolve) => setTimeout(resolve, 0))
      })
      expect(statusLine()).toContain('Premium Monthly')

      // A return with no store round trip during its read still lands its answer.
      act(() => screenFocus.set(false))
      act(() => screenFocus.set(true))
      await waitFor(() => expect(statusLine()).toBe(noneStatus))
    })
  })

  // Learning path Step 108, see
  // _bmad-output/project-knowledge/learning-path-step-by-step.md#step-108-premium-state-resilience
  describe('premium:update (CC-8.5 AC4)', () => {
    const noneStatus = 'You don’t have a Premium subscription.'

    function ring() {
      act(() => premiumBell.ring())
    }

    function held<T>() {
      let resolve!: (value: T) => void
      let reject!: (error: Error) => void
      const promise = new Promise<T>((settle, fail) => {
        resolve = settle
        reject = fail
      })
      return { promise, resolve, reject }
    }

    it('8.5-MOB-BELL-01 a bell re-reads in place and shows the new plan', async () => {
      await render(<SettingsScreen />)
      const statusLine = await screen.findByTestId('premium-status-line')
      await waitFor(() => expect(statusLine.textContent).toBe(noneStatus))
      await waitFor(() => expect(premiumBell.listeners.size).toBeGreaterThan(0))
      const reads = getSubscriptionMock.mock.calls.length

      getSubscriptionMock.mockResolvedValue(entitled())
      ring()

      await waitFor(() =>
        expect(screen.getByTestId('premium-status-line').textContent).toContain(
          'Premium Monthly'
        )
      )
      expect(getSubscriptionMock).toHaveBeenCalledTimes(reads + 1)
      expect(screen.queryByTestId('premium-subscribe-monthly')).toBeNull()
    })

    it('8.5-MOB-BELL-02 a burst of bells while a read is out costs one follow-up read', async () => {
      await render(<SettingsScreen />)
      await screen.findByTestId('premium-subscribe-monthly')
      await waitFor(() => expect(premiumBell.listeners.size).toBeGreaterThan(0))
      const reads = getSubscriptionMock.mock.calls.length

      const out = held<typeof mockSubscriptionNone.data>()
      getSubscriptionMock.mockReturnValueOnce(out.promise)
      getSubscriptionMock.mockResolvedValue(entitled())
      ring()
      await waitFor(() => expect(getSubscriptionMock).toHaveBeenCalledTimes(reads + 1))
      for (let bell = 0; bell < 5; bell += 1) ring()
      out.resolve(mockSubscriptionNone.data)

      await waitFor(() =>
        expect(screen.getByTestId('premium-status-line').textContent).toContain(
          'Premium Monthly'
        )
      )
      expect(getSubscriptionMock).toHaveBeenCalledTimes(reads + 2)
    })

    it('8.5-MOB-BELL-03 a purchase in flight owns the section: bells during it read nothing, and one read follows once it ends (review F6)', async () => {
      const purchase = held<{ kind: 'success' }>()
      purchasePremiumPlanMock.mockReturnValue(purchase.promise)
      refreshSubscriptionMock.mockResolvedValue(entitled())

      await render(<SettingsScreen />)
      fireEvent.click(await screen.findByTestId('premium-subscribe-monthly'))
      await waitFor(() => expect(purchasePremiumPlanMock).toHaveBeenCalledOnce())
      const reads = getSubscriptionMock.mock.calls.length
      // What the pending read finds once the flow ends: the plan the bell announced.
      getSubscriptionMock.mockResolvedValue(entitled())

      ring()
      ring()
      // Give a stray read every chance to start before asserting it did not.
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 50))
      })
      expect(getSubscriptionMock).toHaveBeenCalledTimes(reads)

      purchase.resolve({ kind: 'success' })
      await waitFor(() =>
        expect(screen.getByTestId('premium-status-line').textContent).toContain(
          'Premium Monthly'
        )
      )
      // Two bells while the flow owned the section cost exactly one read after it.
      await waitFor(() => expect(getSubscriptionMock).toHaveBeenCalledTimes(reads + 1))
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 50))
      })
      expect(getSubscriptionMock).toHaveBeenCalledTimes(reads + 1)
      expect(screen.getByTestId('premium-status-line').textContent).toContain(
        'Premium Monthly'
      )
    })

    it('8.5-MOB-BELL-04 a failed bell read leaves the shown plan as it was', async () => {
      getSubscriptionMock.mockResolvedValue(entitled())
      await render(<SettingsScreen />)
      await waitFor(() =>
        expect(screen.getByTestId('premium-status-line').textContent).toContain(
          'Premium Monthly'
        )
      )
      await waitFor(() => expect(premiumBell.listeners.size).toBeGreaterThan(0))
      const reads = getSubscriptionMock.mock.calls.length

      getSubscriptionMock.mockRejectedValueOnce(new Error('offline'))
      ring()
      await waitFor(() => expect(getSubscriptionMock).toHaveBeenCalledTimes(reads + 1))
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 50))
      })
      expect(screen.getByTestId('premium-status-line').textContent).toContain(
        'Premium Monthly'
      )
      expect(screen.queryByTestId('premium-load-error')).toBeNull()
    })

    /** Lets a released read reach the section, with every chained update flushed. */
    async function land(release: () => void) {
      await act(async () => {
        release()
        await drainMacrotask()
        await drainMacrotask()
      })
    }

    const statusText = () => screen.getByTestId('premium-status-line').textContent

    // Review F6: the newest plan read wins, whichever answer comes back last.
    it('8.5-MOB-F6-01 a slow first read that answers after a bell read cannot replace the newer plan', async () => {
      const first = held<Subscription>()
      getSubscriptionMock.mockReturnValueOnce(first.promise)
      getSubscriptionMock.mockResolvedValue(entitled())

      await render(<SettingsScreen />)
      await waitFor(() => expect(getSubscriptionMock).toHaveBeenCalledTimes(1))
      await waitFor(() => expect(premiumBell.listeners.size).toBeGreaterThan(0))

      ring()
      await waitFor(() => expect(getSubscriptionMock).toHaveBeenCalledTimes(2))
      await waitFor(() => expect(statusText()).toContain('Premium Monthly'))

      // The first read was sent before the bell; it answers with the plan it saw then.
      await land(() => first.resolve(mockSubscriptionNone.data))
      expect(statusText()).toContain('Premium Monthly')
      expect(statusText()).not.toBe(noneStatus)
      expect(screen.queryByTestId('premium-subscribe-monthly')).toBeNull()
    })

    it('8.5-MOB-F6-06 a slow first read that fails after a bell read answered shows no load error', async () => {
      const first = held<Subscription>()
      getSubscriptionMock.mockReturnValueOnce(first.promise)
      getSubscriptionMock.mockResolvedValue(entitled())

      await render(<SettingsScreen />)
      await waitFor(() => expect(getSubscriptionMock).toHaveBeenCalledTimes(1))
      await waitFor(() => expect(premiumBell.listeners.size).toBeGreaterThan(0))
      ring()
      await waitFor(() => expect(statusText()).toContain('Premium Monthly'))

      await land(() => first.reject(new Error('status down')))
      expect(screen.queryByTestId('premium-load-error')).toBeNull()
      expect(statusText()).toContain('Premium Monthly')
    })

    it('8.5-MOB-F6-02 a slow return read that answers after a bell read cannot replace the newer plan', async () => {
      onTestFinished(() => screenFocus.reset())
      await render(<SettingsScreen />)
      await screen.findByTestId('premium-subscribe-monthly')
      await waitFor(() => expect(statusText()).toBe(noneStatus))
      await waitFor(() => expect(premiumBell.listeners.size).toBeGreaterThan(0))
      const reads = getSubscriptionMock.mock.calls.length

      const returnRead = held<Subscription>()
      getSubscriptionMock.mockReturnValueOnce(returnRead.promise)
      getSubscriptionMock.mockResolvedValue(entitled())
      act(() => screenFocus.set(false))
      act(() => screenFocus.set(true))
      await waitFor(() => expect(getSubscriptionMock).toHaveBeenCalledTimes(reads + 1))

      ring()
      await waitFor(() => expect(getSubscriptionMock).toHaveBeenCalledTimes(reads + 2))
      await waitFor(() => expect(statusText()).toContain('Premium Monthly'))

      await land(() => returnRead.resolve(mockSubscriptionNone.data))
      expect(statusText()).toContain('Premium Monthly')
      expect(screen.queryByTestId('premium-subscribe-monthly')).toBeNull()
    })

    it('8.5-MOB-F6-03 an older answer still lands when the newer bell read failed', async () => {
      onTestFinished(() => screenFocus.reset())
      await render(<SettingsScreen />)
      await waitFor(() => expect(statusText()).toBe(noneStatus))
      await waitFor(() => expect(premiumBell.listeners.size).toBeGreaterThan(0))
      const reads = getSubscriptionMock.mock.calls.length

      const returnRead = held<Subscription>()
      getSubscriptionMock.mockReturnValueOnce(returnRead.promise)
      getSubscriptionMock.mockRejectedValueOnce(new Error('offline'))
      act(() => screenFocus.set(false))
      act(() => screenFocus.set(true))
      await waitFor(() => expect(getSubscriptionMock).toHaveBeenCalledTimes(reads + 1))
      ring()
      await waitFor(() => expect(getSubscriptionMock).toHaveBeenCalledTimes(reads + 2))

      await land(() => returnRead.resolve(entitled()))
      await waitFor(() => expect(statusText()).toContain('Premium Monthly'))
      expect(screen.queryByTestId('premium-load-error')).toBeNull()
    })

    it('8.5-MOB-F6-04 a restore in flight owns the section: bells during it cost exactly one read after it', async () => {
      const restore = held<{ kind: 'success' }>()
      restorePremiumPurchasesMock.mockReturnValue(restore.promise)
      // The restore's own server read answers the plan it saw before the change the bell rang for.
      refreshSubscriptionMock.mockResolvedValue(mockSubscriptionNone.data)

      await render(<SettingsScreen />)
      await waitFor(() => expect(statusText()).toBe(noneStatus))
      await waitFor(() => expect(premiumBell.listeners.size).toBeGreaterThan(0))
      fireEvent.click(screen.getByTestId('premium-restore'))
      await waitFor(() => expect(restorePremiumPurchasesMock).toHaveBeenCalledOnce())
      const reads = getSubscriptionMock.mock.calls.length
      getSubscriptionMock.mockResolvedValue(entitled())

      ring()
      ring()
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 50))
      })
      expect(getSubscriptionMock).toHaveBeenCalledTimes(reads)

      restore.resolve({ kind: 'success' })
      await waitFor(() => expect(refreshSubscriptionMock).toHaveBeenCalledOnce())
      // Without the kept bell the restore's stale read would be the last word.
      await waitFor(() => expect(statusText()).toContain('Premium Monthly'))
      expect(getSubscriptionMock).toHaveBeenCalledTimes(reads + 1)
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 50))
      })
      expect(getSubscriptionMock).toHaveBeenCalledTimes(reads + 1)
      expect(statusText()).toContain('Premium Monthly')
    })

    it('8.5-MOB-F6-05 a bell during the final activation poll still lands: "Still processing" gives way to the plan', async () => {
      purchasePremiumPlanMock.mockResolvedValue({ kind: 'success' })
      refreshSubscriptionMock.mockResolvedValue(mockSubscriptionNone.data)
      const poll = held<null>()
      pollSubscriptionMock.mockReturnValue(poll.promise)

      await render(<SettingsScreen />)
      await waitFor(() => expect(premiumBell.listeners.size).toBeGreaterThan(0))
      fireEvent.click(await screen.findByTestId('premium-subscribe-monthly'))
      await waitFor(() => expect(pollSubscriptionMock).toHaveBeenCalledOnce())
      const reads = getSubscriptionMock.mock.calls.length
      // The activation landed after the poll's last request took its snapshot.
      getSubscriptionMock.mockResolvedValue(entitled())

      ring()
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 50))
      })
      expect(getSubscriptionMock).toHaveBeenCalledTimes(reads)

      poll.resolve(null)
      await waitFor(() => expect(statusText()).toContain('Premium Monthly'))
      expect(screen.queryByTestId('premium-still-processing')).toBeNull()
      expect(getSubscriptionMock).toHaveBeenCalledTimes(reads + 1)
    })

    // CodeRabbit review: the first access read is superseded by a newer one that already decided
    // the store setup; its late answer must not configure RevenueCat for a complimentary member.
    it('8.5-MOB-F6-07 a superseded first access answer never configures the store over a newer complimentary answer', async () => {
      const firstAccess = held<{ premium: false; source: 'none' }>()
      getPremiumAccessMock.mockReturnValueOnce(firstAccess.promise)
      getPremiumAccessMock.mockResolvedValue({ premium: true, source: 'complimentary' })

      await render(<SettingsScreen />)
      await waitFor(() => expect(premiumBell.listeners.size).toBeGreaterThan(0))
      ring()
      await waitFor(() => expect(getPremiumAccessMock).toHaveBeenCalledTimes(2))
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 50))
      })

      // The first read answers last, as a member with no grant.
      firstAccess.resolve({ premium: false, source: 'none' })
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 50))
      })
      expect(ensurePurchasesConfiguredMock).not.toHaveBeenCalled()
      expect(screen.queryByTestId('premium-subscribe-monthly')).toBeNull()
    })

    // CodeRabbit review: a bell read sent before a purchase starts is dropped when the flow moves
    // on; a cancelled flow reads nothing itself, so that read is replayed once.
    it('8.5-MOB-F6-08 a bell read made stale by a cancelled purchase is read once more and its answer shows', async () => {
      const purchase = held<{ kind: 'user-cancelled' }>()
      purchasePremiumPlanMock.mockReturnValue(purchase.promise)
      await render(<SettingsScreen />)
      await screen.findByTestId('premium-subscribe-monthly')
      await waitFor(() => expect(premiumBell.listeners.size).toBeGreaterThan(0))
      const reads = getSubscriptionMock.mock.calls.length

      const bellRead = held<typeof mockSubscriptionNone.data>()
      getSubscriptionMock.mockReturnValueOnce(bellRead.promise)
      ring()
      await waitFor(() => expect(getSubscriptionMock).toHaveBeenCalledTimes(reads + 1))
      // A purchase starts while the bell's read is out, and the member cancels it.
      fireEvent.click(screen.getByTestId('premium-subscribe-monthly'))
      await waitFor(() => expect(purchasePremiumPlanMock).toHaveBeenCalledOnce())
      purchase.resolve({ kind: 'user-cancelled' })
      getSubscriptionMock.mockResolvedValue(entitled())

      // The bell's read answers after the flow: dropped, then read once more.
      bellRead.resolve(mockSubscriptionNone.data)
      await waitFor(() =>
        expect(screen.getByTestId('premium-status-line').textContent).toContain(
          'Premium Monthly'
        )
      )
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 50))
      })
      expect(getSubscriptionMock).toHaveBeenCalledTimes(reads + 2)
    })

    // Review F8: the bell that confirms the plan retires the outcome note that was waiting for it.
    it.each([
      ['active', 'Premium Monthly'],
      ['grace_period', 'Premium Monthly'],
    ] as const)(
      '8.5-MOB-F8-01 an Ask to Buy approval rung in as %s clears "pending approval" and shows the plan',
      async (status, plan) => {
        purchasePremiumPlanMock.mockResolvedValue({ kind: 'deferred' })

        await render(<SettingsScreen />)
        await waitFor(() => expect(premiumBell.listeners.size).toBeGreaterThan(0))
        fireEvent.click(await screen.findByTestId('premium-subscribe-monthly'))
        const pending = await screen.findByTestId('premium-pending-approval')
        expect(pending.textContent).toContain('approval')
        const reads = getSubscriptionMock.mock.calls.length

        // The guardian approved; the store webhook recorded the plan and the server rang.
        getSubscriptionMock.mockResolvedValue(entitled({ status }))
        ring()

        await waitFor(() => expect(statusText()).toContain(plan))
        await waitFor(() =>
          expect(screen.queryByTestId('premium-pending-approval')).toBeNull()
        )
        expect(screen.queryByTestId('premium-subscribe-monthly')).toBeNull()
        expect(getSubscriptionMock).toHaveBeenCalledTimes(reads + 1)
      }
    )

    it('8.5-MOB-F8-02 an activation rung in after the poll capped out clears "Still processing" and shows the plan', async () => {
      purchasePremiumPlanMock.mockResolvedValue({ kind: 'success' })
      refreshSubscriptionMock.mockResolvedValue(mockSubscriptionNone.data)
      pollSubscriptionMock.mockResolvedValue(null)

      await render(<SettingsScreen />)
      await waitFor(() => expect(premiumBell.listeners.size).toBeGreaterThan(0))
      fireEvent.click(await screen.findByTestId('premium-subscribe-monthly'))
      expect(await screen.findByTestId('premium-still-processing')).toBeTruthy()

      getSubscriptionMock.mockResolvedValue(entitled())
      ring()

      await waitFor(() => expect(statusText()).toContain('Premium Monthly'))
      await waitFor(() =>
        expect(screen.queryByTestId('premium-still-processing')).toBeNull()
      )
    })

    it('8.5-MOB-F8-03 a bell that still finds no plan keeps "pending approval"', async () => {
      purchasePremiumPlanMock.mockResolvedValue({ kind: 'deferred' })

      await render(<SettingsScreen />)
      await waitFor(() => expect(premiumBell.listeners.size).toBeGreaterThan(0))
      fireEvent.click(await screen.findByTestId('premium-subscribe-monthly'))
      await screen.findByTestId('premium-pending-approval')
      const reads = getSubscriptionMock.mock.calls.length

      ring()
      await waitFor(() => expect(getSubscriptionMock).toHaveBeenCalledTimes(reads + 1))
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 50))
      })
      expect(screen.getByTestId('premium-pending-approval')).toBeTruthy()
      expect(statusText()).toBe(noneStatus)
    })
  })
})
