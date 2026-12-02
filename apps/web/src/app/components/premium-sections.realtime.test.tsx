// Learning path Step 108: Premium state resilience.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-108-premium-state-resilience
// Story CC-8.5 AC4: when the server rings `premium:update`, both web premium sections re-issue
// their own GETs and show the new state; the bounded activation poll stays the fallback.
//
// The one replaced seam is `usePremiumUpdates`, the socket subscription: a test rings it by hand
// (the transport and its server are proven in premium-transport.spec.ts and
// premium-realtime.integration.spec.ts). Everything after the bell is real: the section's
// re-read logic (`usePremiumRereads`), MSW-served GETs, and the rendered DOM.
import React, { useEffect } from 'react'
import { I18nextProvider } from 'react-i18next'
import { http, HttpResponse } from 'msw'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getI18n } from '../../i18n'
import { signInFixtureMember } from '../../test-utils/member-session'
import { useMswHandlers } from '../../test-utils/msw/runtime'
import type * as PremiumRealtimeModule from '../../lib/premium-realtime'
import { PremiumThemeSection } from './premium-theme-section'
import { SubscriptionSection } from './subscription-section'

const bell = vi.hoisted(() => {
  const listeners = new Set<() => void>()
  return {
    listeners,
    ring() {
      for (const listener of [...listeners]) listener()
    },
  }
})

vi.mock('../../lib/premium-realtime', async (importOriginal) => {
  const actual = await importOriginal<typeof PremiumRealtimeModule>()
  return {
    ...actual,
    usePremiumUpdates(onUpdate: () => void, enabled: boolean) {
      const latest = React.useRef(onUpdate)
      latest.current = onUpdate
      useEffect(() => {
        if (!enabled) return
        const listener = () => latest.current()
        bell.listeners.add(listener)
        return () => {
          bell.listeners.delete(listener)
        }
      }, [enabled])
    },
  }
})

const router = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn() }))
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  useSearchParams: () => new URLSearchParams(window.location.search),
  usePathname: () => window.location.pathname,
}))

const SUBSCRIPTION_PATH = '/api/v1/commerce/subscription'
const REFRESH_PATH = '/api/v1/commerce/subscription/refresh'
const THEME_PATH = '/api/v1/commerce/premium/theme'

const NONE = {
  status: 'none',
  store: null,
  productId: null,
  willRenew: null,
  currentPeriodEnd: null,
  syncedAt: null,
  purchasesEnabled: true,
}
const ACTIVE = {
  status: 'active',
  store: 'stripe',
  productId: 'premium_monthly',
  willRenew: true,
  currentPeriodEnd: '2026-09-12T00:00:00.000Z',
  syncedAt: '2026-08-12T08:00:00.000Z',
  purchasesEnabled: true,
}

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>((settle) => {
    resolve = settle
  })
  return { promise, resolve }
}

/** A GET whose answers come from a list, one per request; the last answer repeats. */
function useScriptedGet(path: string, answers: (() => Promise<Response> | Response)[]) {
  const calls = { count: 0 }
  useMswHandlers(
    http.get(path, () => {
      const answer = answers[Math.min(calls.count, answers.length - 1)]!
      calls.count += 1
      return answer()
    })
  )
  return calls
}

function ring() {
  act(() => bell.ring())
}

/** A server error answer for a premium GET. */
function serverError() {
  return HttpResponse.json({ statusCode: 500, message: 'x' }, { status: 500 })
}

/**
 * Yields enough real event-loop turns for an answered request to reach the component, so a
 * claim that no further request went out is not made before the code that would send it ran.
 */
async function drainSettledResponses(): Promise<void> {
  for (let turn = 0; turn < 20; turn += 1) {
    await act(
      () =>
        new Promise<void>((resolve) => {
          setTimeout(resolve, 0)
        })
    )
  }
}

function renderWith(element: React.ReactElement) {
  return render(<I18nextProvider i18n={getI18n()}>{element}</I18nextProvider>)
}

beforeEach(() => {
  window.sessionStorage.clear()
  window.history.replaceState(null, '', '/settings')
  bell.listeners.clear()
})

afterEach(() => {
  vi.useRealTimers()
  window.sessionStorage.clear()
  window.history.replaceState(null, '', '/')
  document.documentElement.removeAttribute('data-theme')
})

