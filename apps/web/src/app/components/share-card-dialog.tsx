// Story 6.8 Task 4 step 1 owner: preview and download on web in `apps/web/src/app/components/share-card-dialog.tsx`
// Story 6.9 Task 10 step 1 owner: gate and hand off Web Share in `apps/web/src/app/components/share-card-dialog.tsx`
'use client'
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { useTranslation } from 'react-i18next'
import {
  ResponseError,
  withRequestDeadline,
  type PreparedShareCard,
  type ShareCardSource,
} from '@couture/api-client'
import { resolveSupportedLocale } from '@couture/api-client/contracts/http'
import { currentI18n } from '../../i18n'
import type { CoveredShareCard } from '../../lib/share-card-face-privacy'
import {
  authorizeShareCardFile,
  canShareCardFiles,
  captureShareCardShared,
  downloadShareCard,
  handOffShareCardFile,
  prepareShareCardFromWeb,
  shareCardCapabilitiesFromWeb,
  shareCardErrorKey,
  type WebShareResult,
} from '../../lib/share-cards'
import { webSessionIdentity } from '../../lib/web-session'
import { AccessibleModal } from './accessible-modal'
import { ShareCardFacePrivacy } from './share-card-face-privacy'

const subscribeIdentity = (callback: () => void) => {
  window.addEventListener('couture:session', callback)
  return () => window.removeEventListener('couture:session', callback)
}
const saveButtonState = (changed: boolean, busy: boolean, unavailable: boolean) => ({
  disabled: !changed && unavailable,
  'aria-disabled': busy || unavailable || undefined,
})
const recoveryLabel = (changed: boolean) => (changed ? 'refresh' : 'retry')
const recoveryIsVisible = (action: string | null, changed: boolean) =>
  action !== null || changed
const buttonLabel = (busy: boolean) => (busy ? 'saving' : 'download')
/**
 * Story 6.9: a share handoff authorization lasts at most 60 s, and only an expired
 * activation keeps it past its attempt. Within it a tap hands the already reauthorized
 * File to `navigator.share` with no await before it, so the tap's transient activation
 * survives. Accepted revocation window: a member whose share access is revoked on the
 * server can still hand off these same previewed bytes until the authorization
 * expires, at most 60 s after its reauthorization.
 */
export const SHARE_AUTHORIZATION_TTL_MS = 60_000
type ShareAuthorization = {
  member: string | null
  presentation: string
  digest: string
  covered: CoveredShareCard | null
  file: File
  expiresAt: number
  timer: ReturnType<typeof setTimeout>
}
type ShareCardReview = { card: CoveredShareCard; presentation: string }
const reviewedCard = (
  selected: boolean,
  valid: boolean,
  presentation: string,
  review: ShareCardReview | null
) => (selected && valid && review?.presentation === presentation ? review.card : null)

function revokeAuthorization(held: { current: ShareAuthorization | null }) {
  if (held.current) clearTimeout(held.current.timer)
  held.current = null
}
type ShareFeedback = 'sentToApp' | 'shareClosed' | 'shareTapAgain'
type FocusTarget = 'share' | 'download' | 'recovery'
const shareFeedback = (result: WebShareResult): ShareFeedback | null =>
  result.outcome === 'handed_off'
    ? 'sentToApp'
    : result.outcome === 'dismissed'
      ? 'shareClosed'
      : result.code === 'activation_expired'
        ? 'shareTapAgain'
        : null
const busyAttribute = (busy: boolean) => busy || undefined
const sourceNeedsRefresh = (code: string, edited: boolean, shareDisabled = false) =>
  code === 'previewChanged' || (edited && !shareDisabled && code === 'sourceUnavailable')
const SHARE_REFUSAL_DEADLINE_MS = 1_000
const SHARE_REFUSAL_MAX_BYTES = 4_096

