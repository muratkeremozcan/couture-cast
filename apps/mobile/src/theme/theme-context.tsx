// Story 5.3 Task 6 owner: the app-wide premium palette, and the single place that knows
// which one is applied.
//
// Follows `AccessibilityAnnouncerProvider`'s shape exactly (Decision 12): a Context, a
// Provider holding `useState`, and a consumer hook with a safe no-provider fallback. It
// is named `AppThemeProvider` rather than `ThemeProvider` on purpose —
// `app/_layout.tsx` already imports `ThemeProvider` from `expo-router/react-navigation`,
// and a same-named export would shadow or collide on import at the one file that has to
// mount both.
//
// Three things are load-bearing:
//
// - **This provider owns the fetch, and it is the only one.** It reads
//   `GET /api/v1/commerce/premium/theme` once on mount, which is what makes the applied
//   palette an app-wide fact rather than something that exists only while the settings
//   screen is open. The settings section consumes this state instead of issuing its own
//   read, so entering settings does not cost a second identical round trip, and there is
//   never a moment where the section and the rest of the app disagree about which
//   palette is applied.
// - **Nothing here blocks or throws.** A signed-out reader, a failed read, a timeout, or
//   a build with no API base URL all resolve to Default with a status the settings
//   section renders deliberately (AC 6). The palette is decoration on a settings screen;
//   it must never be able to stop the app from starting.
// - **This is a different axis from `constants/colors.ts`.** That is the OS light/dark
//   scheme, which the React Navigation `ThemeProvider` mounted below this one consumes.
//   A premium palette is the reader's own paid choice and rides on top of whichever OS
//   scheme is active.
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type PropsWithChildren,
} from 'react'
import { coalescePremiumReads } from '@couture/api-client'
import type { PremiumTheme, PremiumThemeKey } from '@couture/api-client/contracts/http'
import {
  getThemeFromMobile,
  premiumThemeFailureReason,
  type PremiumThemeFailureReason,
} from '@/src/lib/premium-theme'
import { useAppColorScheme } from '@/src/lib/display-preferences'
import {
  mobileApplicationUserId,
  mobileIdentityEpoch,
  subscribeMobileApplicationUser,
} from '@/src/lib/mobile-auth'
import { usePremiumUpdates } from '@/src/lib/premium-realtime'
import {
  DEFAULT_THEME_PALETTE,
  resolveThemePalette,
  type ThemePalette,
} from './theme-palettes'

/**
 * What the last read of the preference concluded.
 *
 * `signed-out` is split from `failed` because they are different facts with different
 * copy: a reader with no session is shown the locked panel's sign-in wording, while a
 * reader whose read genuinely failed is shown an error and Default. Collapsing them
 * would tell a signed-in subscriber their session had ended whenever the network
 * hiccupped.
 */
export type AppThemeStatus = 'loading' | 'ready' | 'signed-out' | 'failed'

export interface AppThemeValue {
  /** The palette the server last confirmed. `null` is the Default palette. */
  themeKey: PremiumThemeKey | null
  /** The five colors for {@link AppThemeValue.themeKey}, resolved. */
  palette: ThemePalette
  /** Server-resolved entitlement, from the same response as the palette. */
  isEntitled: boolean
  /** The `premium_themes_enabled` kill switch, as the server evaluated it. */
  themesEnabled: boolean
  status: AppThemeStatus
  /**
   * Story CC-7.7: a read is in flight. `status` keeps the previous read's answer meanwhile, so
   * a screen gate waiting for the current reader's palette waits on this too.
   */
  reading: boolean
  /** Re-reads the preference. Never rejects; failures land in `status`. */
  refresh: () => Promise<void>
  /**
   * Adopts a freshly resolved server response — the instant-apply seam (AC 4).
   *
   * Applied on success only, never optimistically: re-coloring before the server agrees
   * would leave a rejected write (403, or 503 while the kill switch is off) showing a
   * palette that is not stored anywhere, which is a worse lie than a moment of latency
   * on a settings screen.
   */
  applyResolvedTheme: (theme: PremiumTheme) => void
  /**
   * Folds a rejected write back into this state so the surface re-resolves.
   *
   * Entitlement can lapse and the kill switch can flip while the app is open. Handling
   * those as error text alone leaves `isEntitled`/`themesEnabled` stale at `true`, so
   * the gallery stays fully enabled and every further press fails the same way — the
   * locked panel and the kill-switch note become unreachable, which is exactly the clean
   * fallback AC 6 requires. Returns the classified reason so the caller can decide
   * whether it also has a message to print.
   */
  applyFailure: (error: unknown) => PremiumThemeFailureReason
}

