// Story 5.3 Task 5 owner: the "Interface palettes" section of Web settings.
// Story 5.3 Task 5 step 3 owner: own the gallery, locked, loading, unavailable, and error states in `apps/web/src/app/components/premium-theme-section.tsx`, mounted from `apps/web/src/app/settings/page.tsx`
//
// The third child section on `/settings`, after `SubscriptionSection`, following its
// `SectionState`/`resolveSectionView` shape deliberately. Three things about this
// section are load-bearing rather than stylistic:
//
// - The gallery is the story's one demonstration surface (Decision 4). Each card
//   carries its own `data-theme`, so the `--cc-theme-*` variables the Tailwind token plugin
//   emits for that palette (Story CC-7.9 D5, from `@couture/utils` `premiumPalettes`, light
//   and dark) re-color that card while a different palette may be active on `<html>`. No hex
//   value appears in this file; the token module is the single copy.
// - `LivePreview` is the counterpart to that, and it is why the `data-theme` written to
//   `<html>` is a visible change rather than a DOM attribute nothing reads. It is the
//   one element here that pins no palette of its own, so it inherits whatever is active
//   on the document and re-colors on save. Every self-pinned card would keep looking
//   identical if the attribute never landed; the preview would not.
// - Contrast is the reason the cards look the way they do. Two of the three `primary`
//   fills miss the 4.5:1 small-text floor with white text (Decision 2), so `primary`
//   never carries text here: it is a swatch dot ringed in the card's own text color,
//   and every string in a card renders in `theme-card-text` on `theme-card-bg`,
//   the pairing that measures 8.01-11.58:1 across all three palettes.
// - Selection is never signalled by color alone. The active card states "Selected" in
//   text and carries `aria-pressed`, so the palette is decoration on top of a state
//   that is already readable and announced.
//
// The section follows the session (`MemberScope`): while a stored session is still being
// verified it stays `checking`, and it reads once per member. A one-shot check on mount once
// showed a signed-in member the signed-out "Sign in and subscribe" panel on every direct load of
// /settings (owner, 2026-11-19). The palette on `<html>` follows the member too: cleared when the
// member changes or signs out, applied once the verified member's read lands.
'use client'

import { SettingsHelp } from './settings-help'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { PremiumTheme, PremiumThemeKey } from '@couture/api-client/contracts/http'
import { formatLocalizedList } from '@couture/utils'
import {
  applyMemberTheme,
  DEFAULT_THEME_ATTRIBUTE,
  getThemeFromWeb,
  releaseThemeOfDepartedOwner,
  premiumThemeFailureReason,
  PREMIUM_THEME_KEYS,
  setThemeFromWeb,
} from '../../lib/premium-theme'
import {
  isLiveOwner,
  readAsMember,
  MemberScope,
  useWebSessionOwner,
  type MemberSession,
} from '../../lib/use-web-session'
import { SessionRetryButton } from './session-retry-button'
import { usePremiumRereads, usePremiumUpdates } from '../../lib/premium-realtime'
import {
  GuestText,
  useGuestFirstPaint,
  useScreenGateRead,
  useSectionSnapshot,
} from './screen-gate'

const UNAVAILABLE_HINT_ID = 'premium-theme-unavailable-hint'

/**
 * `checking` is the server render, the first client tick, and every moment a stored
 * session is still being verified, so hydration never reconciles two trees. It renders the heading and the
 * disclosure and nothing else, which is also what `loading` renders — the section
 * announces itself busy rather than showing a placeholder that would flash into either
 * the gallery or the locked panel a moment later.
 */
type SectionState = 'checking' | 'signed_out' | 'loading' | 'ready' | 'load_failed'

/**
 * Exhaustive over the contract enum on purpose: a palette added to
 * `premiumThemeKeySchema` fails to typecheck here until it has a name to render, so
 * the gallery cannot silently fall behind the contract.
 */
const PALETTE_LABEL_KEYS: Record<PremiumThemeKey, string> = {
  jewel_radiance: 'commerce.premium.theme.names.jewelRadiance',
  autumn_umber: 'commerce.premium.theme.names.autumnUmber',
  winter_metallic: 'commerce.premium.theme.names.winterMetallic',
}

