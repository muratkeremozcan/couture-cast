'use client'

import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type RefObject,
} from 'react'
import type { PreparedShareCard } from '@couture/api-client'
import { useTranslation } from 'react-i18next'
import { currentI18n } from '../../i18n'
import {
  browserShareCardFaceDetector,
  clampFaceCoverPoint,
  coverShareCardFaces,
  faceCoverBetween,
  FACE_COVER_COLOR,
  SHARE_CARD_PHOTO,
  suggestedFaceCovers,
  type CoveredShareCard,
  type FaceCover,
  type FaceCoverPoint,
} from '../../lib/share-card-face-privacy'

const photo = SHARE_CARD_PHOTO
const photoStyle: CSSProperties = {
  left: `${(photo.x / 1080) * 100}%`,
  top: `${(photo.y / 1350) * 100}%`,
  width: `${(photo.width / 1080) * 100}%`,
  height: `${(photo.height / 1350) * 100}%`,
}
const pointStyle = ({ x, y }: FaceCoverPoint): CSSProperties => ({
  left: `${((x - photo.x) / photo.width) * 100}%`,
  top: `${((y - photo.y) / photo.height) * 100}%`,
})
const coverStyle = (cover: FaceCover): CSSProperties => ({
  ...pointStyle(cover),
  width: `${(cover.width / photo.width) * 100}%`,
  height: `${(cover.height / photo.height) * 100}%`,
  backgroundColor: FACE_COVER_COLOR,
})
const middle = { x: photo.x + photo.width / 2, y: photo.y + photo.height / 2 }
const arrowOffsets = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
}
type Arrow = keyof typeof arrowOffsets
const arrowGlyph: Record<Arrow, string> = {
  ArrowLeft: '←',
  ArrowRight: '→',
  ArrowUp: '↑',
  ArrowDown: '↓',
}
const pointerPoint = (event: PointerEvent<HTMLButtonElement>) => {
  const box = event.currentTarget.getBoundingClientRect()
  return clampFaceCoverPoint({
    x: photo.x + ((event.clientX - box.left) / box.width) * photo.width,
    y: photo.y + ((event.clientY - box.top) / box.height) * photo.height,
  })
}
const moved = (x: number, y: number) => Math.hypot(x, y) >= 4

type Preview = { card: CoveredShareCard; url: string; loaded: boolean }
type Detection = 'checking' | 'suggested' | 'manual'
type Placement = {
  corner: FaceCoverPoint | null
  cursor: FaceCoverPoint
  draft: FaceCover | null
  movementExpanded: boolean
}
const initialPlacement: Placement = {
  corner: null,
  cursor: middle,
  draft: null,
  movementExpanded: false,
}

