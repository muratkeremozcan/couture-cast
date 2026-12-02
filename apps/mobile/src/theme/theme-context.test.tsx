// Learning path Step 108: Premium state resilience.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-108-premium-state-resilience
// Story 5.3 Task 6: the app-wide premium palette provider.
//
// The settings section's suite covers the states a reader can see. This one covers the
// two things that live only here: the classification of every failure reason into a
// render state, and the no-provider fallback that keeps a stray consumer on Default
// instead of throwing. Both are AC 6 surface area: the section renders them, but this
// is where the decision is made.
import type * as ReactNativeModule from 'react-native'
import { useSyncExternalStore } from 'react'
import { http, HttpResponse } from 'msw'
import { act, screen, waitFor } from '@testing-library/react'
import { cleanup, render } from 'vitest-browser-react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { premiumPalettes } from '@couture/utils'

// Story CC-7.9 D5: the palette follows the OS scheme, so each test pins the scheme it reads.
const scheme = vi.hoisted(() => ({ current: 'light' as 'dark' | 'light' }))
vi.mock('react-native', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactNativeModule>()
  return { ...actual, useColorScheme: () => scheme.current }
})

// Story CC-8.5 AC4: the `/premium` socket subscription is the replaced seam; a test rings the
// bell by hand. Effect semantics are kept, so a listener exists only while the provider enables it.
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

import { server } from '../test-utils/msw/server'
import { drainMacrotask } from '../test-utils/drain-macrotask'
import {
  mobileApplicationUserId,
  setMobileAccessTokenResolver,
  setMobileApplicationUserId,
  subscribeMobileApplicationUser,
} from '../lib/mobile-auth'
import { AppThemeProvider, useAppTheme } from './theme-context'
import { DEFAULT_THEME_PALETTE, PREMIUM_THEME_PALETTES } from './theme-palettes'

const THEME_ROUTE = '*/api/v1/commerce/premium/theme'

const errorEnvelope = (statusCode: number, message: string) =>
  HttpResponse.json({ statusCode, message, error: 'Error' }, { status: statusCode })

/** Renders the whole context value as text, so every field is assertable. */
function ThemeProbe() {
  const { themeKey, palette, isEntitled, themesEnabled, status } = useAppTheme()

  return (
    <div
      data-testid="probe"
      data-status={status}
      data-theme-key={themeKey ?? 'null'}
      data-entitled={String(isEntitled)}
      data-themes-enabled={String(themesEnabled)}
      // Story CC-8.5 AC5: a stop list, rendered as its comma-joined stops.
      data-card-bg={palette.cardBg.join(',')}
    />
  )
}

async function renderProbe() {
  await render(
    <AppThemeProvider>
      <ThemeProbe />
    </AppThemeProvider>
  )
  return screen.getByTestId('probe')
}