describe('SubscriptionSection on premium:update (CC-8.5 AC4)', () => {
  it('8.5-WEB-BELL-SUB-01 a bell re-reads in place and shows the new plan without a loading state', async () => {
    signInFixtureMember()
    const held = deferred()
    const calls = useScriptedGet(SUBSCRIPTION_PATH, [
      () => HttpResponse.json({ data: NONE }),
      async () => {
        await held.promise
        return HttpResponse.json({ data: ACTIVE })
      },
    ])
    renderWith(<SubscriptionSection />)
    const section = await screen.findByTestId('premium-subscription-section')
    await screen.findByTestId('premium-status-line')
    expect(screen.queryByTestId('premium-manage-button')).not.toBeInTheDocument()

    ring()
    await waitFor(() => expect(calls.count).toBe(2))
    // In place: the plan stays on screen and the section never claims to be loading.
    expect(screen.getByTestId('premium-status-line')).toBeInTheDocument()
    expect(section).toHaveAttribute('aria-busy', 'false')

    held.resolve()
    expect(await screen.findByTestId('premium-manage-button')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('8.5-WEB-BELL-SUB-02 a burst of bells while a read is out costs one follow-up read', async () => {
    signInFixtureMember()
    const held = deferred()
    const calls = useScriptedGet(SUBSCRIPTION_PATH, [
      () => HttpResponse.json({ data: NONE }),
      async () => {
        await held.promise
        return HttpResponse.json({ data: NONE })
      },
      () => HttpResponse.json({ data: ACTIVE }),
    ])
    renderWith(<SubscriptionSection />)
    await screen.findByTestId('premium-status-line')

    ring()
    await waitFor(() => expect(calls.count).toBe(2))
    for (let extra = 0; extra < 5; extra += 1) ring()
    held.resolve()

    expect(await screen.findByTestId('premium-manage-button')).toBeInTheDocument()
    expect(calls.count).toBe(3)
  })

  it('8.5-WEB-BELL-SUB-03 a bell on a failed read recovers it like the retry', async () => {
    signInFixtureMember()
    const calls = useScriptedGet(SUBSCRIPTION_PATH, [
      () => HttpResponse.json({ statusCode: 500, message: 'x' }, { status: 500 }),
      () => HttpResponse.json({ data: ACTIVE }),
    ])
    renderWith(<SubscriptionSection />)
    await screen.findByRole('alert')

    ring()
    expect(await screen.findByTestId('premium-manage-button')).toBeInTheDocument()
    expect(calls.count).toBe(2)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('8.5-WEB-BELL-SUB-04 nobody listens while signed out, and the listener leaves on unmount', async () => {
    const view = renderWith(<SubscriptionSection />)
    await screen.findByTestId('premium-signed-out-hint')
    expect(bell.listeners.size).toBe(0)
    view.unmount()

    signInFixtureMember()
    useScriptedGet(SUBSCRIPTION_PATH, [() => HttpResponse.json({ data: NONE })])
    const signedIn = renderWith(<SubscriptionSection />)
    await screen.findByTestId('premium-status-line')
    await waitFor(() => expect(bell.listeners.size).toBe(1))
    signedIn.unmount()
    expect(bell.listeners.size).toBe(0)
  })

  it('8.5-WEB-BELL-SUB-05 during the checkout poll a bell that lands on an entitled plan ends the poll early', async () => {
    vi.useFakeTimers()
    signInFixtureMember()
    window.history.replaceState(null, '', '/settings?checkout=success')
    let refreshes = 0
    useMswHandlers(
      http.post(REFRESH_PATH, () => {
        refreshes += 1
        return HttpResponse.json({ data: NONE })
      })
    )
    const reads = useScriptedGet(SUBSCRIPTION_PATH, [
      () => HttpResponse.json({ data: ACTIVE }),
    ])

    renderWith(<SubscriptionSection />)
    await act(() => vi.advanceTimersByTimeAsync(0))
    await vi.waitFor(() => expect(refreshes).toBe(1))
    expect(screen.getByTestId('premium-status-region')).toHaveTextContent(
      'Payment received. Activating your Premium subscription…'
    )
    expect(reads.count).toBe(0)

    // The webhook landed well before the poll's next 5 s tick: the bell reads it now.
    ring()
    await vi.waitFor(() => expect(reads.count).toBe(1))
    await vi.waitFor(() =>
      expect(screen.getByTestId('premium-status-region')).not.toHaveTextContent(
        'Activating'
      )
    )
    expect(screen.getByTestId('premium-manage-button')).toBeInTheDocument()

    // The poll ended: no further tick reads.
    await act(() => vi.advanceTimersByTimeAsync(30_000))
    expect(reads.count).toBe(1)
    expect(refreshes).toBe(1)
  })

  it('8.5-WEB-BELL-SUB-06 during the checkout poll a bell that is still not entitled leaves the poll running', async () => {
    vi.useFakeTimers()
    signInFixtureMember()
    window.history.replaceState(null, '', '/settings?checkout=success')
    useMswHandlers(http.post(REFRESH_PATH, () => HttpResponse.json({ data: NONE })))
    const reads = useScriptedGet(SUBSCRIPTION_PATH, [
      () => HttpResponse.json({ data: NONE }),
      () => HttpResponse.json({ data: NONE }),
      () => HttpResponse.json({ data: ACTIVE }),
    ])

    renderWith(<SubscriptionSection />)
    await act(() => vi.advanceTimersByTimeAsync(0))
    await vi.waitFor(() =>
      expect(screen.getByTestId('premium-status-region')).toHaveTextContent('Activating')
    )

    ring()
    await vi.waitFor(() => expect(reads.count).toBe(1))
    expect(screen.getByTestId('premium-status-region')).toHaveTextContent('Activating')

    // The poll keeps its own 5 s schedule and reaches the entitlement itself.
    await act(() => vi.advanceTimersByTimeAsync(5_000))
    await vi.waitFor(() => expect(reads.count).toBe(2))
    await act(() => vi.advanceTimersByTimeAsync(5_000))
    await vi.waitFor(() => expect(reads.count).toBe(3))
    await vi.waitFor(() =>
      expect(screen.getByTestId('premium-manage-button')).toBeInTheDocument()
    )
  })

  /*
   * Review F13: a bell can see the activation while the poll's own scheduled GET is still out.
   * When that GET then fails, the poll must not count it, reschedule, or (on the last attempt)
   * fall to the terminal "Still processing" state over the plan the bell already showed.
   */
  it('8.5-WEB-F13-01 a bell activation while the final scheduled poll is out survives that poll failing', async () => {
    vi.useFakeTimers()
    signInFixtureMember()
    window.history.replaceState(null, '', '/settings?checkout=success')
    let refreshes = 0
    useMswHandlers(
      http.post(REFRESH_PATH, () => {
        refreshes += 1
        return HttpResponse.json({ data: NONE })
      })
    )
    // The opening refresh is attempt 1, so the 23rd GET is attempt 24: the capped last poll.
    const finalPoll = deferred()
    const FINAL_POLL_READ = 23
    const reads = useScriptedGet(SUBSCRIPTION_PATH, [
      ...Array.from(
        { length: FINAL_POLL_READ - 1 },
        () => () => HttpResponse.json({ data: NONE })
      ),
      async () => {
        await finalPoll.promise
        return serverError()
      },
      () => HttpResponse.json({ data: ACTIVE }),
    ])

    renderWith(<SubscriptionSection />)
    await act(() => vi.advanceTimersByTimeAsync(0))
    await vi.waitFor(() => expect(refreshes).toBe(1))
    for (let read = 1; read <= FINAL_POLL_READ; read += 1) {
      await act(() => vi.advanceTimersByTimeAsync(5_000))
      await vi.waitFor(() => expect(reads.count).toBe(read))
    }
    const region = screen.getByTestId('premium-status-region')
    expect(region).toHaveTextContent('Activating')

    // The webhook lands; the bell reads the active plan while the final poll is still out.
    ring()
    await vi.waitFor(() => expect(reads.count).toBe(FINAL_POLL_READ + 1))
    await vi.waitFor(() =>
      expect(screen.getByTestId('premium-manage-button')).toBeInTheDocument()
    )
    expect(region).not.toHaveTextContent('Activating')

    // Now the crossed final poll fails.
    finalPoll.resolve()
    await act(() => vi.advanceTimersByTimeAsync(60_000))

    expect(region).not.toHaveTextContent('Still processing')
    expect(region).not.toHaveTextContent('Activating')
    expect(screen.getByTestId('premium-manage-button')).toBeInTheDocument()
    expect(screen.getByTestId('premium-status-line')).toHaveTextContent(
      'Premium is active: Premium Monthly.'
    )
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    // The poll is over: no further poll request, no second refresh.
    expect(reads.count).toBe(FINAL_POLL_READ + 1)
    expect(refreshes).toBe(1)
  })

  /*
   * CodeRabbit review: a scheduled poll GET sent before the member cancels can answer after a
   * bell GET sent after the cancel was recorded. The poll's renewing plan activates; the bell's
   * non-renewing plan must still be shown, never dropped because activation came first.
   */
  it('8.5-WEB-F13-02 a bell read sent after a cancel still lands when an older poll read activated first', async () => {
    vi.useFakeTimers()
    signInFixtureMember()
    window.history.replaceState(null, '', '/settings?checkout=success')
    useMswHandlers(http.post(REFRESH_PATH, () => HttpResponse.json({ data: NONE })))
    const ENDING = { ...ACTIVE, willRenew: false }
    const pollRead = deferred()
    const bellRead = deferred()
    const reads = useScriptedGet(SUBSCRIPTION_PATH, [
      async () => {
        await pollRead.promise
        return HttpResponse.json({ data: ACTIVE })
      },
      async () => {
        await bellRead.promise
        return HttpResponse.json({ data: ENDING })
      },
      () => HttpResponse.json({ data: ENDING }),
    ])

    renderWith(<SubscriptionSection />)
    await act(() => vi.advanceTimersByTimeAsync(0))
    const region = screen.getByTestId('premium-status-region')
    await vi.waitFor(() => expect(region).toHaveTextContent('Activating'))

    // The poll's scheduled read goes out, then the member cancels and the bell reads again.
    await act(() => vi.advanceTimersByTimeAsync(5_000))
    await vi.waitFor(() => expect(reads.count).toBe(1))
    ring()
    await vi.waitFor(() => expect(reads.count).toBe(2))

    // The older poll read answers first, with the plan from before the cancel.
    pollRead.resolve()
    await vi.waitFor(() =>
      expect(screen.getByTestId('premium-manage-button')).toBeInTheDocument()
    )
    // The bell read from after the cancel answers last; its plan is what the member sees.
    bellRead.resolve()
    await act(() => vi.advanceTimersByTimeAsync(60_000))
    expect(region).not.toHaveTextContent('Activating')
    expect(screen.getByTestId('premium-status-line')).toHaveTextContent(
      "It won't renew; access continues until"
    )
  })

  it('8.5-WEB-F13-03 an older poll read that answers after a newer bell read never replaces its plan', async () => {
    vi.useFakeTimers()
    signInFixtureMember()
    window.history.replaceState(null, '', '/settings?checkout=success')
    useMswHandlers(http.post(REFRESH_PATH, () => HttpResponse.json({ data: NONE })))
    const ENDING = { ...ACTIVE, willRenew: false }
    const pollRead = deferred()
    const reads = useScriptedGet(SUBSCRIPTION_PATH, [
      async () => {
        await pollRead.promise
        return HttpResponse.json({ data: ACTIVE })
      },
      () => HttpResponse.json({ data: ENDING }),
    ])

    renderWith(<SubscriptionSection />)
    await act(() => vi.advanceTimersByTimeAsync(0))
    const region = screen.getByTestId('premium-status-region')
    await vi.waitFor(() => expect(region).toHaveTextContent('Activating'))

    await act(() => vi.advanceTimersByTimeAsync(5_000))
    await vi.waitFor(() => expect(reads.count).toBe(1))
    // The member cancels; the bell's newer read answers first and activates.
    ring()
    await vi.waitFor(() => expect(reads.count).toBe(2))
    await vi.waitFor(() =>
      expect(screen.getByTestId('premium-status-line')).toHaveTextContent(
        "It won't renew; access continues until"
      )
    )
    // The older poll read answers last with the plan from before the cancel.
    pollRead.resolve()
    await act(() => vi.advanceTimersByTimeAsync(60_000))
    expect(region).not.toHaveTextContent('Activating')
    expect(screen.getByTestId('premium-status-line')).toHaveTextContent(
      "It won't renew; access continues until"
    )
    expect(reads.count).toBe(2)
  })
})

describe('PremiumThemeSection on premium:update (CC-8.5 AC4)', () => {
  const themeBody = (overrides: Record<string, unknown> = {}) => ({
    data: { theme: null, isEntitled: true, themesEnabled: true, ...overrides },
  })

  it('8.5-WEB-BELL-THEME-01 a bell re-reads in place: the gallery stays and the palette the server now resolves is applied', async () => {
    signInFixtureMember()
    const calls = useScriptedGet(THEME_PATH, [
      () => HttpResponse.json(themeBody()),
      () => HttpResponse.json(themeBody({ theme: 'jewel_radiance' })),
    ])
    renderWith(<PremiumThemeSection />)
    const gallery = await screen.findByTestId('premium-theme-gallery')

    ring()
    await waitFor(() =>
      expect(document.documentElement.getAttribute('data-theme')).toBe('jewel_radiance')
    )
    expect(calls.count).toBe(2)
    expect(screen.getByTestId('premium-theme-gallery')).toBe(gallery)
    expect(
      within(screen.getByTestId('premium-theme-option-jewel_radiance')).getByText(
        'Selected'
      )
    ).toBeInTheDocument()
  })

  it('8.5-WEB-BELL-THEME-02 a bell after the entitlement ended shows the locked panel and the Default palette', async () => {
    signInFixtureMember()
    useScriptedGet(THEME_PATH, [
      () => HttpResponse.json(themeBody({ theme: 'winter_metallic' })),
      () => HttpResponse.json(themeBody({ theme: null, isEntitled: false })),
    ])
    renderWith(<PremiumThemeSection />)
    await screen.findByTestId('premium-theme-gallery')
    await waitFor(() =>
      expect(document.documentElement.getAttribute('data-theme')).toBe('winter_metallic')
    )

    ring()
    expect(await screen.findByTestId('premium-theme-locked')).toBeInTheDocument()
    expect(screen.queryByTestId('premium-theme-gallery')).not.toBeInTheDocument()
    expect(document.documentElement.getAttribute('data-theme')).toBe('')
  })

  it('8.5-WEB-BELL-THEME-03 one bell reaches both sections on the page', async () => {
    signInFixtureMember()
    const theme = useScriptedGet(THEME_PATH, [() => HttpResponse.json(themeBody())])
    const plan = useScriptedGet(SUBSCRIPTION_PATH, [
      () => HttpResponse.json({ data: ACTIVE }),
    ])
    renderWith(
      <>
        <SubscriptionSection />
        <PremiumThemeSection />
      </>
    )
    await screen.findByTestId('premium-theme-gallery')
    await screen.findByTestId('premium-manage-button')
    await waitFor(() => expect(bell.listeners.size).toBe(2))

    ring()
    await waitFor(() => expect(theme.count).toBe(2))
    await waitFor(() => expect(plan.count).toBe(2))
  })
})

/*
 * Review F7: a bell that rings while a palette save is out is queued, never dropped. A read that
 * overlaps a save may answer for the palette the save replaced, so the section reads exactly once
 * more after the save settles, and an entitlement lost meanwhile still reaches the gallery.
 */
describe('PremiumThemeSection bell during a palette save (CC-8.5 review F7)', () => {
  const themeBody = (overrides: Record<string, unknown> = {}) => ({
    data: { theme: null, isEntitled: true, themesEnabled: true, ...overrides },
  })

  /** A PUT held until the test releases it, answering with the saved palette. */
  function useHeldSave(theme: string) {
    const held = deferred()
    const calls = { count: 0 }
    useMswHandlers(
      http.put(THEME_PATH, async () => {
        calls.count += 1
        await held.promise
        return HttpResponse.json(themeBody({ theme }))
      })
    )
    return { calls, release: held.resolve }
  }

  async function openGallery() {
    renderWith(<PremiumThemeSection />)
    await screen.findByTestId('premium-theme-gallery')
    await waitFor(() => expect(bell.listeners.size).toBe(1))
  }

  function activeTheme() {
    return document.documentElement.getAttribute('data-theme')
  }

  it('8.5-WEB-F7-01 a bell during a pending save sends no read then, and exactly one read after the save settles', async () => {
    signInFixtureMember()
    const save = useHeldSave('jewel_radiance')
    const reads = useScriptedGet(THEME_PATH, [
      () => HttpResponse.json(themeBody()),
      () => HttpResponse.json(themeBody({ theme: 'jewel_radiance' })),
    ])
    await openGallery()

    fireEvent.click(screen.getByTestId('premium-theme-option-jewel_radiance'))
    await waitFor(() => expect(save.calls.count).toBe(1))
    ring()
    ring()
    await drainSettledResponses()
    expect(reads.count).toBe(1)

    save.release()
    await waitFor(() => expect(reads.count).toBe(2))
    await waitFor(() => expect(activeTheme()).toBe('jewel_radiance'))
    await drainSettledResponses()
    expect(reads.count).toBe(2)
    expect(save.calls.count).toBe(1)
    expect(
      within(screen.getByTestId('premium-theme-option-jewel_radiance')).getByText(
        'Selected'
      )
    ).toBeInTheDocument()
  })

  it('8.5-WEB-F7-02 an entitlement loss reported by the read after the save wins over the successful save', async () => {
    signInFixtureMember()
    const save = useHeldSave('jewel_radiance')
    const reads = useScriptedGet(THEME_PATH, [
      () => HttpResponse.json(themeBody()),
      () => HttpResponse.json(themeBody({ theme: null, isEntitled: false })),
    ])
    await openGallery()

    fireEvent.click(screen.getByTestId('premium-theme-option-jewel_radiance'))
    await waitFor(() => expect(save.calls.count).toBe(1))
    // The entitlement ends server-side while the save is out.
    ring()

    save.release()
    expect(await screen.findByTestId('premium-theme-locked')).toBeInTheDocument()
    await drainSettledResponses()
    expect(screen.queryByTestId('premium-theme-gallery')).not.toBeInTheDocument()
    expect(screen.getByTestId('premium-theme-locked')).toBeInTheDocument()
    expect(activeTheme()).toBe('')
    expect(reads.count).toBe(2)
  })

  it('8.5-WEB-F7-03 a bell read already out when the save starts is dropped and read again after the save', async () => {
    signInFixtureMember()
    const save = useHeldSave('jewel_radiance')
    const bellRead = deferred()
    const reads = useScriptedGet(THEME_PATH, [
      () => HttpResponse.json(themeBody()),
      async () => {
        await bellRead.promise
        // Answers for the palette the save is about to replace.
        return HttpResponse.json(themeBody())
      },
      () => HttpResponse.json(themeBody({ theme: null, isEntitled: false })),
    ])
    await openGallery()

    ring()
    await waitFor(() => expect(reads.count).toBe(2))
    // The gallery stays in place while the bell's read is out, so the member can still pick.
    fireEvent.click(screen.getByTestId('premium-theme-option-jewel_radiance'))
    await waitFor(() => expect(save.calls.count).toBe(1))
    bellRead.resolve()
    await drainSettledResponses()
    expect(reads.count).toBe(2)

    save.release()
    expect(await screen.findByTestId('premium-theme-locked')).toBeInTheDocument()
    await drainSettledResponses()
    expect(reads.count).toBe(3)
    expect(activeTheme()).toBe('')
  })

  // CodeRabbit review: the bell's read outlives the save. Dropping it for the save is right, but
  // the save has already settled, so the reread must be scheduled by the dropped read itself.
  it('8.5-WEB-F7-05 a bell read that settles after the save finished is dropped and read again once', async () => {
    signInFixtureMember()
    const save = useHeldSave('jewel_radiance')
    const bellRead = deferred()
    const reads = useScriptedGet(THEME_PATH, [
      () => HttpResponse.json(themeBody()),
      async () => {
        await bellRead.promise
        // Answers for the palette the save is about to replace.
        return HttpResponse.json(themeBody())
      },
      () => HttpResponse.json(themeBody({ theme: null, isEntitled: false })),
    ])
    await openGallery()

    ring()
    await waitFor(() => expect(reads.count).toBe(2))
    fireEvent.click(screen.getByTestId('premium-theme-option-jewel_radiance'))
    await waitFor(() => expect(save.calls.count).toBe(1))
    save.release()
    await waitFor(() => expect(activeTheme()).toBe('jewel_radiance'))
    await drainSettledResponses()
    expect(reads.count).toBe(2)

    // The bell's read lands only now, after the save settled: its stale answer is never applied,
    // and the change it was sent for is read once more.
    bellRead.resolve()
    expect(await screen.findByTestId('premium-theme-locked')).toBeInTheDocument()
    await drainSettledResponses()
    expect(reads.count).toBe(3)
    expect(activeTheme()).toBe('')
  })

  it('8.5-WEB-F7-04 a save with no bell sends no extra read', async () => {
    signInFixtureMember()
    const save = useHeldSave('jewel_radiance')
    const reads = useScriptedGet(THEME_PATH, [() => HttpResponse.json(themeBody())])
    await openGallery()

    fireEvent.click(screen.getByTestId('premium-theme-option-jewel_radiance'))
    await waitFor(() => expect(save.calls.count).toBe(1))
    save.release()
    await waitFor(() => expect(activeTheme()).toBe('jewel_radiance'))
    await drainSettledResponses()
    expect(reads.count).toBe(1)
    expect(screen.getByTestId('premium-theme-gallery')).toBeInTheDocument()
  })
})