interface ThemeOption {
  /** `null` is the implicit Default palette, which is also the reset control. */
  key: PremiumThemeKey | null
  /** The `data-theme` palette this card renders itself with. */
  dataTheme: string
  labelKey: string
}

/**
 * The gallery, in render order: the three named palettes then Default.
 *
 * Default is a real fourth card rather than a separate "reset" button, so a subscriber
 * who likes none of the three is not stuck with the last one they tried. It is never
 * gated — it is the state a non-entitled user already has.
 */
const THEME_OPTIONS: readonly ThemeOption[] = [
  ...PREMIUM_THEME_KEYS.map((key) => ({
    key,
    dataTheme: key,
    labelKey: PALETTE_LABEL_KEYS[key],
  })),
  {
    key: null,
    dataTheme: DEFAULT_THEME_ATTRIBUTE,
    labelKey: 'commerce.premium.theme.reset',
  },
]

interface SectionView {
  showGallery: boolean
  showLocked: boolean
  /** Cards are pressable only while the server-evaluated kill switch is on. */
  isSelectable: boolean
  showUnavailableNote: boolean
}

/**
 * What the body renders, in one place.
 *
 * Entitlement reaches this section only as the server-resolved `isEntitled` on the
 * theme response (Decision 7), so the client never combines two endpoints and never has
 * two moments in time to disagree about. Three states deliberately render no gallery
 * and no locked panel: `checking`, `loading`, and `load_failed`. The first two are
 * transient; the third is the honest one — a read that failed tells us nothing about
 * entitlement, and showing a subscriber an upsell for something they already pay for
 * would be worse than showing the error alone (AC 6).
 */
function resolveSectionView(
  sectionState: SectionState,
  theme: PremiumTheme | null
): SectionView {
  const resolved = sectionState === 'ready' ? theme : null
  const entitled = resolved?.isEntitled === true
  const selectable = entitled && resolved?.themesEnabled === true

  return {
    showGallery: entitled,
    showLocked: sectionState === 'signed_out' || (resolved !== null && !entitled),
    isSelectable: selectable,
    showUnavailableNote: entitled && !selectable,
  }
}

function PaletteCard({
  option,
  isSelected,
  isSaving,
  isSelectable,
  onSelect,
}: {
  option: ThemeOption
  isSelected: boolean
  isSaving: boolean
  isSelectable: boolean
  onSelect: () => void
}) {
  const { t } = useTranslation()

  return (
    <li>
      <button
        type="button"
        data-theme={option.dataTheme}
        data-testid={`premium-theme-option-${option.dataTheme}`}
        aria-pressed={isSelected}
        aria-busy={isSaving}
        aria-describedby={isSelectable ? undefined : UNAVAILABLE_HINT_ID}
        disabled={!isSelectable}
        onClick={onSelect}
        data-surface="card"
        className="flex w-full flex-col items-start gap-3 rounded-lg border border-theme-card-border bg-theme-card-bg p-4 text-left text-theme-card-text disabled:opacity-80"
      >
        <span className="flex items-center gap-2">
          {/*
            The two swatches are the only place `primary` and `secondary` appear. Both
            are ringed in `theme-card-text` because Autumn Umber's Wheat and Winter
            Metallic's Platinum measure 1.68:1 and 1.36:1 against their own card
            backgrounds: the fill alone would leave no discernible boundary. The ring
            sits at the same 8.01-11.58:1 as the card's text, which clears SC 1.4.11's
            3:1 non-text floor with room to spare.
          */}
          <span
            aria-hidden="true"
            className="h-4 w-4 rounded-full border border-theme-card-text bg-theme-primary"
            data-testid={`premium-theme-swatch-primary-${option.dataTheme}`}
          />
          <span
            aria-hidden="true"
            className="h-4 w-4 rounded-full border border-theme-card-text bg-theme-secondary"
            // The Default palette's secondary is the premium gold: a palette mark (D3).
            data-gold="premium"
            data-testid={`premium-theme-swatch-secondary-${option.dataTheme}`}
          />
          <span className="text-base font-semibold">{t(option.labelKey)}</span>
        </span>
        <span
          className="text-sm font-medium"
          data-testid={`premium-theme-state-${option.dataTheme}`}
        >
          {isSelected
            ? t('commerce.premium.theme.selected')
            : t('commerce.premium.theme.select')}
        </span>
      </button>
    </li>
  )
}

