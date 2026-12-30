// Learning path Step 134: Permissions, location, photos and links on a real phone screen.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-134-permissions-location-photos-and-links-on-a-real-phone-screen
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import sharp from 'sharp'
import { comparePortraitCutout, drawPicture, SAME_PICTURE } from './picture.mjs'

/** What the app does to a picture: a 3:4 crop, scaled, with the backdrop made transparent. */
async function cutOut(png, { left = 150, keepBackdrop = false } = {}) {
  const { data, info } = await sharp(png)
    .extract({ left, top: 0, width: 900, height: 1200 })
    .resize(768, 1024)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  if (!keepBackdrop)
    for (let at = 0; at < data.length; at += 4)
      if (data[at] > 220 && data[at + 1] > 220 && data[at + 2] > 220) data[at + 3] = 0
  return sharp(data, { raw: info }).png().toBuffer()
}

describe('the check that a saved image shows the known picture', () => {
  test('accepts the picture after a portrait crop and background removal', async () => {
    const image = await cutOut(await drawPicture())
    assert.equal(await comparePortraitCutout(image), SAME_PICTURE)
  })

  test('refuses another picture, another crop and a kept background', async () => {
    const other = await cutOut(await drawPicture({ other: true }))
    const shifted = await cutOut(await drawPicture(), { left: 0 })
    const backdrop = await cutOut(await drawPicture(), { keepBackdrop: true })
    for (const image of [other, shifted, backdrop])
      assert.match(await comparePortraitCutout(image), /% of the pixels differ$/)
  })

  test('refuses the same blocks on an image of another shape', async () => {
    const portrait = await cutOut(await drawPicture())
    const landscape = await sharp(portrait).resize(1024, 768, { fit: 'fill' }).toBuffer()
    assert.equal(await comparePortraitCutout(landscape), '1024x768 is no 3:4 portrait')
  })
})