describe('AppThemeProvider', () => {
  let restoreAccessTokenResolver: (() => void) | undefined

  beforeAll(() => {
    process.env.EXPO_PUBLIC_API_BASE_URL =
      typeof window !== 'undefined' ? window.location.origin : 'https://mock-api.test'
  })

  beforeEach(() => {
    restoreAccessTokenResolver = setMobileAccessTokenResolver(() => 'session-token')
  })

  afterEach(() => {
    restoreAccessTokenResolver?.()
    restoreAccessTokenResolver = undefined
    scheme.current = 'light'
  })

  it('applies the palette the server resolved, on mount, with no caller action', async () => {
    server.use(
      http.get(THEME_ROUTE, () =>
        HttpResponse.json({
          data: { theme: 'jewel_radiance', isEntitled: true, themesEnabled: true },
        })
      )
    )

    const probe = await renderProbe()

    await waitFor(() => {
      expect(probe.dataset.status).toBe('ready')
    })
    expect(probe.dataset.themeKey).toBe('jewel_radiance')
    expect(probe.dataset.cardBg).toBe(
      PREMIUM_THEME_PALETTES.jewel_radiance.cardBg.join(',')
    )
    expect(probe.dataset.entitled).toBe('true')
  })

  it('CC-7.9 D5: serves the chosen palette in its dark variant when the OS is dark', async () => {
    scheme.current = 'dark'
    server.use(
      http.get(THEME_ROUTE, () =>
        HttpResponse.json({
          data: { theme: 'jewel_radiance', isEntitled: true, themesEnabled: true },
        })
      )
    )

    const probe = await renderProbe()

    await waitFor(() => {
      expect(probe.dataset.status).toBe('ready')
    })
    expect(probe.dataset.themeKey).toBe('jewel_radiance')
    expect(probe.dataset.cardBg).toBe(
      premiumPalettes.jewel_radiance.dark.cardBg.join(',')
    )
    expect(probe.dataset.cardBg).not.toBe(
      PREMIUM_THEME_PALETTES.jewel_radiance.cardBg.join(',')
    )
  })

  /**
   * A reader with no session is a different fact from a read that failed, and the two get
   * different copy in the section: sign in first, versus "we could not load this". Reading
   * a 401 as an error would tell a signed-in subscriber their session had ended whenever
   * the network hiccupped, and reading a failure as signed-out would do the reverse.
   */
  it('reads a 401 as signed-out, on Default, rather than as a failure', async () => {
    server.use(http.get(THEME_ROUTE, () => errorEnvelope(401, 'Unauthorized')))

    const probe = await renderProbe()

    await waitFor(() => {
      expect(probe.dataset.status).toBe('signed-out')
    })
    expect(probe.dataset.themeKey).toBe('null')
    expect(probe.dataset.cardBg).toBe(DEFAULT_THEME_PALETTE.cardBg.join(','))
  })

  it('reads a 403 as a resolved, non-entitled reader on Default', async () => {
    server.use(http.get(THEME_ROUTE, () => errorEnvelope(403, 'Premium required.')))

    const probe = await renderProbe()

    // `ready`, not `failed`: the server answered, and its answer was "not entitled".
    // That is what lets the section render the locked upsell instead of an error.
    await waitFor(() => {
      expect(probe.dataset.status).toBe('ready')
    })
    expect(probe.dataset.entitled).toBe('false')
    expect(probe.dataset.themeKey).toBe('null')
  })

  /**
   * The kill switch stops the ability to change a palette, not the palette itself. A
   * stored choice survives it, which is what the section's "your saved choice is kept"
   * copy promises.
   */
  it('reads a 503 as themes disabled while staying resolved', async () => {
    server.use(http.get(THEME_ROUTE, () => errorEnvelope(503, 'Themes unavailable.')))

    const probe = await renderProbe()

    await waitFor(() => {
      expect(probe.dataset.status).toBe('ready')
    })
    expect(probe.dataset.themesEnabled).toBe('false')
  })

  /**
   * A read that failed tells us nothing about entitlement, so the honest state is Default
   * plus an error. An upsell there would insult a paying subscriber.
   */
  it('falls back to Default and reports failure for an unclassifiable error', async () => {
    server.use(http.get(THEME_ROUTE, () => errorEnvelope(500, 'Boom.')))

    const probe = await renderProbe()

    await waitFor(() => {
      expect(probe.dataset.status).toBe('failed')
    })
    expect(probe.dataset.themeKey).toBe('null')
    expect(probe.dataset.cardBg).toBe(DEFAULT_THEME_PALETTE.cardBg.join(','))
  })

  /**
   * A component rendered outside the tree gets the palette every reader has before they
   * choose, rather than a crash. It stays in `loading` so nothing can mistake an
   * un-fetched Default for a confirmed one, and the mutators are no-ops.
   */
  it('serves Default with no-op mutators when there is no provider', async () => {
    await render(<ThemeProbe />)
    const probe = screen.getByTestId('probe')

    expect(probe.dataset.status).toBe('loading')
    expect(probe.dataset.cardBg).toBe(DEFAULT_THEME_PALETTE.cardBg.join(','))
    expect(probe.dataset.entitled).toBe('false')
  })

  it('CC-7.9 D5: serves Default in its dark variant with no provider when the OS is dark', async () => {
    scheme.current = 'dark'
    await render(<ThemeProbe />)
    const probe = screen.getByTestId('probe')

    expect(probe.dataset.status).toBe('loading')
    expect(probe.dataset.cardBg).toBe(premiumPalettes.default.dark.cardBg.join(','))
  })

  it('exposes no-op mutators and a resolving refresh outside a provider', async () => {
    function MutatorProbe() {
      const { refresh, applyResolvedTheme, applyFailure } = useAppTheme()
      return (
        <div
          data-testid="mutators"
          data-reason={applyFailure(new Error('anything'))}
          data-applied={String(
            applyResolvedTheme({ theme: null, isEntitled: true, themesEnabled: true }) ===
              undefined
          )}
          data-refresh={String(refresh() instanceof Promise)}
        />
      )
    }

    await render(<MutatorProbe />)
    const probe = screen.getByTestId('mutators')

    expect(probe.dataset.reason).toBe('unknown')
    expect(probe.dataset.applied).toBe('true')
    expect(probe.dataset.refresh).toBe('true')
  })
})

