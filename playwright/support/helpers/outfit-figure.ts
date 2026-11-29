import type { Locator } from '@playwright/test'
import { expect } from '../fixtures/merged-fixtures'

export async function expectFigurePieces(figure: Locator, ids: readonly string[]) {
  await expect(figure).toBeVisible()
  await expect(figure.getByTestId(/^outfit-figure-piece-/)).toHaveCount(ids.length)
  for (const [index, id] of ids.entries()) {
    await expect(figure.getByTestId(`outfit-figure-piece-${index}`)).toHaveAttribute(
      'data-garment-id',
      id
    )
  }
}
