// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-95-see-an-outfit-on-a-figure
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-102-find-display-preferences-and-read-today-weather
import { expect, it } from 'vitest'
import { SAMPLE_CATALOG } from './catalog'
import { outfitFigureLayers, plannerOutfitFigurePieces } from './outfit-figure'

const imageAccess = {
  url: 'https://photos.example.test/owned-coat.png',
  expiresAt: '2099-01-01T00:00:00.000Z',
  cutout: true,
} as const

it('keeps selected indices while resolving paint order and garment art', () => {
  const top = SAMPLE_CATALOG.garments.find(({ id }) => id === 'sample:g:cotton-tee')!
  const coatArt = { ...top.art, key: 'fixture-coat-art' }
  const layers = outfitFigureLayers([
    { itemId: 'owned-coat', category: 'outerwear', imageAccess, art: coatArt },
    { itemId: 'unplaced-piece', category: null },
    { itemId: top.id, category: 'top' },
    { itemId: 'dress-without-art', category: 'dress' },
  ])

  expect(layers).toMatchObject([
    { itemId: 'owned-coat', index: 0, imageAccess, art: coatArt },
    { itemId: top.id, index: 2, art: top.art },
    { itemId: 'dress-without-art', index: 3, art: { key: '' } },
  ])
  const [coat, shirt, dress] = layers
  expect(coat!.position.zIndex).toBeGreaterThan(dress!.position.zIndex)
  expect(dress!.position.zIndex).toBeGreaterThan(shirt!.position.zIndex)
})

it('offsets repeated accessories within their layer and caps the displacement', () => {
  const positions = outfitFigureLayers(
    Array.from({ length: 5 }, (_, index) => ({
      itemId: `accessory-${index}`,
      category: 'accessory',
    }))
  ).map(({ position }) => position)

  const [first, second, , lastOffset, capped] = positions
  expect(positions).toHaveLength(5)
  expect(second!.left).toBeLessThan(first!.left)
  expect(second!.top).toBeLessThan(first!.top)
  expect(lastOffset!.left).toBeGreaterThanOrEqual(0)
  expect(capped).toEqual(lastOffset)
})

it('maps only the selected Plan garment IDs and preserves their order', () => {
  const pieces = plannerOutfitFigurePieces({
    garmentIds: ['owned-coat', 'default-shoes', 'unknown-category', 'missing-display'],
    displayGarments: [
      { id: 'unknown-category', category: null },
      { id: 'unselected-top', category: 'top' },
      { id: 'owned-coat', category: 'outerwear', imageAccess },
    ],
  })

  expect(pieces).toEqual([
    { itemId: 'owned-coat', category: 'outerwear', imageAccess },
    { itemId: 'default-shoes', category: 'shoes', imageAccess: undefined },
    { itemId: 'unknown-category', category: null, imageAccess: undefined },
    { itemId: 'missing-display', category: null, imageAccess: undefined },
  ])
})

it('aligns short bottom artwork at the trouser waist without stretching its painted height', () => {
  const ids = ['dark-jeans', 'mini-skirt', 'tailored-shorts', 'maxi-skirt']
  const layers = ids.map(
    (id) => outfitFigureLayers([{ itemId: `sample:g:${id}`, category: 'bottom' }])[0]!
  )
  const [jeans, skirt, shorts, longSkirt] = layers
  const waist = (top: number, sourceY: number, height: number) =>
    top + (sourceY * height) / 64
  expect(waist(skirt!.position.top, 16, skirt!.position.height)).toEqual(
    waist(jeans!.position.top, 8, jeans!.position.height)
  )
  expect(waist(shorts!.position.top, 10, shorts!.position.height)).toEqual(
    waist(jeans!.position.top, 8, jeans!.position.height)
  )
  expect(skirt!.position.height).toBe(jeans!.position.height)
  expect(shorts!.position.height).toBe(jeans!.position.height)
  expect(longSkirt!.position).toEqual(jeans!.position)
  expect(
    outfitFigureLayers([
      { itemId: 'custom-bottom', category: 'bottom', imageAccess },
      { itemId: 'custom-dress', category: 'dress', imageAccess },
    ]).map((layer) => layer.photoAlignTop)
  ).toEqual([true, false])
})
