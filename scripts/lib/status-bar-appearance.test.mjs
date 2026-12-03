// Learning path Step 118: GitHub Actions cache budget (CC-8.15 carry item 7).
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-118-github-actions-cache-budget
// Learning path Step 121: Expo SDK 57 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-121-expo-sdk-57-upgrade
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

describe('API 36 stock status-bar tint', () => {
  const appId = 'com.couturecast.story68'
  const app = `${appId}/${appId}.MainActivity`
  const launcher = 'com.google.android.apps.nexuslauncher/.NexusLauncherActivity'
  const bit = 'LIGHT_STATUS_BARS'
  const exactWhite = [255, 255, 255]
  const stockInk = [102, 102, 102]
  const tint = (ink, background = () => exactWhite, glyph = icon) =>
    png((x, y) => (y < BAR.bottom ? (glyph(x, y) ? ink : background(x)) : appBody))
  const dialogFocus = `456def u0 ${app}`
  const dump = ({
    focus = `123abc u0 ${app}`,
    activityAppearance = bit,
    dialogAppearance = bit,
    dialogOwner = appId,
    dialogType = 'APPLICATION',
  } = {}) =>
    `WINDOW MANAGER
  mCurrentFocus=Window{${focus}}
  Window #1 Window{123abc u0 ${app}}:
    mOwnerUid=10213 showForAllUsers=false package=${appId} appop=NONE
    mAttrs={(0,0)(fillxfill) ty=BASE_APPLICATION
      apr=${activityAppearance}
      bhv=SHOW_TRANSIENT_BARS_BY_SWIPE}
  Window #2 Window{456def u0 ${app}}:
    mOwnerUid=10213 showForAllUsers=false package=${dialogOwner} appop=NONE
    mAttrs={(0,0)(fillxfill) ty=${dialogType}
      apr=${dialogAppearance}}
  Window #3 Window{789abc u0 ${launcher}}:
    mOwnerUid=10123 showForAllUsers=false package=com.google.android.apps.nexuslauncher appop=NONE
    mAttrs={(0,0)(fillxfill) ty=BASE_APPLICATION
      apr=${bit}}`
  const native = {
    androidApi: 36,
    appId,
    readWindow: () => ({ before: dump(), after: dump() }),
  }

  test('stock #666 on white needs API 36 and matching focused Activity evidence', () => {
    const shot = tint(stockInk)
    const strict = lightStatusBar(shot, BAR)
    assert.equal(strict.reason, 'status_bar_icons_not_dark')
    assert.equal(strict.darkPixels, 0)
    assert.deepEqual(lightStatusBar(shot, BAR, { ...native, androidApi: 32 }), strict)

    const result = lightStatusBar(shot, BAR, native)
    assert.equal(result.light, true)
    assert.equal(result.lightShare, strict.lightShare)
    assert.equal(result.darkPixels, strict.darkPixels)
    assert.equal(result.fallback.androidApi, 36)
    assert.equal(result.fallback.focusedWindowId, '123abc')
    assert.equal(result.fallback.windowType, 'activity')
    assert.equal(result.fallback.lightStatusBars, true)
    assert.equal(result.fallback.windowSnapshots, 2)
    assert.ok(result.fallback.contrastPixels >= DARK_PIXELS)
    assert.ok(result.fallback.minimumContrast >= 4.5)
    assert.ok(result.fallback.backgroundLuminance > 0.9)
  })

  test('the original strict path passes without invoking the window reader', () => {
    const shot = tint(INK)
    assert.deepEqual(
      lightStatusBar(shot, BAR, {
        ...native,
        readWindow() {
          assert.fail('the strict path must not read native fallback evidence')
        },
      }),
      lightStatusBar(shot, BAR)
    )
  })

  test('rejects launcher focus, focused Dialog, and a missing Activity bit', () => {
    const shot = tint(stockInk)
    const strict = lightStatusBar(shot, BAR)
    for (const window of [
      dump({ focus: `789abc u0 ${launcher}` }),
      dump({ focus: dialogFocus }),
      dump({ activityAppearance: 'LIGHT_NAVIGATION_BARS' }),
      dump().replace(
        `package=${appId} appop=NONE`,
        'package=org.example.other appop=NONE'
      ),
      '',
    ]) {
      assert.equal(
        lightStatusBar(shot, BAR, {
          ...native,
          readWindow: () => ({ before: window, after: window }),
        }).light,
        strict.light
      )
    }
  })

  test('requires the same native Activity and appearance on both sides of the screenshot', () => {
    const shot = tint(stockInk)
    const changedId = dump().replaceAll('123abc', 'abcd123')
    const missingBit = dump({ activityAppearance: 'LIGHT_NAVIGATION_BARS' })
    for (const [before, after] of [
      [dump(), changedId],
      [dump(), missingBit],
      [missingBit, dump()],
      [dump(), null],
      [null, dump()],
    ]) {
      const result = lightStatusBar(shot, BAR, {
        ...native,
        readWindow: () => ({ before, after }),
      })
      assert.equal(result.reason, 'status_bar_icons_not_dark')
    }
  })

  test('the Composer accepts its own focused Dialog and appearance in both snapshots', () => {
    const shot = tint(stockInk)
    const dialog = dump({
      focus: dialogFocus,
      activityAppearance: 'LIGHT_NAVIGATION_BARS',
    })
    const evidence = { ...native, readWindow: () => ({ before: dialog, after: dialog }) }
    const result = lightStatusBar(shot, BAR, { ...evidence, screen: 'composer' })
    assert.equal(result.light, true)
    assert.equal(result.fallback.focusedWindowId, '456def')
    assert.equal(result.fallback.windowType, 'dialog')
    assert.equal(result.fallback.windowSnapshots, 2)
    assert.equal(
      lightStatusBar(shot, BAR, { ...evidence, screen: 'settings' }).light,
      false
    )
    assert.equal(
      lightStatusBar(shot, BAR, { ...evidence, screen: 'composer', androidApi: 32 })
        .light,
      false
    )
  })

  test('the Composer rejects wrong ownership, window type, identity, or Dialog appearance', () => {
    const shot = tint(stockInk)
    const dialog = dump({ focus: dialogFocus })
    for (const [label, invalid] of [
      ['backing Activity', dump()],
      ['launcher', dump({ focus: `789abc u0 ${launcher}` })],
      [
        'foreign owner with the expected component',
        dump({ focus: dialogFocus, dialogOwner: `${appId}.other` }),
      ],
      [
        'other window type',
        dump({ focus: dialogFocus, dialogType: 'APPLICATION_OVERLAY' }),
      ],
      ['changed Dialog', dialog.replaceAll('456def', '456abc')],
      [
        'Dialog loses the bit while Activity retains it',
        dump({ focus: dialogFocus, dialogAppearance: 'LIGHT_NAVIGATION_BARS' }),
      ],
    ]) {
      for (const [before, after] of [
        [dialog, invalid],
        [invalid, dialog],
      ]) {
        const result = lightStatusBar(shot, BAR, {
          ...native,
          screen: 'composer',
          readWindow: () => ({ before, after }),
        })
        assert.equal(result.reason, 'status_bar_icons_not_dark', label)
      }
    }
  })

  test('rejects pale, low-contrast, or insufficient icon pixels even with a valid Activity bit', () => {
    for (const [name, shot] of [
      ['pale glyphs', tint([230, 230, 230])],
      ['uniform low contrast', tint(stockInk, () => [218, 218, 218])],
      [
        'locally low contrast',
        tint(stockInk, (x) => (x < 50 ? [218, 218, 218] : exactWhite)),
      ],
      [
        'too few glyph pixels',
        tint(
          stockInk,
          () => exactWhite,
          (x, y) => x < 8 && y < 8
        ),
      ],
    ]) {
      const result = lightStatusBar(shot, BAR, native)
      assert.equal(result.light, false, name)
      assert.equal(result.reason, 'status_bar_icons_not_dark', name)
    }
  })

  test('rejects a flat local backing below the cutoff despite a passing global light share', () => {
    const shot = tint(stockInk, (x) => (x < 42 ? [216, 216, 216] : exactWhite))
    const strict = lightStatusBar(shot, BAR)
    assert.equal(strict.reason, 'status_bar_icons_not_dark')
    assert.ok(strict.lightShare > 0.6)
    assert.deepEqual(lightStatusBar(shot, BAR, native), strict)
  })

  test('rejects a low-contrast gradient behind the glyphs', () => {
    const shot = tint(stockInk, (x) => {
      const channel = 175 + x
      return x < 42 ? [channel, channel, channel] : exactWhite
    })
    const strict = lightStatusBar(shot, BAR)
    assert.equal(strict.reason, 'status_bar_icons_not_dark')
    assert.ok(strict.lightShare > 0.6)
    assert.deepEqual(lightStatusBar(shot, BAR, native), strict)
  })

  test('rejects an even two-pixel low-contrast band around otherwise dark glyphs', () => {
    const shot = png((x, y) => {
      if (y >= BAR.bottom) return appBody
      if (icon(x, y)) return stockInk
      const dx = Math.max(10 - x, x - 39, 0)
      const dy = Math.max(6 - y, y - 13, 0)
      if (dx + dy <= 2) return [216, 216, 216]
      return exactWhite
    })
    const strict = lightStatusBar(shot, BAR)
    assert.equal(strict.reason, 'status_bar_icons_not_dark')
    assert.deepEqual(lightStatusBar(shot, BAR, native), strict)
  })

  test('requires the expected composited tint when the glyphs form a flat color', () => {
    const backing = () => [240, 245, 250]
    assert.equal(lightStatusBar(tint([96, 98, 100], backing), BAR, native).light, true)
    assert.equal(
      lightStatusBar(tint([100, 100, 100], backing), BAR, native).reason,
      'status_bar_icons_not_dark'
    )
  })

  test('the fallback retains the minimum light background share', () => {
    const shot = tint(stockInk, (x) => (x < 60 ? BLACK : exactWhite))
    assert.equal(
      lightStatusBar(shot, BAR, native).reason,
      'status_bar_background_not_light'
    )
  })
})
