import sharp from 'sharp'

/**
 * The theme a picture of the app shows: light when half of its pixels or more are bright.
 * @param {Buffer | string} picture
 * @returns {Promise<'light' | 'dark'>}
 */
export async function themeOf(picture) {
  const pixels = await sharp(picture).greyscale().raw().toBuffer()
  return pixels.toSorted()[Math.floor(pixels.length / 2)] > 127 ? 'light' : 'dark'
}