function useCoverPlacement(
  onCover: (cover: FaceCover) => void,
  retireDetection: () => void,
  cancelPlacement: RefObject<(() => boolean) | null>
) {
  const [state, setState] = useState(initialPlacement)
  const drag = useRef<{
    id: number
    point: FaceCoverPoint
    clientX: number
    clientY: number
  } | null>(null)
  const clearSelection = () => {
    drag.current = null
    setState((value) => ({ ...value, corner: null, draft: null }))
  }
  useLayoutEffect(() => {
    cancelPlacement.current = () => {
      if (!state.corner && !drag.current) return false
      clearSelection()
      return true
    }
    return () => {
      cancelPlacement.current = null
    }
  }, [cancelPlacement, state.corner])

  const finishCover = (first: FaceCoverPoint, second: FaceCoverPoint) => {
    const cover = faceCoverBetween(first, second)
    if (cover) onCover(cover)
    clearSelection()
  }
  const pickCorner = (point: FaceCoverPoint) => {
    if (state.corner) finishCover(state.corner, point)
    else setState((value) => ({ ...value, corner: point }))
  }
  const pointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    if (!event.isPrimary || event.button !== 0) return
    // Photo gestures belong to the editor. The surrounding modal handles dismissal.
    event.stopPropagation()
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      // The pointer has already ended or was dispatched without an active device.
      return
    }
    retireDetection()
    drag.current = {
      id: event.pointerId,
      point: pointerPoint(event),
      clientX: event.clientX,
      clientY: event.clientY,
    }
  }
  const pointerMove = (event: PointerEvent<HTMLButtonElement>) => {
    const start = drag.current
    if (start?.id !== event.pointerId) return
    const draft = faceCoverBetween(start.point, pointerPoint(event))
    setState((value) => ({ ...value, draft }))
  }
  const cancelDrag = () => {
    drag.current = null
    setState((value) => ({ ...value, draft: null }))
  }
  const pointerUp = (event: PointerEvent<HTMLButtonElement>) => {
    const start = drag.current
    if (start?.id !== event.pointerId) return
    cancelDrag()
    const end = pointerPoint(event)
    if (moved(event.clientX - start.clientX, event.clientY - start.clientY))
      finishCover(start.point, end)
    else pickCorner(end)
  }
  const moveCursor = (direction: Arrow, step: number) => {
    const { x, y } = arrowOffsets[direction]
    setState((value) => ({
      ...value,
      cursor: clampFaceCoverPoint({
        x: value.cursor.x + x * step,
        y: value.cursor.y + y * step,
      }),
    }))
  }
  const selectCursor = () => {
    retireDetection()
    pickCorner(state.cursor)
  }
  const keyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (Object.hasOwn(arrowOffsets, event.key)) {
      event.preventDefault()
      moveCursor(event.key as Arrow, event.shiftKey ? 40 : 10)
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      if (!event.repeat) selectCursor()
    }
  }
  const toggleMovement = () => {
    setState((value) => ({ ...value, movementExpanded: !value.movementExpanded }))
  }
  return {
    ...state,
    pointerDown,
    pointerMove,
    pointerUp,
    cancelDrag,
    keyDown,
    moveCursor,
    selectCursor,
    toggleMovement,
    clearSelection,
  }
}

function CoverPlacementArea({
  placement,
  buttonRef,
  description,
  covers,
  disabled,
}: {
  placement: ReturnType<typeof useCoverPlacement>
  buttonRef: RefObject<HTMLButtonElement | null>
  description: string
  covers: readonly FaceCover[]
  disabled: boolean
}) {
  const { t } = useTranslation(undefined, { i18n: currentI18n() })
  return (
    <button
      ref={buttonRef}
      type="button"
      data-testid="share-card-cover-area"
      aria-label={t('shareCardPrivacy.coverArea')}
      aria-describedby={description}
      className="group absolute min-h-0 min-w-0 touch-none select-none border-0 p-0 enabled:cursor-crosshair"
      style={photoStyle}
      disabled={disabled}
      onPointerDown={placement.pointerDown}
      onPointerMove={placement.pointerMove}
      onPointerUp={placement.pointerUp}
      onPointerCancel={placement.cancelDrag}
      onLostPointerCapture={placement.cancelDrag}
      onKeyDown={placement.keyDown}
    >
      {covers.map((cover, index) => (
        <span
          key={index}
          className="pointer-events-none absolute"
          style={coverStyle(cover)}
        />
      ))}
      {placement.draft && (
        <span
          className="pointer-events-none absolute"
          style={coverStyle(placement.draft)}
        />
      )}
      <span
        aria-hidden="true"
        data-testid="share-card-cover-cursor"
        className={`pointer-events-none absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-on-inverse ring-2 ring-inverse ${placement.movementExpanded ? 'block' : 'hidden group-focus-visible:block'}`}
        style={pointStyle(placement.cursor)}
      />
      {placement.corner && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-inverse ring-2 ring-on-inverse"
          style={pointStyle(placement.corner)}
        />
      )}
    </button>
  )
}

