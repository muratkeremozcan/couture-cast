// The known picture a test puts in the phone's photo library, and the check that an image the app
// made from it still shows the same picture.
import sharp from 'sharp'

const SIZE = 1200
const BACKDROP = [240, 240, 236]
/** The garment fills these bounds of the square picture, in three columns and four rows. */
const GARMENT = { left: 300, right: 900, top: 200, bottom: 1000 }
/** One strong colour per block, so a crop, a turn or another picture moves some of them. */
const BLOCKS = [
  [176, 32, 48],
  [32, 72, 168],
  [24, 112, 72],
  [120, 40, 136],
  [200, 96, 16],
  [16, 104, 128],
  [88, 24, 24],
  [40, 40, 112],
  [152, 120, 24],
  [16, 72, 40],
  [184, 24, 112],
  [64, 64, 64],
]

/**
 * How far a channel may move. Scaling keeps a flat block as it is, and the app saves a cleaned
 * picture as PNG, which loses nothing.
 */
const TOLERANCE = 8
/**
 * The part of the pixels that scaling may blend, all along the edges of the blocks. The known
 * picture stays near one percent, and one swapped pair of blocks passes seven.
 */
const MAX_BLENDED = 0.02

export const SAME_PICTURE = 'the same picture'

/** The colour of the known picture at a place in it. `null` is the backdrop. */
function colourAt(blocks, x, y) {
  const { left, right, top, bottom } = GARMENT
  if (x < left || x >= right || y < top || y >= bottom) return null
  const column = Math.floor(((x - left) / (right - left)) * 3)
  const row = Math.floor(((y - top) / (bottom - top)) * 4)
  return blocks[row * 3 + column]
}

/**
 * A PNG of the known picture, or of another one with the same colours in other places.
 * @param {{ other?: boolean }} [options]
 * @returns {Promise<Buffer>}
 */
export async function drawPicture({ other = false } = {}) {
  const blocks = other ? BLOCKS.toReversed() : BLOCKS
  const data = Buffer.alloc(SIZE * SIZE * 3)
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++)
      data.set(colourAt(blocks, x, y) ?? BACKDROP, (y * SIZE + x) * 3)
  return sharp(data, { raw: { width: SIZE, height: SIZE, channels: 3 } })
    .png()
    .toBuffer()
}

/**
 * Compares an image with the known picture after the app's own steps: the 3:4 crop of its middle,
 * scaled to fit, with the backdrop made transparent. Reads every pixel. Returns `SAME_PICTURE`, or
 * what differs.
 * @param {Buffer} bytes
 */
export async function comparePortraitCutout(bytes) {
  const { data, info } = await sharp(bytes)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  const { width, height } = info
  if (width * 4 !== height * 3) return `${width}x${height} is no 3:4 portrait`
  const cropLeft = (SIZE - (SIZE * 3) / 4) / 2
  let wrong = 0
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const at = (y * width + x) * 4
      const expected = colourAt(
        BLOCKS,
        cropLeft + ((x + 0.5) / width) * ((SIZE * 3) / 4),
        ((y + 0.5) / height) * SIZE
      )
      const same = expected
        ? data[at + 3] === 255 &&
          expected.every((value, i) => Math.abs(value - data[at + i]) <= TOLERANCE)
        : data[at + 3] === 0
      if (!same) wrong++
    }
  const wrongShare = wrong / (width * height)
  return wrongShare <= MAX_BLENDED
    ? SAME_PICTURE
    : `${(wrongShare * 100).toFixed(1)}% of the pixels differ`
}