// Learning path Step 108, see
// _bmad-output/project-knowledge/learning-path-step-by-step.md#step-108-premium-state-resilience
describe('AppThemeProvider on premium:update (CC-8.5 AC4)', () => {
  let restoreAccessTokenResolver: (() => void) | undefined

  beforeAll(() => {
    process.env.EXPO_PUBLIC_API_BASE_URL =
      typeof window !== 'undefined' ? window.location.origin : 'https://mock-api.test'
  })

  beforeEach(() => {
    restoreAccessTokenResolver = setMobileAccessTokenResolver(() => 'session-token')
  })

  afterEach(async () => {
    // Unmount first: a provider still mounted when the member resets reads again, and that stray
    // read would take the next test's first scripted answer.
    await cleanup()
    restoreAccessTokenResolver?.()
    restoreAccessTokenResolver = undefined
    setMobileApplicationUserId(null)
  })

  function serveThemes(...bodies: Record<string, unknown>[]) {
    const calls = { count: 0 }
    server.use(
      http.get(THEME_ROUTE, () => {
        const body = bodies[Math.min(calls.count, bodies.length - 1)]!
        calls.count += 1
        return HttpResponse.json({ data: body })
      })
    )
    return calls
  }

  it('8.5-MOB-BELL-THEME-01 a bell re-reads entitlement and palette: a lapsed member returns to Default', async () => {
    setMobileApplicationUserId('member-a')
    const calls = serveThemes(
      { theme: 'winter_metallic', isEntitled: true, themesEnabled: true },
      { theme: null, isEntitled: false, themesEnabled: true }
    )
    const probe = await renderProbe()
    await waitFor(() => expect(probe.dataset.themeKey).toBe('winter_metallic'))
    await waitFor(() => expect(premiumBell.listeners.size).toBe(1))
    // Counted from the bell: a provider left over from an earlier test can read once at setup.
    const before = calls.count

    act(() => premiumBell.ring())

    await waitFor(() => expect(probe.dataset.themeKey).toBe('null'))
    expect(probe.dataset.entitled).toBe('false')
    expect(probe.dataset.cardBg).toBe(DEFAULT_THEME_PALETTE.cardBg.join(','))
    expect(calls.count).toBe(before + 1)
  })

  it('8.5-MOB-BELL-THEME-02 a bell after a purchase applies the palette the member had stored', async () => {
    setMobileApplicationUserId('member-a')
    serveThemes(
      { theme: null, isEntitled: false, themesEnabled: true },
      { theme: 'jewel_radiance', isEntitled: true, themesEnabled: true }
    )
    const probe = await renderProbe()
    await waitFor(() => expect(probe.dataset.status).toBe('ready'))
    await waitFor(() => expect(premiumBell.listeners.size).toBe(1))

    act(() => premiumBell.ring())

    await waitFor(() => expect(probe.dataset.themeKey).toBe('jewel_radiance'))
    expect(probe.dataset.entitled).toBe('true')
  })

  it('8.5-MOB-BELL-THEME-03 no member, no listener; signing in starts listening', async () => {
    serveThemes({ theme: null, isEntitled: false, themesEnabled: true })
    const probe = await renderProbe()
    await waitFor(() => expect(probe.dataset.status).not.toBe('loading'))
    expect(premiumBell.listeners.size).toBe(0)

    act(() => setMobileApplicationUserId('member-a'))
    await waitFor(() => expect(premiumBell.listeners.size).toBe(1))
  })

  function held() {
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    return { gate, release }
  }

  /** Lets a released response reach the provider, with every chained update flushed. */
  async function settle() {
    await act(async () => {
      for (let hop = 0; hop < 3; hop += 1) await drainMacrotask()
    })
  }

  /**
   * The probe plus every `themeKey` the provider rendered, in order, each with the member signed
   * in during that same render, so the first render after a switch is part of the record.
   */
  async function renderRecordedProbe() {
    const seen: {
      member: string | null
      themeKey: string
      status: string
      entitled: boolean
    }[] = []
    function Recorder() {
      const member = useSyncExternalStore(
        subscribeMobileApplicationUser,
        mobileApplicationUserId,
        mobileApplicationUserId
      )
      const theme = useAppTheme()
      seen.push({
        member,
        themeKey: theme.themeKey ?? 'null',
        status: theme.status,
        entitled: theme.isEntitled,
      })
      return null
    }
    await render(
      <AppThemeProvider>
        <Recorder />
        <ThemeProbe />
      </AppThemeProvider>
    )
    return { probe: screen.getByTestId('probe'), seen }
  }

  // Review F5: the provider outlives sign-in and sign-out, so a read still out for the previous
  // member must never paint that member's palette for whoever is signed in now.
  it("8.5-MOB-F5-01 an account switch drops the previous member's palette at once and ignores their late read", async () => {
    setMobileApplicationUserId('member-a')
    const memberARead = held()
    const memberBRead = held()
    // The phase names whose read the server is answering; a stray read from an earlier test's
    // provider can only ever land in the first one.
    const reads = {
      phase: 'member-a' as 'member-a' | 'member-a-bell' | 'member-b',
      a: 0,
      b: 0,
    }
    server.use(
      http.get(THEME_ROUTE, async () => {
        if (reads.phase === 'member-a')
          return HttpResponse.json({
            data: { theme: 'winter_metallic', isEntitled: true, themesEnabled: true },
          })
        if (reads.phase === 'member-a-bell') {
          // Member A's bell read: their purchase of another palette, answered late.
          reads.a += 1
          await memberARead.gate
          return HttpResponse.json({
            data: { theme: 'jewel_radiance', isEntitled: true, themesEnabled: true },
          })
        }
        reads.b += 1
        await memberBRead.gate
        return HttpResponse.json({
          data: { theme: 'autumn_umber', isEntitled: true, themesEnabled: true },
        })
      })
    )
    const { probe, seen } = await renderRecordedProbe()
    await waitFor(() => expect(probe.dataset.themeKey).toBe('winter_metallic'))
    await waitFor(() => expect(premiumBell.listeners.size).toBe(1))
    reads.phase = 'member-a-bell'
    act(() => premiumBell.ring())
    await waitFor(() => expect(reads.a).toBe(1))

    reads.phase = 'member-b'
    act(() => setMobileApplicationUserId('member-b'))
    // Member A's palette and entitlement are gone before any read for member B answers.
    expect(probe.dataset.themeKey).toBe('null')
    expect(probe.dataset.entitled).toBe('false')
    expect(probe.dataset.cardBg).toBe(DEFAULT_THEME_PALETTE.cardBg.join(','))
    await waitFor(() => expect(reads.b).toBe(1))

    memberARead.release()
    await settle()
    expect(probe.dataset.themeKey).toBe('null')

    memberBRead.release()
    await waitFor(() => expect(probe.dataset.themeKey).toBe('autumn_umber'))
    await settle()
    expect(probe.dataset.themeKey).toBe('autumn_umber')
    expect(probe.dataset.cardBg).toBe(
      PREMIUM_THEME_PALETTES.autumn_umber.cardBg.join(',')
    )
    // Every render with member B signed in, the very first included, shows Default, unentitled
    // and loading until their own read answers (an open theme section must not read member A's
    // answer as B's), and never member A's palettes.
    const shownToMemberB = seen.filter((entry) => entry.member === 'member-b')
    const beforeOwnRead = shownToMemberB.slice(
      0,
      shownToMemberB.findIndex((entry) => entry.themeKey === 'autumn_umber')
    )
    expect(beforeOwnRead.length).toBeGreaterThan(0)
    expect(beforeOwnRead).toEqual(
      beforeOwnRead.map(() => ({
        member: 'member-b',
        themeKey: 'null',
        status: 'loading',
        entitled: false,
      }))
    )
    const keysShownToMemberB = shownToMemberB.map((entry) => entry.themeKey)
    expect(keysShownToMemberB).not.toContain('winter_metallic')
    expect(keysShownToMemberB).not.toContain('jewel_radiance')
    expect(reads).toMatchObject({ a: 1, b: 1 })
  })

  it("8.5-MOB-F5-02 signing out returns to Default at once, and the departed member's late read never lands", async () => {
    setMobileApplicationUserId('member-a')
    const memberARead = held()
    const signedOutRead = held()
    const reads = {
      phase: 'member-a' as 'member-a' | 'member-a-bell' | 'signed-out',
      a: 0,
    }
    server.use(
      http.get(THEME_ROUTE, async () => {
        if (reads.phase === 'member-a')
          return HttpResponse.json({
            data: { theme: 'winter_metallic', isEntitled: true, themesEnabled: true },
          })
        if (reads.phase === 'member-a-bell') {
          reads.a += 1
          await memberARead.gate
          return HttpResponse.json({
            data: { theme: 'jewel_radiance', isEntitled: true, themesEnabled: true },
          })
        }
        await signedOutRead.gate
        return errorEnvelope(401, 'Unauthorized')
      })
    )
    const { probe, seen } = await renderRecordedProbe()
    await waitFor(() => expect(probe.dataset.themeKey).toBe('winter_metallic'))
    await waitFor(() => expect(premiumBell.listeners.size).toBe(1))
    reads.phase = 'member-a-bell'
    act(() => premiumBell.ring())
    await waitFor(() => expect(reads.a).toBe(1))

    reads.phase = 'signed-out'
    act(() => setMobileApplicationUserId(null))
    expect(probe.dataset.themeKey).toBe('null')
    expect(probe.dataset.entitled).toBe('false')
    expect(probe.dataset.themesEnabled).toBe('false')
    expect(probe.dataset.cardBg).toBe(DEFAULT_THEME_PALETTE.cardBg.join(','))
    // No member, no bell.
    expect(premiumBell.listeners.size).toBe(0)

    memberARead.release()
    await settle()
    expect(probe.dataset.themeKey).toBe('null')
    expect(probe.dataset.cardBg).toBe(DEFAULT_THEME_PALETTE.cardBg.join(','))

    signedOutRead.release()
    await waitFor(() => expect(probe.dataset.status).toBe('signed-out'))
    expect(probe.dataset.themeKey).toBe('null')
    // Every render signed out, the very first included, shows Default and unentitled, and none
    // reads as a settled answer before the signed-out read lands.
    const shownSignedOut = seen.filter((entry) => entry.member === null)
    expect(shownSignedOut.length).toBeGreaterThan(0)
    expect(
      shownSignedOut.every((entry) => entry.themeKey === 'null' && !entry.entitled)
    ).toBe(true)
    expect(shownSignedOut.map((entry) => entry.status)).not.toContain('ready')
  })
})
