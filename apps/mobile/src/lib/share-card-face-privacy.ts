import {
  abortError,
  decodeShareCardBase64,
  validateShareCardPng,
  type PreparedShareCard,
} from '@couture/api-client'
import { SHARE_CARD_MAX_BYTES } from '@couture/api-client/contracts/http'
import { SHARE_CARD_FACE_COVER_COLOR } from '@couture/utils'
import { Buffer } from 'buffer'
import {
  shareCardFaceRenderer,
  type ShareCardEncoderMetrics,
  type ShareCardFaceRenderer,
} from '../../modules/share-card-face-renderer'
import {
  consumeShareCardEncoderFailureFixture,
  shareCardFixtureEvidenceEnabled,
} from './share-card-native-fixture'
import { sha256Hex } from './share-card-digest'
import {
  MAX_FACE_COVERS,
  SHARE_CARD_HEIGHT,
  SHARE_CARD_WIDTH,
  validFaceCover,
  type CoveredShareCard,
  type FaceCover,
} from './share-card-face-cover'

const coverColor = parseInt(SHARE_CARD_FACE_COVER_COLOR.slice(1), 16)
const [red, green, blue] = [coverColor >>> 16, (coverColor >>> 8) & 255, coverColor & 255]

function requireCurrent(signal: AbortSignal) {
  if (signal.aborted) throw abortError('Face cover preview cancelled')
}

function yieldToComposer(signal: AbortSignal) {
  return new Promise<void>((resolve) => setTimeout(resolve, 0)).then(() =>
    requireCurrent(signal)
  )
}

// ImageIO and Bitmap can supply metadata chunks. Assemble the actual preview bytes from
// the structural RGB chunks only, retaining their original framing and CRCs.
function stripPlatformPngMetadata(base64: string) {
  const limit = SHARE_CARD_MAX_BYTES + 16 * 1024
  if (base64.length > 4 * Math.ceil(limit / 3)) throw new Error('render')
  const bytes = Buffer.from(base64, 'base64')
  if (bytes.length < 33 || bytes.length > limit) throw new Error('render')
  const chunks = [bytes.subarray(0, 8)]
  let offset = 8
  while (offset < bytes.length) {
    if (offset + 12 > bytes.length) throw new Error('render')
    const end = offset + 12 + bytes.readUInt32BE(offset)
    if (end > bytes.length) throw new Error('render')
    const name = bytes.toString('ascii', offset + 4, offset + 8)
    if (name === 'IHDR' || name === 'IDAT' || name === 'IEND')
      chunks.push(bytes.subarray(offset, end))
    else if (!/^[a-z][A-Za-z]{3}$/.test(name)) throw new Error('render')
    offset = end
  }
  return Buffer.concat(chunks)
}

async function renderWithPngJs(
  original: Readonly<PreparedShareCard>,
  covers: readonly FaceCover[],
  signal: AbortSignal
) {
  const { PNG } = await import('pngjs/browser')
  await yieldToComposer(signal)
  const input = decodeShareCardBase64(original.pngBase64)
  const { width, height, data } = PNG.sync.read(
    Buffer.from(input.buffer, input.byteOffset, input.byteLength)
  )
  if (width !== SHARE_CARD_WIDTH || height !== SHARE_CARD_HEIGHT)
    throw new Error('render')
  for (const cover of covers) {
    for (let y = cover.y; y < cover.y + cover.height; y++) {
      const end = (y * width + cover.x + cover.width) * 4
      for (let offset = (y * width + cover.x) * 4; offset < end; offset += 4) {
        data[offset] = red
        data[offset + 1] = green
        data[offset + 2] = blue
        data[offset + 3] = 255
      }
    }
  }

  await yieldToComposer(signal)
  return PNG.sync.write({ width, height, data }, { colorType: 2, deflateLevel: 1 })
}

async function renderWithNative(
  native: ShareCardFaceRenderer,
  original: Readonly<PreparedShareCard>,
  covers: readonly FaceCover[]
) {
  const rectangles = covers.flatMap(({ x, y, width, height }) => [x, y, width, height])
  // No ternary branch builds an object around an await here: Hermes on SDK 56 evaluates
  // `c ? x : { a: await y, b }` to the value of b, so the covered preview read undefined in
  // Expo Go (PR 351, face cover flow). scripts/lib/hermes-await-object-checks.mjs guards it.
  if (shareCardFixtureEvidenceEnabled() && native.renderWithMetrics) {
    const result = await native.renderWithMetrics(
      original.pngBase64,
      rectangles,
      coverColor
    )
    return { png: stripPlatformPngMetadata(result.pngBase64), metrics: result.metrics }
  }
  const pngBase64 = await native.render(original.pngBase64, rectangles, coverColor)
  return { png: stripPlatformPngMetadata(pngBase64), metrics: undefined }
}

export async function coverShareCardFaces(
  original: Readonly<PreparedShareCard>,
  covers: readonly FaceCover[],
  signal: AbortSignal
): Promise<CoveredShareCard> {
  if (
    original.templateVersion !== 1 ||
    original.width !== SHARE_CARD_WIDTH ||
    original.height !== SHARE_CARD_HEIGHT ||
    !covers.length ||
    covers.length > MAX_FACE_COVERS ||
    !covers.every(validFaceCover)
  )
    throw new Error('render')

  requireCurrent(signal)
  if (consumeShareCardEncoderFailureFixture()) throw new Error('render')
  const native = shareCardFaceRenderer()
  let png: Buffer
  let metrics: ShareCardEncoderMetrics | undefined
  if (native) {
    const rendered = await renderWithNative(native, original, covers)
    png = rendered.png
    metrics = rendered.metrics
  } else png = await renderWithPngJs(original, covers, signal)
  requireCurrent(signal)
  validateShareCardPng(png)
  const sha256 = await sha256Hex(Uint8Array.from(png))
  requireCurrent(signal)
  const card = Object.freeze({ ...original, pngBase64: png.toString('base64'), sha256 })
  return Object.freeze({
    originalSha256: original.sha256,
    card,
    usedNativeEncoder: native !== null,
    encoderMetrics: metrics && { ...metrics, pngBytes: png.byteLength },
  })
}
