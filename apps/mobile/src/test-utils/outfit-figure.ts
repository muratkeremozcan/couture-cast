import { within } from '@testing-library/react'

export function figurePieceIds(figure: HTMLElement) {
  const prefix = 'outfit-figure-garment-'
  return within(figure)
    .getAllByTestId(/^outfit-figure-piece-/)
    .map((piece) => {
      if (!piece.id.startsWith(prefix))
        throw new Error('Figure piece is missing its garment ID')
      return piece.id.slice(prefix.length)
    })
}
