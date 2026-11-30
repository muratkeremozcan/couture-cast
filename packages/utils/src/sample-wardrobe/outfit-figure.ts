import { SAMPLE_CATALOG } from './catalog'
import type { TodaySlot } from './today-outfit'
import { SAMPLE_GARMENT_CATEGORIES, type SampleGarmentCategory } from './types'

export type OutfitFigurePiece = Pick<TodaySlot, 'itemId' | 'imageAccess'> & {
  category: SampleGarmentCategory | null
  art?: TodaySlot['art']
}

export const OUTFIT_FIGURE_WIDTH = 112
export const OUTFIT_FIGURE_HEIGHT = 168
export const OUTFIT_FIGURE_VIEWBOX = `0 0 ${OUTFIT_FIGURE_WIDTH} ${OUTFIT_FIGURE_HEIGHT}`
export const OUTFIT_FIGURE_FORM =
  'M56 7a10 11 0 1 0 0 22a10 11 0 1 0 0-22Z ' +
  'M51 31h10l3 4 13 4 11 34 3 21-7 2-6-19-5-14-2 20 ' +
  '4 30-4 38 4 5v5H59l-3-47-3 47H37v-5l4-5-4-38 4-30-2-20-5 14-6 19-7-2 3-21 11-34 13-4Z'

const positions = {
  bottom: { left: 26, top: 77, width: 60, height: 82, zIndex: 1 },
  top: { left: 20, top: 29, width: 72, height: 63, zIndex: 2 },
  dress: { left: 20, top: 28, width: 72, height: 100, zIndex: 3 },
  outerwear: { left: 41, top: 30, width: 68, height: 71, zIndex: 4 },
  shoes: { left: 28, top: 145, width: 56, height: 21, zIndex: 5 },
  accessory: { left: 7, top: 76, width: 34, height: 34, zIndex: 6 },
} satisfies Record<SampleGarmentCategory, object>

// The bottom frame was fitted to trousers (the waist begins at y=8 in the source).
// Short illustrations keep their painted height and move up to the same waist.
const bottomArtWaist = new Map([
  ['mini-skirt', 16],
  ['shorts', 10],
])

const catalogById = new Map(SAMPLE_CATALOG.garments.map(({ id, art }) => [id, art]))
const categoryByPlaceholder = new Map(
  SAMPLE_GARMENT_CATEGORIES.map((category) => [`default-${category}`, category])
)
const fallbackArt = { key: '', primary: '', secondary: '' }

/** Keep input indices for piece identity. The paint order follows how the pieces are worn. */
export function outfitFigureLayers(pieces: readonly OutfitFigurePiece[]) {
  const occurrences = new Map<SampleGarmentCategory, number>()
  return pieces.flatMap(({ itemId, category, imageAccess, art }, index) => {
    if (!category) return []
    const count = occurrences.get(category) ?? 0
    occurrences.set(category, count + 1)
    const position = positions[category]
    const resolvedArt = art ?? catalogById.get(itemId) ?? fallbackArt
    const artWaist =
      category === 'bottom' ? bottomArtWaist.get(resolvedArt.key) : undefined
    const waistOffset =
      artWaist === undefined ? 0 : ((artWaist - 8) / 64) * position.height
    const offset = Math.min(count, 3) * 3
    return [
      {
        index,
        itemId,
        category,
        imageAccess,
        art: resolvedArt,
        photoAlignTop: category === 'bottom',
        position: {
          ...position,
          left: Math.max(0, position.left - offset),
          top: position.top - waistOffset - offset,
        },
      },
    ]
  })
}

export function plannerOutfitFigurePieces(outfit: {
  garmentIds: readonly string[]
  displayGarments: readonly {
    id: string
    category: SampleGarmentCategory | null
    imageAccess?: TodaySlot['imageAccess']
  }[]
}): OutfitFigurePiece[] {
  const byId = new Map(outfit.displayGarments.map((piece) => [piece.id, piece]))
  return outfit.garmentIds.map((itemId) => {
    const piece = byId.get(itemId)
    const category = piece?.category ?? categoryByPlaceholder.get(itemId) ?? null
    return { itemId, category, imageAccess: piece?.imageAccess }
  })
}
