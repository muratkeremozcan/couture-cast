// Learning path Step 118: GitHub Actions cache budget (CC-8.15 carry item 7).
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-118-github-actions-cache-budget
//
// The Expo Go 55 shell baselines paint the status bar black, so the light status bar the product
// draws (light, dark icons) is checked in the development client live font lane instead. These
// cases hold the check on synthetic screenshots: the product's bar passes; Expo Go's black bar,
// light icons on a light bar and a read with no status bar fail.
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import zlib from 'node:zlib'
import {
  DARK_PIXELS,
  decodePng,
  lightStatusBar,
  statusBarBounds,
} from './status-bar-appearance.mjs'

const WIDTH = 120
const HEIGHT = 60
const BAR = { left: 0, top: 0, right: WIDTH, bottom: 20 }

/** An encoder-side predictor written apart from the decoder's, so a wrong decoder cannot agree with it. */
function encoderPredictor(filter, left, up, upLeft) {
  if (filter === 1) return left
  if (filter === 2) return up
  if (filter === 3) return Math.floor((left + up) / 2)
  if (filter !== 4) return 0
  const estimate = left + up - upLeft
  const distances = [left, up, upLeft].map((value) => Math.abs(estimate - value))
  const nearest = Math.min(...distances)
  return [left, up, upLeft][distances.indexOf(nearest)]
}

/** A PNG chunk with its CRC. */
function chunk(type, body) {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(body.length)
  const typed = Buffer.concat([Buffer.from(type, 'latin1'), body])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(zlib.crc32(typed) >>> 0)
  return Buffer.concat([length, typed, crc])
}

/**
 * An RGBA PNG whose pixel at (x, y) is `paint(x, y)` as [r, g, b]. Rows cycle through filters
 * 0 to 4 (each as raw data the decoder must reverse), so every filter type is decoded.
 */
function png(paint) {
  const stride = WIDTH * 4
  const pixels = Buffer.alloc(stride * HEIGHT)
  for (let y = 0; y < HEIGHT; y += 1)
    for (let x = 0; x < WIDTH; x += 1) {
      const [r, g, b] = paint(x, y)
      pixels.set([r, g, b, 255], y * stride + x * 4)
    }
  const rows = []
  for (let y = 0; y < HEIGHT; y += 1) {
    const filter = y % 5
    const line = Buffer.alloc(stride)
    for (let x = 0; x < stride; x += 1) {
      const value = pixels[y * stride + x]
      const left = x >= 4 ? pixels[y * stride + x - 4] : 0
      const up = y > 0 ? pixels[(y - 1) * stride + x] : 0
      const upLeft = y > 0 && x >= 4 ? pixels[(y - 1) * stride + x - 4] : 0
      const predictor = encoderPredictor(filter, left, up, upLeft)
      line[x] = (value - predictor) & 0xff
    }
    rows.push(Buffer.from([filter]), line)
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(WIDTH, 0)
  header.writeUInt32BE(HEIGHT, 4)
  header.set([8, 6, 0, 0, 0], 8)
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

const WHITE = [250, 250, 250]
const BLACK = [0, 0, 0]
const INK = [30, 30, 30]
// An "icon" block: 30 x 8 pixels (240) in the bar, like the clock.
const icon = (x, y) => x >= 10 && x < 40 && y >= 6 && y < 14
const appBody = [245, 240, 235]

describe('the light status bar check', () => {
  test('decodes every PNG filter type to the pixels painted', () => {
    const image = decodePng(png((x, y) => [x * 2, y * 4, (x + y) % 256]))
    assert.equal(image.width, WIDTH)
    for (const [x, y] of [
      [0, 0],
      [7, 1],
      [119, 2],
      [33, 3],
      [64, 4],
      [100, 59],
    ]) {
      const at = (y * WIDTH + x) * 4
      assert.deepEqual(
        [...image.pixels.subarray(at, at + 3)],
        [x * 2, y * 4, (x + y) % 256]
      )
    }
  })

  test('the product bar, light with dark icons, passes', () => {
    const shot = png((x, y) => (y < 20 ? (icon(x, y) ? INK : WHITE) : appBody))
    assert.equal(lightStatusBar(shot, BAR).light, true)
  })

  test("Expo Go 55's black bar fails as a dark background", () => {
    const shot = png((x, y) => (y < 20 ? (icon(x, y) ? WHITE : BLACK) : appBody))
    assert.equal(lightStatusBar(shot, BAR).reason, 'status_bar_background_not_light')
  })

  test('light icons on a light bar fail as icons that are not dark', () => {
    const shot = png((x, y) =>
      y < 20 ? (icon(x, y) ? [230, 230, 230] : WHITE) : appBody
    )
    const result = lightStatusBar(shot, BAR)
    assert.equal(result.reason, 'status_bar_icons_not_dark')
    assert.ok(result.darkPixels < DARK_PIXELS)
  })

  test('dark app content below the bar does not count as icons', () => {
    const shot = png((x, y) => (y < 20 ? WHITE : INK))
    assert.equal(lightStatusBar(shot, BAR).reason, 'status_bar_icons_not_dark')
  })

  test('a read with no status bar fails closed', () => {
    const shot = png(() => WHITE)
    assert.deepEqual(lightStatusBar(shot, null), {
      light: false,
      reason: 'status_bar_not_found',
    })
  })

  test('finds the status bar bounds in a Maestro hierarchy, parsed or as text', () => {
    const tree = {
      attributes: { 'resource-id': '', bounds: '[0,0][1080,2400]' },
      children: [
        {
          attributes: {},
          children: [
            {
              attributes: {
                'resource-id': 'com.android.systemui:id/status_bar',
                bounds: '[0,0][1080,128]',
              },
            },
          ],
        },
      ],
    }
    const expected = { left: 0, top: 0, right: 1080, bottom: 128 }
    assert.deepEqual(statusBarBounds(tree), expected)
    assert.deepEqual(statusBarBounds(`noise ${JSON.stringify(tree)}`), expected)
    assert.equal(statusBarBounds({ attributes: {}, children: [] }), null)
    assert.equal(statusBarBounds('not json'), null)
  })

  test('refuses a PNG it cannot read', () => {
    assert.throws(
      () => decodePng(Buffer.from('nope')),
      /status_bar_png_unsupported:signature/
    )
  })
})
