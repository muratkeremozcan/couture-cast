// Story CC-9.1: a closet look is saved through the existing saved-look contract as `style_piece`
// with a `closet:` look id. It carries the pieces only; the request text is never part of it.
import {
  createDeterministicIdempotencyKey,
  type CreateSavedLookPayload,
} from '../sample-wardrobe/saved-looks'
import { CLOSET_WEATHER, type ClosetWeatherKey } from './request'
import type { ClosetLook, ClosetOwnedPiece, ClosetWeatherUsed } from './select'

const CLOSET_LOOK_ID =
  /^closet:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

export function isClosetLookId(lookId: string): boolean {
  return CLOSET_LOOK_ID.test(lookId)
}

type ClosetLookSlot = Pick<
  CreateSavedLookPayload['composition'][number],
  'category' | 'kind' | 'itemId'
>

/** The id its pieces give a look, in any order. The server recomputes it on save. */
export function closetLookId(slots: readonly ClosetLookSlot[]): string {
  const signature = slots
    .map(({ category, kind, itemId }) => `${category}=${kind}:${itemId}`)
    .sort()
    .join('|')
  return `closet:${createDeterministicIdempotencyKey(signature)}`
}

export function isClosetExampleWeather(weather: string): weather is ClosetWeatherKey {
  return Object.hasOwn(CLOSET_WEATHER, weather)
}

/** The stored weather value: the forecast's condition, the member's example, or `unknown`. */
export function closetSavedWeather(weather: ClosetWeatherUsed): string {
  if (weather.source === 'forecast') return weather.forecast.condition
  return weather.source === 'example' ? weather.key : 'unknown'
}

/** Null for a look with an open slot or no owned piece. */
export function buildClosetSavedLookInput(
  look: ClosetLook,
  weather: ClosetWeatherUsed,
  title: string
): CreateSavedLookPayload | null {
  const owned = look.pieces.filter(
    (piece): piece is ClosetOwnedPiece => piece.kind === 'garment'
  )
  const anchor = owned.find(({ category }) => look.pinned.includes(category)) ?? owned[0]
  if (!anchor || look.missing.length > 0) return null
  // The contract keeps the anchor in slot 0; the rest stay in display order.
  const ordered = [anchor, ...look.pieces.filter((piece) => piece !== anchor)]
  const composition = ordered.map(({ category, kind, id }, slotIndex) => ({
    slotIndex,
    category,
    kind,
    itemId: id,
  }))
  return {
    source: 'style_piece',
    lookId: closetLookId(composition),
    weather: closetSavedWeather(weather),
    title,
    anchorGarmentId: anchor.id,
    anchorSnapshot: {
      garmentId: anchor.id,
      category: anchor.category,
      comfortRange: anchor.comfortRange,
    },
    composition,
    swaps: {},
  }
}