/** The share prepare's flag-off refusal: a 403 whose body names `share_disabled`. */
async function shareDisabledRefusal(failure: unknown, signal: AbortSignal) {
  if (!(failure instanceof ResponseError) || failure.response.status !== 403) return false
  const body = failure.response.body
  if (!body || body.locked || signal.aborted) return false
  return withRequestDeadline(SHARE_REFUSAL_DEADLINE_MS, [signal], async (deadline) => {
    const reader = body.getReader()
    const cancel = () => {
      // Cancelling resolves pending reads even if the transport has stopped responding.
      void reader.cancel().catch(() => undefined)
    }
    deadline.addEventListener('abort', cancel, { once: true })
    try {
      const decoder = new TextDecoder()
      let bytes = 0
      let json = ''
      for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
        bytes += chunk.value.byteLength
        if (bytes > SHARE_REFUSAL_MAX_BYTES) return false
        json += decoder.decode(chunk.value, { stream: true })
      }
      if (deadline.aborted) return false
      const parsed: unknown = JSON.parse(json + decoder.decode())
      return (
        typeof parsed === 'object' &&
        parsed !== null &&
        'code' in parsed &&
        parsed.code === 'share_disabled'
      )
    } catch {
      return false
    } finally {
      deadline.removeEventListener('abort', cancel)
      cancel()
      reader.releaseLock()
    }
  })
}
const shareIsVisible = (
  capability: { member: string; on: boolean } | null,
  member: string | null
) => capability !== null && capability.on && capability.member === member
function ShareCardShareButton({
  visible,
  buttonRef,
  state,
  sharing,
  onShare,
}: {
  visible: boolean
  buttonRef: React.RefObject<HTMLButtonElement | null>
  state: ReturnType<typeof saveButtonState>
  sharing: boolean
  onShare: () => void
}) {
  const { t } = useTranslation(undefined, { i18n: currentI18n() })
  if (!visible) return null
  return (
    <button
      ref={buttonRef}
      type="button"
      className="min-h-11 rounded-md border border-theme-card-text px-5 text-theme-card-text disabled:opacity-50 aria-disabled:opacity-50"
      data-testid="share-card-share"
      {...state}
      aria-busy={busyAttribute(sharing)}
      onClick={onShare}
    >
      {t('shareCard.share')}
    </button>
  )
}
/**
 * The visible feedback slot always holds one line (text-sm: 20 px), so single-line copy
 * appearing or clearing never changes the dialog's height. The centered dialog would
 * otherwise move up by half the line and its spacing. Visible copy is for sighted
 * members; the dialog's status region announces it once, so the slot stays hidden from
 * assistive technology whether it is empty or filled.
 */
function ShareCardShareNote({ note }: { note: ShareFeedback | null }) {
  const { t } = useTranslation(undefined, { i18n: currentI18n() })
  return (
    <p
      className="mt-2 min-h-5 text-sm text-theme-card-text"
      data-testid="share-card-feedback"
      aria-hidden="true"
    >
      {note ? t(`shareCard.${note}`) : null}
    </p>
  )
}
function ShareCardOpenButton({
  onOpen,
  register,
}: {
  onOpen: (opener: HTMLButtonElement) => void
  register?: (opener: HTMLButtonElement | null) => void
}) {
  const { t } = useTranslation(undefined, { i18n: currentI18n() })
  return (
    <button
      ref={register}
      type="button"
      data-testid="share-card-open"
      onClick={(event) => onOpen(event.currentTarget)}
      className="min-h-11 rounded-md border border-line-strong px-4 text-sm text-ink"
    >
      {t('shareCard.title')}
    </button>
  )
}
/**
 * Lets a list that may unmount its cards (the community feed hides them while access
 * is re-verified) keep one share dialog and its composition above those cards.
 */