/**
 * The surface the applied palette actually re-colors (AC 4, Decision 4).
 *
 * Deliberately the one element in this section that sets no `data-theme` of its own: it
 * inherits the attribute `applyWebThemeAttribute` writes to `<html>`, which is what
 * makes "the choice re-colors the surface immediately" something a reader can see. Every
 * `PaletteCard` pins its own palette so it can advertise that palette, and a card's
 * pinned value beats anything inherited — so without this element the attribute would
 * change nothing on screen and the plumbing would be proven only in a DOM inspector.
 * If a palette is ever added here, do not give it a `data-theme`.
 *
 * The rest of the section stays on the page roles. The palette tokens are a card system
 * (`theme-card-text` pairs with `theme-card-bg`, in each scheme), so the preview carries its
 * own background and re-colors without ever leaving the pairing that was measured.
 *
 * Both pairings it renders are ones the gallery already proves: text is
 * `theme-card-text` on `theme-card-bg` (8.01-17.34:1, `5.3-WEB-122`), and the
 * `theme-primary` accent is non-text UI carrying no copy (3.05:1 and up,
 * `5.3-WEB-123`).
 */
function LivePreview() {
  const { t } = useTranslation()

  return (
    <div
      data-surface="card"
      className="mt-6 rounded-lg border border-theme-card-border bg-theme-card-bg p-4 text-theme-card-text"
      data-testid="premium-theme-preview"
    >
      <span
        aria-hidden="true"
        className="block h-1.5 w-16 rounded-full bg-theme-primary"
        data-testid="premium-theme-preview-accent"
      />
      <p className="mt-3 text-base font-semibold">
        {t('commerce.premium.theme.preview.title')}
      </p>
      <p className="mt-1 text-sm leading-relaxed">
        {t('commerce.premium.theme.preview.body')}
      </p>
    </div>
  )
}

/**
 * The locked upsell for a signed-out or non-entitled reader.
 *
 * Same panel shape and `data-testid` convention as `planner-rail.tsx`'s locked branch,
 * with one deliberate divergence (Decision 11): the rail's gold CTA links to
 * `/settings`, and this section already sits on `/settings` two siblings below the
 * subscribe controls. A link back to the page it is already on would be a dead control,
 * so the copy points at those controls instead. No modal, no countdown, no urgency.
 *
 * The body splits by audience because Decision 11's justification only holds for one of
 * them. "Subscribe with the controls above" is true for a signed-in reader, who really
 * does have `SubscriptionSection`'s subscribe controls two siblings up. A signed-out
 * reader does not: that section renders `commerce.premium.signedOutHint` and nothing
 * else, so the same sentence pointed at a control that is not on the page. The
 * signed-out copy names the sign-in step first instead.
 */
/**
 * The palette names, joined the way the reader's language joins a list.
 *
 * The locked copy used to spell all three names out inside every translated
 * sentence, so adding or retiring a palette meant hand-editing twenty localized
 * strings and hoping none was missed. The names now arrive as one
 * `{{palettes}}` interpolation built from `PREMIUM_THEME_KEYS`, which makes the
 * gallery and the upsell copy the same source of truth.
 *
 * A list formatter rather than `join(', ')` because the join is not the same in
 * every language this ships in: German wants "und", French "et", Turkish "ve",
 * Spanish "y", and English and Canadian English disagree about the serial comma
 * — CLDR gives en-US "A, B, and C" and en-CA "A, B and C". Hand-joining would
 * have to encode all of that, wrongly, in ten places.
 *
 * Turkish attaches its case suffix to the end of the list ("{{palettes}}'in"),
 * which works because the formatter puts the final name last in every locale.
 *
 * `formatLocalizedList` rather than `Intl.ListFormat` directly, even though every
 * browser this app supports ships `Intl.ListFormat` and the raw call was not
 * defective here. The mobile section renders the same sentence from the same
 * `{{palettes}}` interpolation, and it cannot use the raw constructor at all:
 * Hermes ships no `Intl.ListFormat`, so calling it threw on device and took the
 * whole settings screen down. Two surfaces joining one list two different ways is
 * exactly the drift this section is written to avoid, and the shared helper is
 * also the only copy of the fallback's conjunction table, so a language added
 * there reaches both surfaces at once.
 */
