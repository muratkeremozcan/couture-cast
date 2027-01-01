// Learning path Step 142: Community post specs.
import sharp from 'sharp'
import { expect } from '@mobilewright/test'

// The detector fixture contains two 375px portraits at (130,330) and (573,330).
// The card center-crops the 1080x1350 source into a 936x900 slot at (72,240).
// Check both entire portraits independently of where the test tapped.
const portraits = [185, 569]
const cover = Buffer.from([56, 45, 67, 255])
async function pixels(image: Buffer) {
  const decoded = sharp(image).ensureAlpha().raw()
  const info = await decoded.metadata()
  expect([info.width, info.height, info.format]).toEqual([1080, 1350, 'png'])
  const data: unknown = await decoded.toBuffer()
  if (!Buffer.isBuffer(data)) throw new Error('Expected raw PNG pixels')
  expect(data.length).toBe(1080 * 1350 * 4)
  return (x: number, y: number, width = 1) => {
    const start = (y * 1080 + x) * 4
    return data.subarray(start, start + width * 4)
  }
}

export async function expectCoveredPortraits(original: Buffer, edited: Buffer) {
  const before = await pixels(original)
  const after = await pixels(edited)
  const solid = Buffer.alloc(325 * 4, cover)
  for (const left of portraits) {
    const colors = new Set<string>()
    for (let y = 391; y < 716; y++) {
      colors.add(before(left + 160, y).toString('hex'))
      if (!after(left, y, 325).equals(solid))
        throw new Error('Uncovered portrait at x=' + left + ', row ' + y)
    }
    expect(colors.size, 'The original contains a portrait at x=' + left).toBeGreaterThan(
      32
    )
  }
  for (const [x, y] of [
    [540, 200],
    [540, 500],
    [100, 600],
    [980, 600],
    [540, 920],
    [540, 1190],
  ] as const) {
    expect(after(x, y).equals(before(x, y)), 'Unchanged pixel at ' + x + ',' + y).toBe(
      true
    )
  }
}