export type ShareCardHost = {
  open: (postId: string, scope: string, opener: HTMLElement) => void
  register: (postId: string, scope: string, opener: HTMLElement | null) => void
}
export const ShareCardHostContext = createContext<ShareCardHost | null>(null)
export function CommunityShareCardControl({
  postId,
  scope,
}: {
  postId: string
  scope: string
}) {
  const host = useContext(ShareCardHostContext)
  if (!host) return <ShareCardControl source={{ kind: 'community_post', postId }} />
  return (
    <ShareCardOpenButton
      onOpen={(opener) => host.open(postId, scope, opener)}
      register={(opener) => host.register(postId, scope, opener)}
    />
  )
}
export function ShareCardControl({ source }: { source: ShareCardSource }) {
  const [open, setOpen] = useState(false)
  const opener = useRef<HTMLButtonElement | null>(null)
  return (
    <>
      <ShareCardOpenButton
        onOpen={(element) => {
          opener.current = element
          setOpen(true)
        }}
      />
      <ShareCardDialog
        source={source}
        open={open}
        onClose={() => setOpen(false)}
        opener={opener}
      />
    </>
  )
}
function ShareCardOptions({
  communityPhoto,
  watermark,
  locked,
  privacySelected,
  saveUnavailable,
  onWatermark,
  onPrivacyToggle,
}: {
  communityPhoto: boolean
  watermark: boolean
  locked: boolean
  privacySelected: boolean
  saveUnavailable: boolean
  onWatermark: (enabled: boolean) => void
  onPrivacyToggle: () => void
}) {
  const { t } = useTranslation(undefined, { i18n: currentI18n() })
  const toggleDisabled = locked || (!privacySelected && saveUnavailable)
  return (
    <>
      {communityPhoto && (
        <p className="mt-3 text-sm">{t('shareCard.photoPrivacyHelp')}</p>
      )}
      <div className="my-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <label className="flex min-h-11 min-w-0 max-w-full items-center gap-3">
          <input
            type="checkbox"
            className="!h-5 !min-h-0 !w-5 !min-w-0 shrink-0 accent-ink"
            checked={watermark}
            disabled={locked}
            onChange={(event) => onWatermark(event.target.checked)}
          />
          <span className="min-w-0 [overflow-wrap:anywhere]">
            {t('shareCard.watermark')}
          </span>
        </label>
        {communityPhoto && (
          <button
            type="button"
            className="min-h-11 rounded-md border border-theme-card-text px-3 text-sm aria-disabled:opacity-50"
            aria-disabled={toggleDisabled || undefined}
            onClick={(event) => {
              if (toggleDisabled) return
              if (privacySelected) event.currentTarget.focus()
              onPrivacyToggle()
            }}
          >
            {t(privacySelected ? 'shareCardPrivacy.original' : 'shareCardPrivacy.hide')}
          </button>
        )}
      </div>
    </>
  )
}

function ShareCardPresentation({
  card,
  presentation,
  privacySelected,
  valid,
  busy,
  covered,
  saveUnavailable,
  cancelPlacement,
  onReviewChange,
  onLoad,
  onError,
}: {
  card: PreparedShareCard | null
  presentation: string
  privacySelected: boolean
  valid: boolean
  busy: boolean
  covered: CoveredShareCard | null
  saveUnavailable: boolean
  cancelPlacement: React.RefObject<(() => boolean) | null>
  onReviewChange: (card: CoveredShareCard | null) => void
  onLoad: () => void
  onError: () => void
}) {
  return (
    <>
      {privacySelected && card && valid && (
        <ShareCardFacePrivacy
          key={presentation}
          card={card}
          busy={busy}
          reviewed={covered}
          onReviewChange={onReviewChange}
          cancelPlacement={cancelPlacement}
        />
      )}
      {!privacySelected && card && (
        // The preview is the dialog's one flexible height. At rest everything else, with
        // the photo privacy help, totals 337 px (overlay inset, padding, header, help,
        // watermark, feedback line, one action row); the 22rem (352 px) cap keeps the
        // dialog unscrolled at desktop sizes as short as 1280x720. The stale alert and a
        // wrapped Refresh row add up to 113 px more in German. The surface is a flex
        // column (its margins add up, so the help text has no bottom margin) and the
        // preview its only item allowed below its own height: it shrinks, keeping its
        // aspect ratio, until the dialog fits again or it reaches 12rem.
        // The approved data URI needs a new native load event for every presentation.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={presentation}
          src={`data:image/png;base64,${card.pngBase64}`}
          width={1080}
          height={1350}
          alt={card.accessibilityLabel}
          data-testid="share-card-preview"
          data-loaded={saveUnavailable ? 'false' : 'true'}
          data-sha256={card.sha256}
          className="mx-auto h-auto max-h-[min(55dvh,calc(100dvh-22rem))] min-h-[min(12rem,55dvh,calc(100dvh-22rem))] w-auto max-w-full"
          onLoad={onLoad}
          onError={onError}
        />
      )}
    </>
  )
}