function usePaletteNameList(): string {
  const { t, i18n } = useTranslation()
  const language = i18n.language

  return useMemo(
    () =>
      formatLocalizedList(
        PREMIUM_THEME_KEYS.map((key) => t(PALETTE_LABEL_KEYS[key])),
        language
      ),
    [t, language]
  )
}

function LockedPanel({
  isSignedOut,
  landing,
}: {
  isSignedOut: boolean
  /** `guest` while a signed-out first paint stands in for the session check (CC-7.7). */
  landing?: 'guest'
}) {
  const { t } = useTranslation()
  const palettes = usePaletteNameList()

  return (
    <div
      data-landing={landing}
      data-surface="card"
      className="mt-6 space-y-3 rounded-lg border border-line bg-card p-4"
      data-testid="premium-theme-locked"
    >
      <p className="text-sm font-medium text-ink">
        {t('commerce.premium.theme.locked.title')}
      </p>
      {landing ? (
        <GuestText
          text={t('commerce.premium.theme.locked.signedOutBody', { palettes })}
          className="text-sm text-ink-soft"
        />
      ) : (
        <p className="text-sm text-ink-soft">
          {t(
            isSignedOut
              ? 'commerce.premium.theme.locked.signedOutBody'
              : 'commerce.premium.theme.locked.body',
            { palettes }
          )}
        </p>
      )}
    </div>
  )
}

/**
 * Everything in the section belongs to the member the session bridge names right now: it is
 * keyed by that owner, so a change of member (or sign-out) discards the last member's palette,
 * save and messages in the same render. The palette that member applied to `<html>` goes with
 * them, before the next member's read can apply theirs.
 */
export function PremiumThemeSection() {
  const liveOwner = useWebSessionOwner()
  // Before the next member's first effect; SessionBridge does the same off Settings.
  useLayoutEffect(() => {
    releaseThemeOfDepartedOwner(liveOwner)
  }, [liveOwner])
  return (
    <MemberScope>{(session) => <MemberThemeSection session={session} />}</MemberScope>
  )
}