function CoverPlacementMovement({
  expanded,
  move,
  onToggle,
  onMarkCorner,
  disabled,
}: {
  expanded: boolean
  move: (direction: Arrow, step: number) => void
  onToggle: () => void
  onMarkCorner: () => void
  disabled: boolean
}) {
  const { t } = useTranslation(undefined, { i18n: currentI18n() })
  const movementId = useId()
  const instructionsId = useId()
  return (
    <div>
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={movementId}
        className="min-h-11 rounded-md border border-theme-card-text px-3 text-sm disabled:opacity-50"
        disabled={disabled}
        onClick={onToggle}
      >
        {t('shareCardPrivacy.moveMarker')}
      </button>
      <div
        id={movementId}
        hidden={!expanded}
        role="group"
        aria-label={t('shareCardPrivacy.moveMarker')}
        aria-describedby={instructionsId}
        className="mt-2 space-y-2"
      >
        <p id={instructionsId} className="text-sm">
          {t('shareCardPrivacy.markerInstructions', {
            markCorner: t('shareCardPrivacy.markCorner'),
          })}
        </p>
        <div className="flex flex-wrap gap-2">
          {(Object.keys(arrowGlyph) as Arrow[]).map((arrow) => (
            <button
              key={arrow}
              type="button"
              className="min-h-11 min-w-11 rounded-md border border-theme-card-text disabled:opacity-50"
              aria-label={t(`shareCardPrivacy.${arrow}`)}
              disabled={disabled}
              onClick={() => move(arrow, 40)}
            >
              {arrowGlyph[arrow]}
            </button>
          ))}
          <button
            type="button"
            className="min-h-11 rounded-md border border-theme-card-text px-3 text-sm disabled:opacity-50"
            disabled={disabled}
            onClick={onMarkCorner}
          >
            {t('shareCardPrivacy.markCorner')}
          </button>
        </div>
      </div>
    </div>
  )
}

function FacePrivacyActions({
  busy,
  failed,
  retrying,
  canUndo,
  canReview,
  retryButton,
  reviewButton,
  onUndo,
  onRetry,
  onReview,
}: {
  busy: boolean
  failed: boolean
  retrying: boolean
  canUndo: boolean
  canReview: boolean
  retryButton: RefObject<HTMLButtonElement | null>
  reviewButton: RefObject<HTMLButtonElement | null>
  onUndo: () => void
  onRetry: () => void
  onReview: () => void
}) {
  const { t } = useTranslation(undefined, { i18n: currentI18n() })
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <button
        type="button"
        className="min-h-11 rounded-md border border-theme-card-text px-3 text-sm disabled:opacity-50"
        disabled={busy || retrying || !canUndo}
        onClick={onUndo}
      >
        {t('shareCardPrivacy.undo')}
      </button>
      {failed || retrying ? (
        <button
          ref={retryButton}
          type="button"
          aria-disabled={retrying || undefined}
          className="min-h-11 rounded-md border border-theme-card-text px-3 text-sm aria-disabled:opacity-50"
          onClick={() => {
            if (!retrying) onRetry()
          }}
        >
          {t('shareCardPrivacy.retryPreview')}
        </button>
      ) : (
        <button
          ref={reviewButton}
          type="button"
          className="min-h-11 rounded-md border border-theme-card-text px-3 text-sm disabled:opacity-50"
          disabled={!canReview}
          onClick={onReview}
        >
          {t('shareCardPrivacy.review')}
        </button>
      )}
    </div>
  )
}

function editorOptions({
  image,
  covers,
  preview,
  placement,
  failed,
  busy,
  retrying,
  detection,
}: {
  image: HTMLImageElement | null
  covers: readonly FaceCover[]
  preview: Preview | null
  placement: Placement
  failed: boolean
  busy: boolean
  retrying: boolean
  detection: Detection
}) {
  const hasCovers = covers.length > 0
  const previewLoaded = preview?.loaded ?? false
  const rendering = hasCovers && !previewLoaded && !failed
  const status = placement.corner ? 'secondCorner' : rendering ? 'rendering' : detection
  return {
    imageLoaded: preview?.loaded ?? (Boolean(image) && !hasCovers),
    editingDisabled: !image || busy || retrying,
    canReview: previewLoaded && !placement.corner && !placement.draft && !busy,
    canUndo: hasCovers || Boolean(placement.corner),
    status,
    visibleCovers: previewLoaded ? [] : covers,
  }
}

