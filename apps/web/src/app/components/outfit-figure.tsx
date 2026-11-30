'use client'

import { useEffect, useReducer, useState } from 'react'
import {
  OUTFIT_FIGURE_FORM,
  OUTFIT_FIGURE_HEIGHT,
  OUTFIT_FIGURE_VIEWBOX,
  OUTFIT_FIGURE_WIDTH,
  outfitFigureLayers,
  type OutfitFigurePiece,
} from '@couture/utils'
import { SampleGarmentArt } from './guest-preview/sample-garment-art'

type Layer = ReturnType<typeof outfitFigureLayers>[number]
const todayArtState = { photo: 'photo', fallback: 'catalog' }

function usePhotoBeforeExpiry(expiresAt: number): boolean {
  const [, refresh] = useReducer((count: number) => count + 1, 0)
  useEffect(() => {
    if (!Number.isFinite(expiresAt)) return
    let timer: ReturnType<typeof setTimeout>
    const schedule = () => {
      const remaining = expiresAt - Date.now()
      if (remaining <= 0) refresh()
      else timer = setTimeout(schedule, Math.min(remaining, 2_147_483_647))
    }
    schedule()
    return () => clearTimeout(timer)
  }, [expiresAt])
  return expiresAt > Date.now()
}

export function OutfitPieceArt({
  piece,
  index,
  figure = false,
  photoAlignTop = false,
  today = false,
}: {
  piece: Pick<Layer, 'category' | 'art'> & Pick<OutfitFigurePiece, 'imageAccess'>
  index?: number
  figure?: boolean
  photoAlignTop?: boolean
  today?: boolean
}) {
  const access = piece.imageAccess
  const beforeExpiry = usePhotoBeforeExpiry(Date.parse(access?.expiresAt ?? ''))
  const [loadedUrl, setLoadedUrl] = useState<string>()
  const [unavailableUrl, setUnavailableUrl] = useState<string>()
  const currentUrl = beforeExpiry ? access?.url : undefined
  const url = currentUrl === unavailableUrl ? undefined : currentUrl
  const loaded = url !== undefined && loadedUrl === url
  const state = loaded ? 'photo' : 'fallback'
  const figureId = figure ? `outfit-figure-${state}-${index}` : undefined
  const todayId = today ? `today-outfit-${todayArtState[state]}-${index}` : undefined

  return (
    <>
      {!loaded && (
        <span
          aria-hidden="true"
          data-testid={figureId}
          className="absolute inset-0 grid place-items-center"
        >
          <span
            className="absolute inset-0 grid place-items-center"
            data-testid={todayId}
          >
            <SampleGarmentArt
              garment={piece}
              fillFrame={figure}
              className={figure ? 'h-full w-full' : 'h-full w-full max-w-24 p-1'}
            />
          </span>
        </span>
      )}
      {url && (
        <span className="absolute inset-0" data-testid={loaded ? figureId : undefined}>
          {/* Signed wardrobe photos bypass optimization and carry no page referrer. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            key={url}
            src={url}
            alt=""
            referrerPolicy="no-referrer"
            data-testid={loaded ? todayId : undefined}
            className={`absolute inset-0 h-full w-full object-contain ${photoAlignTop ? 'object-top' : ''} ${!loaded ? 'opacity-0' : ''}`}
            onLoad={() => setLoadedUrl(url)}
            onError={() => setUnavailableUrl(url)}
          />
        </span>
      )}
    </>
  )
}

export function OutfitFigure({
  pieces,
  label,
  today = false,
}: {
  pieces: readonly OutfitFigurePiece[]
  label: string
  today?: boolean
}) {
  const layers = outfitFigureLayers(pieces)
  if (layers.length === 0) return null
  return (
    <div
      role="img"
      aria-label={label}
      data-testid="outfit-figure"
      className="relative mx-auto shrink-0 overflow-hidden rounded-lg"
      style={{ width: OUTFIT_FIGURE_WIDTH, height: OUTFIT_FIGURE_HEIGHT }}
    >
      <svg viewBox={OUTFIT_FIGURE_VIEWBOX} className="h-full w-full" aria-hidden="true">
        <rect width="100%" height="100%" className="fill-card-muted" />
        <path d={OUTFIT_FIGURE_FORM} className="fill-line stroke-line-strong" />
      </svg>
      {layers.map(({ index, ...layer }) => (
        <div
          key={`${index}:${layer.itemId}`}
          aria-hidden="true"
          data-testid={`outfit-figure-piece-${index}`}
          data-garment-id={layer.itemId}
          className="absolute"
          style={layer.position}
        >
          <OutfitPieceArt
            piece={{
              ...layer,
              imageAccess: layer.imageAccess?.cutout ? layer.imageAccess : null,
            }}
            index={index}
            figure
            photoAlignTop={layer.photoAlignTop}
            today={today && (!layer.imageAccess || Boolean(layer.imageAccess.cutout))}
          />
        </div>
      ))}
    </div>
  )
}