function ShareCardActions({
  changed,
  busy,
  downloadBusy,
  sharing,
  saveUnavailable,
  recoveryAction,
  shareVisible,
  saveRef,
  shareRef,
  recoveryRef,
  onSave,
  onShare,
  onRecovery,
  onClose,
}: {
  changed: boolean
  busy: boolean
  downloadBusy: boolean
  sharing: boolean
  saveUnavailable: boolean
  recoveryAction: 'prepare' | 'save' | null
  shareVisible: boolean
  saveRef: React.RefObject<HTMLButtonElement | null>
  shareRef: React.RefObject<HTMLButtonElement | null>
  recoveryRef: React.RefObject<HTMLButtonElement | null>
  onSave: () => void
  onShare: () => void
  onRecovery: () => void
  onClose: () => void
}) {
  const { t } = useTranslation(undefined, { i18n: currentI18n() })
  return (
    <>
      {/*
       * Two action groups. The boxed primary actions fit one row in every locale at
       * 390 px. Recovery and Cancel are padded text buttons; the group's -ml-3 cancels
       * their px-3 so, whenever the group starts a line, the first label's glyphs start
       * on Download's left edge. Below sm the groups stack as two rows. From sm the
       * dialog is 464 px wide and they share one row (Download, Share, Cancel fit in
       * every locale), so the dialog stays one action row shorter. There gap-x-6 less
       * that margin leaves 24 px between Share's box and the first label, as between two
       * labels. A group that does not fit, such as one with a long Refresh label, wraps
       * whole onto the next line.
       */}
      <div className="mt-2 flex flex-col gap-x-6 gap-y-1 sm:flex-row sm:flex-wrap">
        <div className="flex flex-wrap gap-3" data-testid="share-card-primary-actions">
          <button
            ref={saveRef}
            type="button"
            className="min-h-11 rounded-md bg-theme-card-text px-5 text-theme-card-bg disabled:opacity-50 aria-disabled:opacity-50"
            data-testid="share-card-save"
            {...saveButtonState(changed, busy, saveUnavailable)}
            aria-busy={busyAttribute(downloadBusy)}
            onClick={onSave}
          >
            {t(`shareCard.${buttonLabel(downloadBusy)}`)}
          </button>
          <ShareCardShareButton
            visible={shareVisible}
            buttonRef={shareRef}
            state={saveButtonState(changed, busy, saveUnavailable)}
            sharing={sharing}
            onShare={onShare}
          />
        </div>
        <div
          className="-ml-3 flex flex-wrap gap-y-1"
          data-testid="share-card-secondary-actions"
        >
          {recoveryIsVisible(recoveryAction, changed) && (
            <button
              ref={recoveryRef}
              data-testid="share-card-recovery"
              className="min-h-11 px-3 aria-disabled:opacity-50"
              type="button"
              aria-disabled={busy || undefined}
              aria-busy={busy || undefined}
              onClick={onRecovery}
            >
              {t(`shareCard.${recoveryLabel(changed)}`)}
            </button>
          )}
          <button
            type="button"
            className="min-h-11 px-3"
            data-testid="share-card-cancel"
            onClick={onClose}
          >
            {t('shareCard.cancel')}
          </button>
        </div>
      </div>
    </>
  )
}

