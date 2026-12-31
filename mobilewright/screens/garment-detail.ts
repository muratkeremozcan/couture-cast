import type { Screen } from '@mobilewright/core'
import { expect } from '@mobilewright/test'
import { openTab } from '../support/actions/navigation'

export const MATERIAL_LABELS = { cotton: 'Cotton', wool: 'Wool' } as const
export type Material = keyof typeof MATERIAL_LABELS

/** Opens the member's shoes from Closet and checks the detail screen. */
export async function openShoes(screen: Screen, shoesId: string, material: Material) {
  const id = (name: string) => screen.getByTestId(name)
  await openTab(screen, 'wardrobe')
  const card = id(`garment-open-${shoesId}`)
  // The pieces load after the screen, and a swipe at a piece that is not there yet moves the closet
  // under the tap.
  await expect(card).toHaveCount(1)
  await card.scrollIntoViewIfNeeded({ maxSwipes: 8 })
  await expect(card).toHaveText(/\bshoes\b/i)
  await card.tap()
  await expect(id('garment-detail')).toBeVisible()
  await expect(id('app-top-bar-back')).toBeVisible()
  await expect(id('garment-detail-photo')).toBeVisible()
  await expect(id('garment-detail-category')).toHaveText('Shoes')
  await expect(id('garment-detail-material')).toHaveText(MATERIAL_LABELS[material])
  await expect(id('style-piece-open')).toBeVisible()
}

/** On the detail screen: changes the material in the tag editor and saves. */
export async function changeMaterial(screen: Screen, material: Material) {
  const id = (name: string) => screen.getByTestId(name)
  await id('garment-edit-tags').tap()
  const option = id(`garment-tag-option-material-${material}`)
  await option.scrollIntoViewIfNeeded({ maxSwipes: 6 })
  await option.tap()
  await id('garment-tag-done').scrollIntoViewIfNeeded({ maxSwipes: 6 })
  await id('garment-tag-done').tap()
  await id('garment-detail-material').scrollIntoViewIfNeeded({
    direction: 'down',
    maxSwipes: 6,
  })
}
