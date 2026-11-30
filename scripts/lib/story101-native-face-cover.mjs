// Learning path Step 101: Cover faces in the native Community Share card.
export const NATIVE_COVER_FLOW = 'maestro/story68/cover-community-faces.yaml'
const COLOR = Buffer.from([56, 45, 67, 255])

// prepare.mjs draws the faces in a 936 × 900 slot at card offset (72, 240).
const faces = [300, 780].map((x) => [
  [x - 25, 406],
  [x + 25, 406],
  [x, 424],
  [x, 447],
])

async function readPixels(input) {
  const { default: sharp } = await import('sharp')
  const { data, info } = await sharp(input)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  if (info.width !== 1080 || info.height !== 1350 || info.channels !== 4)
    throw new Error('face_cover_dimensions_mismatch')
  return (x, y) => {
    const offset = (y * info.width + x) * 4
    return data.subarray(offset, offset + 4)
  }
}

function assertLandmarks(redacted) {
  if (!faces.flat().every(([x, y]) => redacted(x, y).equals(COLOR)))
    throw new Error('synthetic_face_landmarks_visible')
}

export async function assertNativeFaceCoverLandmarks(edited) {
  assertLandmarks(await readPixels(edited))
}

/** Compare the real OS resources after the two percentage-based covers. */
export async function assertNativeFaceCoverPixels(original, edited) {
  const [base, redacted] = await Promise.all([readPixels(original), readPixels(edited)])
  assertLandmarks(redacted)
  for (const landmarks of faces) {
    const distinctOriginals = new Set(
      landmarks.map(([x, y]) => base(x, y).toString('hex'))
    )
    if (distinctOriginals.size < 3) throw new Error('synthetic_face_landmarks_missing')
  }
  for (const [x, y] of [
    [155, 424],
    [460, 424],
    [600, 424],
    [936, 424],
    [300, 310],
    [780, 565],
    [540, 200],
    [540, 1190],
  ]) {
    if (!redacted(x, y).equals(base(x, y)))
      throw new Error('face_cover_overwrote_outside_pixels')
  }
}

/** Validate measured encoder samples before accepting the existing matrix case. */
export function nativeFaceEncoderMetrics(hierarchy) {
  const match = hierarchy.match(
    /share-card-native-encoder-metrics-(\d+)-(\d+)-(\d+)-(\d+)/
  )
  if (!match) throw new Error('native_face_encoder_metrics_required')
  const [elapsedMs, beforeKiB, peakKiB, pngBytes] = match.slice(1).map(Number)
  const peakDeltaKiB = peakKiB - beforeKiB
  if (
    elapsedMs > 5_000 ||
    beforeKiB < 1 ||
    !Number.isSafeInteger(peakKiB) ||
    peakDeltaKiB < 0 ||
    peakDeltaKiB > 64 * 1024 ||
    pngBytes < 1 ||
    pngBytes > 3 * 1024 * 1024
  )
    throw new Error('native_face_encoder_outside_budget')
  return { elapsedMs, beforeKiB, peakKiB, peakDeltaKiB, pngBytes }
}