export function ShareCardDialog({
  source,
  open,
  onClose,
  opener,
}: {
  source: ShareCardSource
  open: boolean
  onClose: () => void
  opener: React.RefObject<HTMLElement | null>
}) {
  const { t, i18n } = useTranslation(undefined, { i18n: currentI18n() })
  const member = useSyncExternalStore(subscribeIdentity, webSessionIdentity, () => null)
  const locale = resolveSupportedLocale(i18n.language) ?? 'en-US'
  const [watermark, setWatermark] = useState(true)
  const [hideFaces, setHideFaces] = useState(false)
  const [review, setReview] = useState<ShareCardReview | null>(null)
  const [preview, setPreview] = useState<{
    card: PreparedShareCard
    key: string
    member: string | null
    sourceIdentity: string
    renderId: number
  } | null>(null)
  const [loaded, setLoaded] = useState<string | null>(null)
  const [presentationEpoch, setPresentationEpoch] = useState(0)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [refresh, setRefresh] = useState(0)
  const [changed, setChanged] = useState(false)
  const [recoveryAction, setRecoveryAction] = useState<'prepare' | 'save' | null>(null)
  const [capability, setCapability] = useState<{ member: string; on: boolean } | null>(
    null
  )
  const [sharing, setSharing] = useState(false)
  const [shareNote, setShareNote] = useState<ShareFeedback | null>(null)
  const [focusTarget, setFocusTarget] = useState<FocusTarget | null>(null)
  const authorization = useRef<ShareAuthorization | null>(null)
  const shareRef = useRef<HTMLButtonElement>(null)
  const recoveryRef = useRef<HTMLButtonElement>(null)
  const cancelPlacement = useRef<(() => boolean) | null>(null)
  const controller = useRef<AbortController | null>(null)
  const exportController = useRef<AbortController | null>(null)
  const sequence = useRef(0)
  const saving = useRef(false)
  // Bumped on every identity change, so a share attempt can tell a sign-out or member
  // switch (which suppresses its event) from a close or composition change.
  const identityEpoch = useRef(0)
  const titleRef = useRef<HTMLHeadingElement>(null)
  const saveRef = useRef<HTMLButtonElement>(null)
  const sourceIdentity = JSON.stringify(source)
  const key = JSON.stringify({ source, locale, watermark })
  const current =
    preview?.member === member && preview.sourceIdentity === sourceIdentity
      ? preview
      : null
  const valid = current?.key === key && !changed
  const presentation = `${key}:${current?.renderId}:${presentationEpoch}`
  const privacySelected = source.kind === 'community_post' && hideFaces
  const covered = reviewedCard(privacySelected, valid, presentation, review)
  const saveUnavailable =
    !valid || (privacySelected ? covered === null : loaded !== presentation)
  const latest = useRef({ member, open, presentation, covered, saveUnavailable })
  useLayoutEffect(() => {
    latest.current = { member, open, presentation, covered, saveUnavailable }
  }, [member, open, presentation, covered, saveUnavailable])
  const downloadBusy = busy && !sharing
  const clearAuthorization = () => revokeAuthorization(authorization)
  const changeReview = (card: CoveredShareCard | null) => {
    clearAuthorization()
    setReview(card ? { card, presentation } : null)
    setShareNote(null)
    if (recoveryAction !== 'prepare') {
      setError(null)
      setRecoveryAction(null)
    }
  }
  const setPrivacy = (enabled: boolean) => {
    changeReview(null)
    setLoaded(null)
    setHideFaces(enabled)
  }
  const canExport = () =>
    latest.current.open && !saveUnavailable && webSessionIdentity() === member
  const exportIsCurrent = (signal: AbortSignal, generation: number) =>
    !signal.aborted &&
    canExport() &&
    !latest.current.saveUnavailable &&
    latest.current.presentation === presentation &&
    latest.current.covered === covered &&
    latest.current.member === member &&
    sequence.current === generation
  useLayoutEffect(() => {
    if (!focusTarget) return
    const target = { share: shareRef, download: saveRef, recovery: recoveryRef }[
      focusTarget
    ]
    // Share keeps its place: its note fills the reserved line, so nothing moves. Refresh
    // and Download take focus as an error alert grows the dialog, which at short
    // viewports pushes the action rows below the panel's visible area; letting the
    // focus scroll brings the focused control into view (WCAG 2.4.11).
    target.current?.focus({ preventScroll: focusTarget === 'share' })
    setFocusTarget(null)
  }, [focusTarget])
  // Capability state belongs to the member it was asked for: an identity change
  // clears it, and a late answer for a previous member is dropped. Each open reads it
  // again, and a share_disabled refusal turns it off until then.
  useEffect(() => {
    if (!open || member === null) return
    if (!canShareCardFiles()) return
    const abort = new AbortController()
    void shareCardCapabilitiesFromWeb(abort.signal).then(({ nativeShare }) => {
      if (!abort.signal.aborted && latest.current.member === member)
        setCapability({ member, on: nativeShare })
    })
    return () => abort.abort()
  }, [open, member])
  const revokeCapability = (refused: string | null) =>
    setCapability((value) =>
      value?.member === refused ? { member: value.member, on: false } : value
    )
  useLayoutEffect(() => {
    setReview(null)
    revokeAuthorization(authorization)
    exportController.current?.abort()
  }, [member, presentation, valid])
  useLayoutEffect(() => {
    const ready = privacySelected ? valid : !saveUnavailable
    if (recoveryAction !== 'prepare' || busy || error || !ready) return
    // Keep recovery focus until the replacement image enables Save, then move
    // focus before removing the control. A fresh editor handles its own focus.
    if (!privacySelected) saveRef.current?.focus({ preventScroll: true })
    setRecoveryAction(null)
  }, [recoveryAction, busy, error, privacySelected, valid, saveUnavailable])
  useEffect(() => {
    setPreview(null)
    setLoaded(null)
    setChanged(false)
    setRecoveryAction(null)
    setCapability(null)
    setShareNote(null)
    revokeAuthorization(authorization)
    identityEpoch.current++
    controller.current?.abort()
    sequence.current++
  }, [member])
  useEffect(() => {
    if (!open) return
    const generation = ++sequence.current
    const abort = new AbortController()
    controller.current = abort
    if (valid) {
      // Returning to the current composition cancels a pending preparation.
      setBusy(false)
      setError(null)
      setMessage(null)
      return () => abort.abort()
    }
    setBusy(true)
    setError(null)
    setMessage('preparing')
    void prepareShareCardFromWeb(
      { source, locale, watermark, purpose: 'preview' },
      abort.signal
    )
      .then((card) => {
        if (abort.signal.aborted || generation !== sequence.current) return
        setPreview({ card, key, member, sourceIdentity, renderId: generation })
        setLoaded(null)
        setChanged(false)
        setMessage(null)
      })
      .catch((failure: unknown) => {
        if (!abort.signal.aborted && generation === sequence.current) {
          setError(shareCardErrorKey(failure))
          setRecoveryAction('prepare')
          setMessage(null)
        }
      })
      .finally(() => {
        // An unmount aborts without bumping the sequence; a settled request
        // must not set state on an unmounted dialog.
        if (!abort.signal.aborted && generation === sequence.current) setBusy(false)
      })
    return () => {
      abort.abort()
    }
    // The stable composition key owns source, locale and watermark.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, key, member, refresh])
  useEffect(() => {
    if (!open) {
      controller.current?.abort()
      exportController.current?.abort()
      sequence.current++
      revokeAuthorization(authorization)
      setBusy(false)
      setSharing(false)
      setMessage(null)
      setShareNote(null)
      setError(null)
      setRecoveryAction(null)
      // Community access revalidation can suspend this session and reopen it.
      setReview(null)
    }
  }, [open])
  useEffect(
    () => () => {
      latest.current.open = false
      sequence.current++
      controller.current?.abort()
      exportController.current?.abort()
      revokeAuthorization(authorization)
    },
    []
  )
  const close = () => {
    latest.current.open = false
    controller.current?.abort()
    exportController.current?.abort()
    sequence.current++
    clearAuthorization()
    setBusy(false)
    setSharing(false)
    setMessage(null)
    setShareNote(null)
    setError(null)
    setRecoveryAction(null)
    setLoaded(null)
    setHideFaces(false)
    setReview(null)
    setPresentationEpoch((value) => value + 1)
    onClose()
  }
  const save = async () => {
    const payload = privacySelected ? covered : current?.card
    if (!current || !payload || !canExport() || saving.current || busy) return
    saving.current = true
    setBusy(true)
    setError(null)
    setShareNote(null)
    setMessage('saving')
    const abort = new AbortController()
    exportController.current = abort
    const generation = sequence.current
    const stillCurrent = () => exportIsCurrent(abort.signal, generation)
    try {
      const authorized = await prepareShareCardFromWeb(
        {
          source,
          locale,
          watermark,
          purpose: 'save',
          expectedSha256: current.card.sha256,
        },
        abort.signal
      )
      if (!stillCurrent()) return
      if (authorized.sha256 !== current.card.sha256) {
        setChanged(true)
        setRecoveryAction('prepare')
        setError('previewChanged')
        setMessage(null)
        return
      }
      await downloadShareCard(payload, abort.signal)
      if (stillCurrent()) {
        setMessage('downloadStarted')
        saveRef.current?.focus({ preventScroll: true })
        setRecoveryAction(null)
      }
    } catch (failure) {
      if (stillCurrent()) {
        const code = shareCardErrorKey(failure)
        setError(code)
        const sourceChanged = sourceNeedsRefresh(code, covered !== null)
        setRecoveryAction(sourceChanged ? 'prepare' : 'save')
        setMessage(null)
        if (sourceChanged) setChanged(true)
      }
    } finally {
      exportController.current = null
      saving.current = false
      if (stillCurrent()) setBusy(false)
    }
  }
  /**
   * One Share activation that passes the duplicate guard is one attempt, and every
   * attempt captures exactly one share_card_shared. Only an identity change or sign-out
   * suppresses it. A close or composition change before the handoff settles the
   * attempt as failed/none without feedback; after the handoff the attempt keeps the
   * outcome the browser reports, again without feedback.
   */
  const share = () => {
    if (privacySelected && !covered) return
    if (!current || !canExport() || saving.current || busy) return
    const activatedAt = performance.now()
    const digest = current.card.sha256
    const held = authorization.current
    // The timer clears an expired authorization; the deadline check also covers a
    // timer that a background tab throttled past it.
    if (
      held &&
      (held.member !== member ||
        held.presentation !== presentation ||
        held.digest !== digest ||
        held.covered !== covered ||
        Date.now() >= held.expiresAt)
    )
      clearAuthorization()
    // Nothing may await before navigator.share on an authorized tap.
    const handoff = authorization.current
      ? handOffShareCardFile(authorization.current.file)
      : null
    saving.current = true
    setBusy(true)
    setSharing(true)
    setError(null)
    setShareNote(null)
    setRecoveryAction(null)
    setMessage('sharing')
    const abort = new AbortController()
    exportController.current = abort
    const original = {
      member,
      presentation,
      generation: sequence.current,
      identity: identityEpoch.current,
    }
    const stillCurrent = () => exportIsCurrent(abort.signal, original.generation)
    // The live session read also covers a sign-out that unmounts the dialog before it
    // re-renders with the new identity.
    const identityChanged = () =>
      webSessionIdentity() !== original.member ||
      identityEpoch.current !== original.identity
    const release = () => {
      exportController.current = null
      saving.current = false
      setSharing(false)
    }
    const shareFailure: WebShareResult = {
      outcome: 'failed',
      target: 'none',
      code: 'share_error',
    }
    const settle = (result: WebShareResult) => {
      release()
      // Only an expired activation keeps the authorization, for one more tap.
      if (result.code !== 'activation_expired') clearAuthorization()
      if (identityChanged()) return
      if (stillCurrent()) {
        setBusy(false)
        const note = shareFeedback(result)
        if (note) {
          setMessage(note)
          setShareNote(note)
          setFocusTarget('share')
        } else {
          setMessage(null)
          setError('shareFailed')
          setFocusTarget('download')
        }
      }
      captureShareCardShared(result, activatedAt)
    }
    if (handoff) {
      void handoff.then(settle)
      return
    }
    void (async () => {
      let file: File
      try {
        file = await authorizeShareCardFile(
          { source, locale, watermark, expectedSha256: digest },
          abort.signal,
          covered ?? undefined
        )
      } catch (failure) {
        const refused = await shareDisabledRefusal(failure, abort.signal)
        const code = shareCardErrorKey(failure)
        if (stillCurrent() && !identityChanged()) {
          if (refused) revokeCapability(original.member)
          if (sourceNeedsRefresh(code, covered !== null, refused)) {
            // The 6.8 stale path: keep the old composition, disable Download and Share
            // until a fresh preview loads, and move focus to Refresh.
            release()
            setBusy(false)
            setChanged(true)
            setRecoveryAction('prepare')
            setError(code)
            setMessage(null)
            setFocusTarget('recovery')
            captureShareCardShared({ outcome: 'failed', target: 'none' }, activatedAt)
            return
          }
        }
        settle(shareFailure)
        return
      }
      if (!stillCurrent()) {
        settle(shareFailure)
        return
      }
      clearAuthorization()
      authorization.current = {
        member,
        presentation: original.presentation,
        digest,
        covered,
        file,
        expiresAt: Date.now() + SHARE_AUTHORIZATION_TTL_MS,
        timer: setTimeout(clearAuthorization, SHARE_AUTHORIZATION_TTL_MS),
      }
      // The activation may have expired during the reauthorization; NotAllowedError
      // then keeps this authorization and asks for one more tap.
      settle(await handOffShareCardFile(file))
    })()
  }
  return (
    <AccessibleModal
      isOpen={open}
      onClose={close}
      onEscape={() => cancelPlacement.current?.() ?? false}
      // The share card opens from the lookbook, so its panel follows the lookbook theme: a
      // premium palette stays light under a dark system setting, like the opener.
      surface="theme"
      titleId="share-card-title"
      title={t('shareCard.title')}
      columnLayout
      closeLabel={t('shareCard.close')}
      invokingElementRef={opener}
      initialFocusRef={titleRef}
      fallbackFocusSelector={
        source.kind === 'outfit'
          ? '[data-share-card-focus-fallback="hero"]'
          : [
              '[data-modal-overlay][aria-labelledby="community-detail-title"] [data-testid="app-top-bar-back"]',
              '[data-share-card-focus-fallback="community"]',
            ]
      }
      ariaLiveMessage={message ? t(`shareCard.${message}`) : null}
      errorMessage={error ? t(`shareCard.${error}`) : null}
    >
      <h3 ref={titleRef} tabIndex={-1} className="sr-only">
        {t('shareCard.title')}
      </h3>
      <ShareCardOptions
        communityPhoto={source.kind === 'community_post'}
        watermark={watermark}
        locked={saving.current}
        privacySelected={privacySelected}
        saveUnavailable={saveUnavailable}
        onWatermark={(enabled) => {
          setWatermark(enabled)
          setShareNote(null)
          setChanged(false)
          setRecoveryAction(null)
          setLoaded(null)
        }}
        onPrivacyToggle={() => setPrivacy(!privacySelected)}
      />
      <ShareCardPresentation
        card={current?.card ?? null}
        presentation={presentation}
        privacySelected={privacySelected}
        valid={valid}
        busy={busy}
        covered={covered}
        saveUnavailable={saveUnavailable}
        cancelPlacement={cancelPlacement}
        onReviewChange={changeReview}
        onLoad={() => setLoaded(presentation)}
        onError={() => {
          setLoaded(null)
          setError('render')
          setRecoveryAction('prepare')
        }}
      />
      <ShareCardShareNote note={shareNote} />
      <ShareCardActions
        changed={changed}
        busy={busy}
        downloadBusy={downloadBusy}
        sharing={sharing}
        saveUnavailable={saveUnavailable}
        recoveryAction={recoveryAction}
        shareVisible={shareIsVisible(capability, member)}
        saveRef={saveRef}
        shareRef={shareRef}
        recoveryRef={recoveryRef}
        onSave={() => void save()}
        onShare={share}
        onRecovery={() => {
          if (busy) return
          if (recoveryAction === 'save' && !saveUnavailable) {
            void save()
          } else {
            setChanged(true)
            setRefresh((n) => n + 1)
          }
        }}
        onClose={close}
      />
    </AccessibleModal>
  )
}
