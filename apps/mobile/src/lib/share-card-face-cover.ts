import type { PreparedShareCard } from '@couture/api-client'
import type { ShareCardEncoderMetrics } from '../../modules/share-card-face-renderer'

export const SHARE_CARD_WIDTH = 1080
export const SHARE_CARD_HEIGHT = 1350
// Template 1 coordinates from the Community photo branch of ShareCardRenderer.
export const SHARE_CARD_PHOTO = { x: 72, y: 240, width: 936, height: 900 } as const
export const MAX_FACE_COVERS = 32

export type FaceCoverPoint = Readonly<{ x: number; y: number }>
export type FaceCover = Readonly<FaceCoverPoint & { width: number; height: number }>
export type RetainedFaceCovers = Readonly<{
  scope: string
  originalSha256: string
  covers: readonly FaceCover[]
}>
export type CoveredShareCard = Readonly<{
  originalSha256: string
  card: Readonly<PreparedShareCard>
  usedNativeEncoder?: boolean
  encoderMetrics?: ShareCardEncoderMetrics & { pngBytes: number }
}>

export function pointInSharePhoto({ x, y }: FaceCoverPoint): FaceCoverPoint {
  const photo = SHARE_CARD_PHOTO
  return {
    x: Math.max(photo.x, Math.min(photo.x + photo.width, x)),
    y: Math.max(photo.y, Math.min(photo.y + photo.height, y)),
  }
}

export function faceCoverBetween(a: FaceCoverPoint, b: FaceCoverPoint): FaceCover | null {
  if (a.x === b.x || a.y === b.y) return null
  const x = Math.floor(Math.min(a.x, b.x))
  const y = Math.floor(Math.min(a.y, b.y))
  const cover = {
    x,
    y,
    width: Math.ceil(Math.max(a.x, b.x)) - x,
    height: Math.ceil(Math.max(a.y, b.y)) - y,
  }
  return validFaceCover(cover) ? cover : null
}

export function validFaceCover({ x, y, width, height }: FaceCover) {
  const photo = SHARE_CARD_PHOTO
  return (
    [x, y, width, height].every(Number.isSafeInteger) &&
    x >= photo.x &&
    y >= photo.y &&
    width > 0 &&
    height > 0 &&
    x + width <= photo.x + photo.width &&
    y + height <= photo.y + photo.height
  )
}