/**
 * The no-provider fallback: Default colors and a status that renders nothing.
 *
 * A consumer that only wants colors gets the palette every reader has before they
 * choose, which is the graceful answer for a component rendered outside the tree. It
 * stays in `loading` rather than `ready` so no caller can read a Default palette that
 * was never fetched as a confirmed "this reader has Default", and both mutators are
 * no-ops rather than throwing.
 */
const FALLBACK_VALUE: AppThemeValue = Object.freeze({
  themeKey: null,
  palette: DEFAULT_THEME_PALETTE,
  isEntitled: false,
  themesEnabled: false,
  status: 'loading' as const,
  reading: false,
  refresh: () => Promise.resolve(),
  applyResolvedTheme: () => undefined,
  applyFailure: () => 'unknown' as const,
})

/** The same fallback in the dark scheme, with Default's dark variant (Story CC-7.9 D5). */
const FALLBACK_DARK_VALUE: AppThemeValue = Object.freeze({
  ...FALLBACK_VALUE,
  palette: resolveThemePalette(null, 'dark'),
})

const AppThemeContext = createContext<AppThemeValue | null>(null)

export function AppThemeProvider({ children }: PropsWithChildren) {
  const [themeKey, setThemeKey] = useState<PremiumThemeKey | null>(null)
  const [isEntitled, setIsEntitled] = useState(false)
  const [themesEnabled, setThemesEnabled] = useState(false)
  const [status, setStatus] = useState<AppThemeStatus>('loading')
  const [reading, setReading] = useState(false)

  /**
   * Aborts the in-flight read on unmount, and lets a second `refresh` supersede a first.
   * Without this, a read started at launch could still land after the reader signed out
   * and write a palette back over the Default the sign-out applied.
   */
  const controllerRef = useRef<AbortController | null>(null)
  /**
   * Review F7: advances whenever a caller adopts a save's answer (`applyResolvedTheme`,
   * `applyFailure`). A read sent before that cannot speak for the saved palette, so its answer
   * is dropped and the provider reads once more.
   */
  const adoptedGenerationRef = useRef(0)

  const adoptTheme = useCallback((theme: PremiumTheme) => {
    setThemeKey(theme.theme)
    setIsEntitled(theme.isEntitled)
    setThemesEnabled(theme.themesEnabled)
    setStatus('ready')
  }, [])

  const classifyFailure = useCallback((error: unknown): PremiumThemeFailureReason => {
    const reason = premiumThemeFailureReason(error)
    switch (reason) {
      case 'signed_out':
        // Not a broken read. Whatever a previous session left applied goes back to
        // Default, and the section renders the sign-in wording rather than an error the
        // reader cannot act on.
        setThemeKey(null)
        setIsEntitled(false)
        setThemesEnabled(false)
        setStatus('signed-out')
        break
      case 'not_entitled':
        setThemeKey(null)
        setIsEntitled(false)
        setStatus('ready')
        break
      case 'themes_disabled':
        // The stored choice survives a kill switch; only the ability to change it stops.
        setThemesEnabled(false)
        setStatus('ready')
        break
      default:
        // A read that failed tells us nothing about entitlement, so the surface falls
        // back to Default and the section shows its error instead of an upsell a paying
        // subscriber would find insulting (AC 6).
        setThemeKey(null)
        setStatus('failed')
    }
    return reason
  }, [])

  const applyResolvedTheme = useCallback(
    (theme: PremiumTheme) => {
      adoptedGenerationRef.current += 1
      adoptTheme(theme)
    },
    [adoptTheme]
  )

  const applyFailure = useCallback(
    (error: unknown): PremiumThemeFailureReason => {
      adoptedGenerationRef.current += 1
      return classifyFailure(error)
    },
    [classifyFailure]
  )

  const refresh = useCallback(async (): Promise<void> => {
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setReading(true)
    // Review F5: an answer applies only to the member it was asked for.
    const identity = mobileIdentityEpoch()
    const generation = adoptedGenerationRef.current
    const current = () => !controller.signal.aborted && identity === mobileIdentityEpoch()
    let readAgain = false

    try {
      const next = await getThemeFromMobile(controller.signal)
      if (current()) {
        if (generation === adoptedGenerationRef.current) adoptTheme(next)
        else readAgain = true
      }
    } catch (error: unknown) {
      if (current()) {
        if (generation === adoptedGenerationRef.current) classifyFailure(error)
        else readAgain = true
      }
    } finally {
      if (controllerRef.current === controller) {
        controllerRef.current = null
        setReading(false)
      }
    }
    // A save landed while this read was out; read once more so a later change still arrives.
    if (readAgain) await refresh()
  }, [adoptTheme, classifyFailure])

  useEffect(() => {
    void refresh()
    return () => controllerRef.current?.abort()
  }, [refresh])

  // Story CC-8.5 AC4: the member's recorded premium state changed (a purchase, a lapse, a
  // complimentary grant), so entitlement and palette are read again. A burst of bells costs at
  // most one extra read.
  const member = useSyncExternalStore(
    subscribeMobileApplicationUser,
    mobileApplicationUserId,
    mobileApplicationUserId
  )
  // Review F5: a change of member drops the previous member's palette and entitlement at once
  // (and any read still out for them), then reads for whoever is signed in now. The theme state
  // records the member it belongs to: the render that first sees a new member (before the reset
  // effect runs) already publishes Default and `loading`, so an open section never shows the
  // previous member's palette or a locked upsell to an entitled member while the read is out.
  const [stateMember, setStateMember] = useState(member)
  const switching = stateMember !== member
  useEffect(() => {
    if (stateMember === member) return
    setStateMember(member)
    controllerRef.current?.abort()
    setThemeKey(null)
    setIsEntitled(false)
    setThemesEnabled(false)
    setStatus('loading')
    void refresh()
  }, [member, stateMember, refresh])
  const refreshOnUpdate = useMemo(() => coalescePremiumReads(refresh), [refresh])
  usePremiumUpdates(refreshOnUpdate, member !== null)

  const scheme = useAppColorScheme()

  const value = useMemo<AppThemeValue>(
    () => ({
      themeKey: switching ? null : themeKey,
      // Story CC-7.9 D5: the palette follows the system setting through its dark variant.
      palette: resolveThemePalette(switching ? null : themeKey, scheme),
      isEntitled: switching ? false : isEntitled,
      themesEnabled: switching ? false : themesEnabled,
      status: switching ? 'loading' : status,
      reading,
      refresh,
      applyResolvedTheme,
      applyFailure,
    }),
    [
      switching,
      themeKey,
      scheme,
      isEntitled,
      themesEnabled,
      status,
      reading,
      refresh,
      applyResolvedTheme,
      applyFailure,
    ]
  )

  return <AppThemeContext.Provider value={value}>{children}</AppThemeContext.Provider>
}

/**
 * The applied palette and the state behind it.
 *
 * Named `useAppTheme` to match `AppThemeProvider`, and to stay clear of React
 * Navigation's own `useTheme`, which answers the OS light/dark question instead.
 */
export function useAppTheme(): AppThemeValue {
  const value = useContext(AppThemeContext)
  const scheme = useAppColorScheme()
  return value ?? (scheme === 'dark' ? FALLBACK_DARK_VALUE : FALLBACK_VALUE)
}

/**
 * Story CC-7.7: whether the reader's palette has an answer to wait for. Without a provider the
 * fallback stays `loading` for good, so a screen gate must not wait on it. A read in flight is
 * not settled: until it lands, `status` is the answer of an earlier read, perhaps for another
 * member.
 */
export function useAppThemeSettled(): boolean {
  const context = useContext(AppThemeContext)
  return context === null || (context.status !== 'loading' && !context.reading)
}