function MemberThemeSection({ session }: { session: MemberSession }) {
  const { t } = useTranslation()
  const { status, owner } = session
  // Story CC-7.7 D5 (Codex review P1-2): a return to Profile shows this member's palettes at once
  // and reads them again in place; a failed refresh keeps them.
  const snapshot = useSectionSnapshot<PremiumTheme>('theme', owner)
  const { beginRead, remember, restoredFor } = snapshot
  const [sectionState, setSectionState] = useState<SectionState>(snapshot.startState)
  const sectionStateRef = useRef(sectionState)
  sectionStateRef.current = sectionState
  const [theme, setTheme] = useState<PremiumTheme | null>(() => snapshot.restored ?? null)
  /** The `dataTheme` of the card whose save is in flight, or null when idle. */
  const [savingTheme, setSavingTheme] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  /**
   * The in-flight save, so unmounting cancels it.
   *
   * The read has had this from the start via its own effect controller; the write did
   * not, even though `setThemeFromWeb` already takes a signal. Navigating away mid-save
   * therefore ran the request to completion and then wrote `data-theme` onto the `<html>`
   * of whatever page the reader had moved to, from a component that no longer existed.
   */
  const saveControllerRef = useRef<AbortController | null>(null)
  /**
   * Advances when a save starts and again when it settles, and `savePendingRef` marks the time
   * between. A read that overlaps a save in any way (sent before it, or sent while it was out)
   * may answer for the palette the save replaced, so it never replaces the one the save commits.
   * A read sent after the save settled is current.
   */
  const saveGenerationRef = useRef(0)
  const savePendingRef = useRef(false)
  /** A bell arrived, or a bell's read was dropped, while a save was out (review F7). */
  const rereadAfterSaveRef = useRef(false)

  useEffect(() => () => saveControllerRef.current?.abort(), [])

  // Story CC-8.5: AC1's retry and AC4's bell send the read below again (premium-realtime.ts).
  const { readAttempt, readOnUpdate, startRead, retryWhenFailed } =
    usePremiumRereads(sectionStateRef)

  /*
   * Resolved outside the effect and depended on by value, mirroring
   * `SubscriptionSection`: depending on `t` itself would tie the effect to a function
   * identity and risk a request loop.
   */
  const loadErrorMessage = t('commerce.premium.theme.loadError')

  // One read per member: a session event that names the same member again (a token refresh,
  // the end of a verification already answered) asks nothing.
  useEffect(() => {
    if (status === 'checking') {
      setError(null)
      setSectionState('checking')
      return
    }
    if (status === 'unavailable') {
      // Verification failed: an outage the member can retry, never the signed-out panel.
      setError(loadErrorMessage)
      setSectionState('load_failed')
      return
    }
    if (owner === null) {
      // A signed-out reader gets Default, whatever a previous session left behind.
      applyMemberTheme(null, null)
      setError(null)
      setSectionState('signed_out')
      return
    }
    // The bridge publishes again once it names this member; until then nothing is asked.
    if (!isLiveOwner(owner)) return

    const controller = new AbortController()
    const current = () => !controller.signal.aborted && isLiveOwner(owner)
    const ticket = startRead()
    const inPlace =
      (restoredFor === owner || ticket.quiet) && sectionStateRef.current === 'ready'
    const saveGeneration = saveGenerationRef.current
    const superseded = () =>
      saveGeneration !== saveGenerationRef.current || savePendingRef.current
    /*
     * A bell's read dropped for a save is read again (F7): by the save's own `finally` while the
     * save is out, or, when the save already settled before this answer, as this ticket's
     * follow-up once it settles. The dropped answer itself is never applied.
     */
    const readAgainAfterSave = () => {
      if (!ticket.quiet || !current()) return
      if (savePendingRef.current) rereadAfterSaveRef.current = true
      else readOnUpdate()
    }
    beginRead()
    /** Whether the section shows ready content once this read settles. */
    let readyAfter = inPlace
    setError(null)
    // CodeRabbit r3 on #8: a read sent while a save is out is superseded by that save, so it never
    // takes the section to loading; nothing would bring a ready section back when it is dropped.
    if (!inPlace && !savePendingRef.current) setSectionState('loading')

    void (async () => {
      try {
        // A denial of a token the bridge has since rotated for this member is read again once.
        const next = await readAsMember(
          owner,
          () => getThemeFromWeb(controller.signal),
          (error) => premiumThemeFailureReason(error) === 'signed_out'
        )
        if (!current() || superseded()) {
          readAgainAfterSave()
          return
        }
        setTheme(next)
        applyMemberTheme(next.theme, owner)
        setSectionState('ready')
        readyAfter = true
      } catch (loadError: unknown) {
        if (!current() || superseded()) {
          readAgainAfterSave()
          return
        }
        // A restored palette stays on screen when its refresh fails, unless the member is out.
        if (inPlace && premiumThemeFailureReason(loadError) !== 'signed_out') return
        /*
         * AC 6: a failed read renders Default with a quiet inline error. It must not
         * block the rest of the settings page, and it must not leave the surface
         * showing a palette the server no longer confirms.
         */
        applyMemberTheme(null, null)
        readyAfter = false
        if (premiumThemeFailureReason(loadError) === 'signed_out') {
          // An expired or cleared token is not a broken read. Show the locked panel the
          // signed-out branch already renders instead of an error the reader cannot act
          // on, and never surface the guard's untranslated developer string.
          setSectionState('signed_out')
          return
        }
        readyAfter = false
        setError(loadErrorMessage)
        setSectionState('load_failed')
      } finally {
        if (!controller.signal.aborted) ticket.settle(readyAfter)
      }
    })()

    return () => {
      controller.abort()
      ticket.release()
    }
  }, [
    status,
    owner,
    loadErrorMessage,
    restoredFor,
    beginRead,
    readAttempt,
    startRead,
    readOnUpdate,
  ])

  // AC4: the member's recorded premium state changed; read it again.
  /*
   * Review F7: a bell during a save is queued, never dropped. A read that overlaps a save may
   * answer for the palette the save replaced, so the section reads again once the save settles;
   * an entitlement lost meanwhile still reaches the gallery.
   */
  const onPremiumUpdate = useCallback(() => {
    if (savePendingRef.current) rereadAfterSaveRef.current = true
    else readOnUpdate()
  }, [readOnUpdate])
  usePremiumUpdates(onPremiumUpdate, status === 'signed_in' && isLiveOwner(owner))

  // What a return to Profile shows first: the palettes once read, nothing after a failure.
  useEffect(() => {
    if (sectionState === 'ready' && theme !== null) remember(theme)
    else if (sectionState === 'load_failed' || sectionState === 'signed_out')
      remember(undefined)
  }, [remember, sectionState, theme])

  /**
   * The palette the server last confirmed, which is both what the gallery marks
   * "Selected" and what `handleSelect` compares a press against. Declared here rather
   * than beside `view` below so it reads before its first use.
   */
  const selectedKey = theme?.theme ?? null

  /**
   * Applied on success only, never optimistically.
   *
   * AC 4 is "on successful save, the choice re-colors the surface". Re-coloring the
   * whole page before the server agrees would leave a rejected write (403, or 503 while
   * the kill switch is off) showing a palette that is not stored anywhere, which is a
   * worse lie than a moment of latency on a settings screen.
   */
  async function handleSelect(option: ThemeOption): Promise<void> {
    // Re-pressing the active card would issue a full PUT and emit a second
    // `premium_theme_selected` for one real choice, inflating exactly the adoption count
    // Decision 14 exists to measure, and bumping `updated_at` for a no-op. The server
    // answers 200 for an unchanged value by design, so the client is the only place this
    // can be suppressed.
    if (savingTheme !== null || option.key === selectedKey) {
      return
    }

    // The live owner is re-read here, not trusted from the render. Signing out in another
    // tab leaves this section rendered and interactive, and without this check the write
    // would fail inside the lib and surface PREMIUM_THEME_SIGNED_OUT_MESSAGE — a
    // developer string with no catalog entry, so English in all ten locales.
    if (!isLiveOwner(owner)) {
      applyMemberTheme(null, null)
      setTheme(null)
      setError(null)
      setSectionState('signed_out')
      return
    }

    const controller = new AbortController()
    saveControllerRef.current = controller
    saveGenerationRef.current++
    savePendingRef.current = true
    setSavingTheme(option.dataTheme)
    setError(null)

    try {
      const saved = await setThemeFromWeb(option.key, controller.signal)
      if (controller.signal.aborted || !isLiveOwner(owner)) {
        return
      }
      setTheme(saved)
      applyMemberTheme(saved.theme, owner)
    } catch (saveError: unknown) {
      if (controller.signal.aborted || !isLiveOwner(owner)) {
        return
      }
      applySaveFailure(saveError)
    } finally {
      // Every read sent while this save was out is now older than the palette it settled on.
      savePendingRef.current = false
      saveGenerationRef.current++
      if (saveControllerRef.current === controller) {
        saveControllerRef.current = null
      }
      if (!controller.signal.aborted) {
        setSavingTheme(null)
        if (rereadAfterSaveRef.current) {
          rereadAfterSaveRef.current = false
          readOnUpdate()
        }
      }
    }
  }

  /**
   * A rejected save re-resolves the section, it does not just print a line.
   *
   * Entitlement can lapse and the kill switch can flip while this page is open. Handling
   * those as error text alone left `isEntitled`/`themesEnabled` stale at `true`, so the
   * gallery stayed fully enabled and every further click failed the same way — the
   * locked panel and the kill-switch note were unreachable from that state, which is the
   * clean fallback AC 6 requires. Folding the rejection back into `theme` renders the
   * localized explanation the catalogs already carry, and costs no extra request.
   *
   * Only the `unknown` branch prints anything, and it prints the catalog string rather
   * than the server's message: `PREMIUM_THEMES_DISABLED_MESSAGE` and
   * `PREMIUM_REQUIRED_MESSAGE` are untranslated English (AC 7).
   */
  function applySaveFailure(saveError: unknown): void {
    switch (premiumThemeFailureReason(saveError)) {
      case 'signed_out':
        applyMemberTheme(null, null)
        setTheme(null)
        setSectionState('signed_out')
        return
      case 'not_entitled':
        applyMemberTheme(null, null)
        setTheme((current) =>
          current === null ? null : { ...current, theme: null, isEntitled: false }
        )
        return
      case 'themes_disabled':
        setTheme((current) =>
          current === null ? null : { ...current, themesEnabled: false }
        )
        return
      default:
        setError(t('commerce.premium.theme.saveError'))
    }
  }

  // Story CC-7.7: Profile's screen gate waits for this read. While the session is checked, a
  // signed-out page paints the locked panel it will keep (hidden by globals.css on a page
  // painted for a stored session), so the panel never lands late and pushes the page.
  useScreenGateRead('theme', sectionState !== 'checking' && sectionState !== 'loading')
  const guestFirstPaint = useGuestFirstPaint()
  const guestStandIn = sectionState === 'checking' && guestFirstPaint
  const view = resolveSectionView(guestStandIn ? 'signed_out' : sectionState, theme)

  return (
    <section
      aria-labelledby="premium-theme-title"
      data-testid="premium-theme-section"
      aria-busy={sectionState === 'checking' || sectionState === 'loading'}
      className="mt-10 max-w-2xl border-t border-line pt-8"
    >
      <h2
        id="premium-theme-title"
        className="text-xl font-semibold text-ink"
        data-testid="premium-theme-title"
      >
        {t('commerce.premium.theme.sectionTitle')}
      </h2>

      <SettingsHelp summary={t('settings.profile.themeHelp')}>
        <p data-testid="premium-theme-disclosure">
          {t('commerce.premium.theme.disclosure')}
        </p>
      </SettingsHelp>

      {/*
        The kill-switch note precedes the cards it explains, and is the target of their
        `aria-describedby`, so a disabled card is never disabled without a reason.
      */}
      {view.showUnavailableNote && (
        <p
          id={UNAVAILABLE_HINT_ID}
          className="mt-4 text-sm text-ink-soft"
          data-testid="premium-theme-unavailable"
        >
          {t('commerce.premium.theme.unavailable')}
        </p>
      )}

      {view.showGallery && (
        <>
          <ul
            className="mt-6 grid gap-4 sm:grid-cols-2"
            data-testid="premium-theme-gallery"
          >
            {THEME_OPTIONS.map((option) => (
              <PaletteCard
                key={option.dataTheme}
                option={option}
                isSelected={selectedKey === option.key}
                isSaving={savingTheme === option.dataTheme}
                isSelectable={view.isSelectable}
                onSelect={() => {
                  void handleSelect(option)
                }}
              />
            ))}
          </ul>
          {/*
            After the cards, not before them: the reader picks a palette and then sees
            what it does. It also has to sit outside the `<ul>` — a non-`li` child of a
            list is an axe failure, and inside a card it would inherit that card's
            pinned palette instead of the applied one.
          */}
          <LivePreview />
        </>
      )}

      {view.showLocked && (
        <LockedPanel
          isSignedOut={sectionState === 'signed_out' || guestStandIn}
          landing={guestStandIn ? 'guest' : undefined}
        />
      )}

      {error && (
        <p
          role="alert"
          className="mt-4 text-sm text-danger-ink"
          data-testid="premium-theme-error"
        >
          {error}
        </p>
      )}

      <SessionRetryButton
        session={session}
        testId="premium-theme-session-retry"
        recheck={retryWhenFailed(sectionState)}
      />
    </section>
  )
}
