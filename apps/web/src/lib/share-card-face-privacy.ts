import { validateShareCardPng } from '@couture/api-client'
import { SHARE_CARD_FACE_COVER_COLOR } from '@couture/utils'
import { detectShareCardFacesInWorker } from './share-card-face-detector'

export type FaceCover = { x: number; y: number; width: number; height: number }
export type FaceCoverPoint = Pick<FaceCover, 'x' | 'y'>
export type CoveredShareCard = { blob: Blob; sha256: string }

const cardWidth = 1080
const cardHeight = 1350
// Version 1 Community card photo bounds, in the server renderer's full-card pixels.
export const SHARE_CARD_PHOTO = { x: 72, y: 240, width: 936, height: 900 } as const
export const FACE_COVER_COLOR = SHARE_CARD_FACE_COVER_COLOR

export function clampFaceCoverPoint(point: FaceCoverPoint): FaceCoverPoint {
  const photo = SHARE_CARD_PHOTO
  return {
    x: Math.max(photo.x, Math.min(photo.x + photo.width, point.x)),
    y: Math.max(photo.y, Math.min(photo.y + photo.height, point.y)),
  }
}

export function faceCoverBetween(a: FaceCoverPoint, b: FaceCoverPoint): FaceCover | null {
  const first = clampFaceCoverPoint(a)
  const second = clampFaceCoverPoint(b)
  const x = Math.floor(Math.min(first.x, second.x))
  const y = Math.floor(Math.min(first.y, second.y))
  const width = Math.ceil(Math.max(first.x, second.x)) - x
  const height = Math.ceil(Math.max(first.y, second.y)) - y
  return first.x !== second.x && first.y !== second.y && width > 0 && height > 0
    ? { x, y, width, height }
    : null
}

/** Detectors receive the decoded card and return regions in full-card pixels. */
export interface ShareCardFaceDetector {
  detect(image: HTMLImageElement, signal: AbortSignal): Promise<readonly FaceCover[]>
}

export const browserShareCardFaceDetector: ShareCardFaceDetector = {
  async detect(image, signal) {
    signal.throwIfAborted()
    try {
      const BrowserDetector = (
        window as Window & {
          FaceDetector?: new () => {
            detect(
              source: HTMLImageElement
            ): Promise<readonly { boundingBox: FaceCover }[]>
          }
        }
      ).FaceDetector
      if (typeof BrowserDetector === 'function') {
        const faces = await new BrowserDetector().detect(image)
        signal.throwIfAborted()
        return faces.map(({ boundingBox }) => boundingBox)
      }
    } catch {
      // A browser may expose FaceDetector without a working platform backend.
      signal.throwIfAborted()
    }
    return detectShareCardFacesInWorker(image, SHARE_CARD_PHOTO, signal)
  },
}

export function suggestedFaceCovers(regions: readonly FaceCover[]): FaceCover[] {
  return regions.flatMap(({ x, y, width, height }) => {
    if (![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0)
      return []
    const cover = faceCoverBetween({ x, y }, { x: x + width, y: y + height })
    return cover ? [cover] : []
  })
}

const pngSignature = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])
const crcTable = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index
  for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0)
  return value
})

function pngChunk(name: string, data: Uint8Array) {
  const chunk = new Uint8Array(data.length + 12)
  const view = new DataView(chunk.buffer)
  view.setUint32(0, data.length)
  chunk.set(new TextEncoder().encode(name), 4)
  chunk.set(data, 8)
  let crc = 0xffffffff
  for (const byte of chunk.subarray(4, chunk.length - 4))
    crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255]!
  view.setUint32(chunk.length - 4, crc ^ 0xffffffff)
  return chunk
}

const filterCost = (value: number) => Math.min(value, 256 - value)

/** Writes RGB scanlines using the lowest-cost PNG None, Sub or Up filter per row. */
function rgbScanlines(rgba: Uint8ClampedArray) {
  const rowBytes = cardWidth * 3
  const scanlines = new Uint8Array((rowBytes + 1) * cardHeight)
  const raw = new Uint8Array(rowBytes)
  const sub = new Uint8Array(rowBytes)
  const up = new Uint8Array(rowBytes)
  const previous = new Uint8Array(rowBytes)
  for (let y = 0; y < cardHeight; y++) {
    let rawCost = 0
    let subCost = 0
    let upCost = 0
    for (let i = 0; i < rowBytes; i++) {
      const value = rgba[(y * cardWidth + Math.floor(i / 3)) * 4 + (i % 3)]!
      raw[i] = value
      sub[i] = value - (raw[i - 3] ?? 0)
      up[i] = value - previous[i]!
      rawCost += filterCost(value)
      subCost += filterCost(sub[i]!)
      upCost += filterCost(up[i]!)
    }
    const offset = y * (rowBytes + 1)
    const filter = rawCost <= Math.min(subCost, upCost) ? 0 : subCost <= upCost ? 1 : 2
    scanlines[offset] = filter
    scanlines.set(filter === 0 ? raw : filter === 1 ? sub : up, offset + 1)
    previous.set(raw)
  }
  return scanlines
}

async function encodeRgbPng(rgba: Uint8ClampedArray, signal: AbortSignal) {
  const header = new Uint8Array(13)
  const view = new DataView(header.buffer)
  view.setUint32(0, cardWidth)
  view.setUint32(4, cardHeight)
  header.set([8, 2], 8) // Eight bits per channel, RGB, non-interlaced.
  const compressor = new CompressionStream('deflate')
  const stream = new Blob([rgbScanlines(rgba)])
    .stream()
    .pipeThrough(compressor, { signal })
  const compressed = new Uint8Array(await new Response(stream).arrayBuffer())
  const parts = [
    pngSignature,
    pngChunk('IHDR', header),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', new Uint8Array()),
  ]
  const bytes = new Uint8Array(parts.reduce((length, part) => length + part.length, 0))
  let offset = 0
  for (const part of parts) {
    bytes.set(part, offset)
    offset += part.length
  }
  validateShareCardPng(bytes)
  return bytes
}

/** Composites covers into opaque pixels and discards the canvas after reading the RGB. */
export async function coverShareCardFaces(
  image: HTMLImageElement,
  regions: readonly FaceCover[],
  signal: AbortSignal
): Promise<CoveredShareCard> {
  signal.throwIfAborted()
  const covers = suggestedFaceCovers(regions)
  if (
    image.naturalWidth !== cardWidth ||
    image.naturalHeight !== cardHeight ||
    !covers.length
  )
    throw new Error('invalid_face_cover')
  const canvas = document.createElement('canvas')
  canvas.width = cardWidth
  canvas.height = cardHeight
  const context = canvas.getContext('2d', { alpha: false })
  if (!context) throw new Error('invalid_face_cover')
  context.drawImage(image, 0, 0)
  context.fillStyle = FACE_COVER_COLOR
  for (const { x, y, width, height } of covers) context.fillRect(x, y, width, height)
  const { data } = context.getImageData(0, 0, cardWidth, cardHeight)
  canvas.width = 0
  canvas.height = 0

  const bytes = await encodeRgbPng(data, signal)
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  const sha256 = Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0')
  ).join('')
  return { blob: new Blob([bytes], { type: 'image/png' }), sha256 }
}