/** Keyed by the parent to a single authorized base composition. */
export function ShareCardFacePrivacy({
  card,
  busy,
  reviewed,
  onReviewChange,
  cancelPlacement,
}: {
  card: PreparedShareCard
  busy: boolean
  reviewed: CoveredShareCard | null
  onReviewChange: (card: CoveredShareCard | null) => void
  cancelPlacement: RefObject<(() => boolean) | null>
}) {
  const { t } = useTranslation(undefined, { i18n: currentI18n() })
  const instructionsId = useId()
  const keyboardInstructionsId = useId()
  const [image, setImage] = useState<HTMLImageElement | null>(null)
  const [covers, setCovers] = useState<readonly FaceCover[]>([])
  const [detection, setDetection] = useState<Detection>('checking')
  const [preview, setPreview] = useState<Preview | null>(null)
  const [failed, setFailed] = useState(false)
  const [retrying, setRetrying] = useState(false)
  const [retry, setRetry] = useState(0)
  const [decodeRetry, setDecodeRetry] = useState(0)
  const detectionRequest = useRef<AbortController | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const placementButton = useRef<HTMLButtonElement>(null)
  const reviewButton = useRef<HTMLButtonElement>(null)
  const retryButton = useRef<HTMLButtonElement>(null)
  const returnFromRetry = useRef(false)
  const baseSrc = `data:image/png;base64,${card.pngBase64}`
  const isReviewed = reviewed !== null

  useLayoutEffect(() => heading.current?.focus(), [isReviewed])
  useEffect(() => {
    let active = true
    const decoded = new Image()
    decoded.src = baseSrc
    void decoded.decode().then(
      () => {
        if (active) {
          setImage(decoded)
          setRetrying(false)
        }
      },
      () => {
        if (active) {
          setFailed(true)
          setRetrying(false)
        }
      }
    )
    return () => {
      active = false
    }
  }, [baseSrc, decodeRetry])

  useEffect(() => {
    if (!image) return
    const abort = new AbortController()
    detectionRequest.current = abort
    setDetection('checking')
    const detect = async () => {
      let suggestions: FaceCover[] = []
      try {
        suggestions = suggestedFaceCovers(
          await browserShareCardFaceDetector.detect(image, abort.signal)
        )
      } catch {
        // Some browsers expose FaceDetector on platforms where its backend is unavailable.
      }
      if (abort.signal.aborted) return
      if (suggestions.length) {
        setCovers(suggestions)
        setDetection('suggested')
      } else {
        setDetection('manual')
      }
    }
    void detect()
    return () => {
      abort.abort()
    }
  }, [image])

  useEffect(() => {
    if (!image || !covers.length) return
    const abort = new AbortController()
    let url: string | undefined
    void coverShareCardFaces(image, covers, abort.signal)
      .then((covered) => {
        if (abort.signal.aborted) return
        url = URL.createObjectURL(covered.blob)
        setPreview({ card: covered, url, loaded: false })
      })
      .catch(() => {
        if (!abort.signal.aborted) {
          setFailed(true)
          setRetrying(false)
        }
      })
    return () => {
      abort.abort()
      if (url) URL.revokeObjectURL(url)
    }
  }, [image, covers, retry])

  const replaceCovers = (next: readonly FaceCover[]) => {
    onReviewChange(null)
    setPreview(null)
    setFailed(false)
    setRetrying(false)
    setCovers(next)
  }
  const retireDetection = () => {
    detectionRequest.current?.abort()
    if (detection === 'checking') setDetection('manual')
  }
  const placement = useCoverPlacement(
    (cover) => replaceCovers([...covers, cover]),
    retireDetection,
    cancelPlacement
  )
  const undo = () => {
    retireDetection()
    const remaining = covers.length - (placement.corner ? 0 : 1)
    if (remaining === 0) placementButton.current?.focus()
    if (placement.corner) {
      placement.clearSelection()
      return
    }
    replaceCovers(covers.slice(0, -1))
  }
  const retryPreview = () => {
    returnFromRetry.current = true
    setPreview(null)
    setFailed(false)
    setRetrying(true)
    if (image) setRetry((value) => value + 1)
    else setDecodeRetry((value) => value + 1)
  }
  const options = editorOptions({
    image,
    covers,
    preview,
    placement,
    failed,
    busy,
    retrying,
    detection,
  })
  useLayoutEffect(() => {
    if (failed) retryButton.current?.focus()
    if (!returnFromRetry.current || failed || options.editingDisabled) return
    const target = options.canReview ? reviewButton : placementButton
    target.current?.focus()
    returnFromRetry.current = false
  }, [failed, options.canReview, options.editingDisabled])

  return (
    <div className="flex shrink-0 flex-col gap-2">
      <h4 ref={heading} tabIndex={-1} className="text-base font-semibold">
        {t(isReviewed ? 'shareCardPrivacy.editedPreview' : 'shareCardPrivacy.hide')}
      </h4>
      {!isReviewed && (
        <>
          <p id={instructionsId} className="text-sm">
            {t('shareCardPrivacy.instructions')}
          </p>
          <p id={keyboardInstructionsId} className="sr-only">
            {t('shareCardPrivacy.keyboardInstructions')}
          </p>
        </>
      )}
      <div
        className="relative mx-auto w-full max-w-[21.5rem] select-none px-3 [-webkit-touch-callout:none]"
        onContextMenu={(event) => event.preventDefault()}
      >
        {/* Gestures have a scroll strip on either side of the image. Only the photo owns cover gestures. */}
        <div
          aria-hidden="true"
          className="absolute inset-y-0 left-0 w-3"
          data-testid="share-card-photo-gutter"
        />
        <div aria-hidden="true" className="absolute inset-y-0 right-0 w-3" />
        <div className="relative">
          {/* Use the immutable edited PNG itself as the preview once local rendering succeeds. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            key={preview?.url ?? 'base'}
            src={preview?.url ?? baseSrc}
            width={1080}
            height={1350}
            alt={card.accessibilityLabel}
            data-testid="share-card-preview"
            data-loaded={String(options.imageLoaded)}
            data-sha256={preview?.card.sha256 ?? card.sha256}
            draggable={false}
            className="pointer-events-none block h-auto w-full"
            onLoad={() => {
              if (preview && !preview.loaded) {
                setPreview((current) =>
                  current === preview ? { ...preview, loaded: true } : current
                )
                setRetrying(false)
              }
            }}
            onError={() => {
              if (!preview) return
              onReviewChange(null)
              setPreview(null)
              setFailed(true)
              setRetrying(false)
            }}
          />
          {!isReviewed && (
            <CoverPlacementArea
              placement={placement}
              buttonRef={placementButton}
              description={`${instructionsId} ${keyboardInstructionsId}`}
              covers={options.visibleCovers}
              disabled={options.editingDisabled}
            />
          )}
        </div>
      </div>
      {isReviewed ? (
        <button
          type="button"
          className="min-h-11 self-start rounded-md border border-theme-card-text px-3 text-sm disabled:opacity-50"
          disabled={busy}
          onClick={() => onReviewChange(null)}
        >
          {t('shareCardPrivacy.edit')}
        </button>
      ) : (
        <>
          {failed ? (
            <p role="alert" className="text-sm">
              {t('shareCardPrivacy.renderFailed')}
            </p>
          ) : (
            <p role="status" className="text-sm">
              {t(`shareCardPrivacy.${options.status}`)}
              <span className="sr-only">
                {' '}
                {t('shareCardPrivacy.coverCount', { count: covers.length })}{' '}
                {t('shareCardPrivacy.position', {
                  horizontal: Math.round(
                    ((placement.cursor.x - photo.x) / photo.width) * 100
                  ),
                  vertical: Math.round(
                    ((placement.cursor.y - photo.y) / photo.height) * 100
                  ),
                })}
              </span>
            </p>
          )}
          <CoverPlacementMovement
            expanded={placement.movementExpanded}
            move={placement.moveCursor}
            onToggle={placement.toggleMovement}
            onMarkCorner={placement.selectCursor}
            disabled={options.editingDisabled}
          />
          <FacePrivacyActions
            busy={busy}
            failed={failed}
            retrying={retrying}
            canUndo={options.canUndo}
            canReview={options.canReview}
            retryButton={retryButton}
            reviewButton={reviewButton}
            onUndo={undo}
            onRetry={retryPreview}
            onReview={() => {
              if (!preview?.loaded || !options.canReview) return
              retireDetection()
              onReviewChange(preview.card)
            }}
          />
        </>
      )}
    </div>
  )
}
