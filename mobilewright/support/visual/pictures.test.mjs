// The two faults the approved pictures must catch, planted in copies of the pictures themselves.
// Learning path Step 137: Pictures of the smallest phone.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-137-pictures-of-the-smallest-phone
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import {
  compareAll,
  NATIVE_SCREENS,
} from '../../../scripts/visual-baselines/compare-native.mjs'
import { themeOf } from './theme.mjs'

const baselineDir = fileURLToPath(
  new URL('../../snapshots/shell-visual', import.meta.url)
)
const SHIFT = 24

let actualDir
const actual = (name) => path.join(actualDir, `${name}.png`)
const baseline = (name) => path.join(baselineDir, `${name}.png`)
const changedScreens = async () =>
  (await compareAll({ actualDir, baselineDir })).map((problem) => problem.split(':')[0])

beforeEach(() => {
  actualDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shell-visual-'))
  for (const name of NATIVE_SCREENS) fs.copyFileSync(baseline(name), actual(name))
})
afterEach(() => fs.rmSync(actualDir, { recursive: true, force: true }))

/** Moves a rectangle down and leaves the colour beside it in its old place. */
async function shiftDown(name, [left, top, width, height]) {
  const picture = sharp(baseline(name)).ensureAlpha()
  const element = await picture.clone().extract({ left, top, width, height }).toBuffer()
  const page = await picture
    .clone()
    .extract({ left: left - 8, top, width: 1, height: 1 })
    .resize(width, height)
    .toBuffer()
  await picture
    .composite([
      { input: page, left, top },
      { input: element, left, top: top + SHIFT },
    ])
    .png()
    .toFile(actual(name))
}

describe('the approved pictures', () => {
  test('are the twelve compared screens and nothing else', () => {
    const pictures = fs.readdirSync(baselineDir).filter((file) => file.endsWith('.png'))
    assert.deepEqual(pictures.sort(), NATIVE_SCREENS.map((name) => `${name}.png`).sort())
  })

  test('are the whole small phone', async () => {
    for (const name of NATIVE_SCREENS) {
      const { width, height } = await sharp(baseline(name)).metadata()
      assert.deepEqual([name, width, height], [name, 720, 1280])
    }
  })

  test('show the theme in their name', async () => {
    for (const name of NATIVE_SCREENS)
      assert.equal(await themeOf(baseline(name)), name.split('-')[0], name)
  })

  test('match themselves', async () => {
    assert.deepEqual(await changedScreens(), [])
  })

  for (const { element, name, rect } of [
    { element: 'the storm warning', name: 'light-home', rect: [32, 912, 656, 127] },
    { element: 'the storm warning', name: 'dark-home', rect: [32, 912, 656, 127] },
    { element: 'the capsule', name: 'light-looks', rect: [40, 452, 308, 308] },
  ])
    test(`fail when ${element} in ${name} moves by ${SHIFT} px`, async () => {
      await shiftDown(name, rect)
      assert.deepEqual(await changedScreens(), [name])
    })

  // The photo covers 0.15% of the screen.
  for (const [name, other] of [
    ['light-home', 'light-home-missing-photo'],
    ['light-home-missing-photo', 'light-home'],
    ['light-home-empty-closet', 'light-home'],
  ])
    test(`fail when ${name} shows ${other}`, async () => {
      fs.copyFileSync(baseline(other), actual(name))
      assert.deepEqual(await changedScreens(), [name])
    })

  for (const name of NATIVE_SCREENS.filter((screen) => /^(light|dark)-\w+$/.test(screen)))
    test(`fail when ${name} shows the other theme`, async () => {
      const other = name.startsWith('light')
        ? name.replace('light', 'dark')
        : name.replace('dark', 'light')
      fs.copyFileSync(baseline(other), actual(name))
      assert.deepEqual(await changedScreens(), [name])
    })
})

describe('the theme of a picture', () => {
  /** Grey pixels: a corner of the first, then the rest. */
  const picture = (corner, rest, width, height) => {
    const pixels = Buffer.alloc(width * height, rest)
    pixels.fill(corner, 0, 2)
    return sharp(pixels, { raw: { width, height, channels: 1 } })
      .png()
      .toBuffer()
  }

  test('is that of most of the screen, whatever a corner shows', async () => {
    assert.equal(await themeOf(await picture(255, 20, 8, 8)), 'dark')
    assert.equal(await themeOf(await picture(0, 240, 8, 8)), 'light')
  })

  test('is known for an odd number of pixels', async () => {
    assert.equal(await themeOf(await picture(0, 240, 3, 3)), 'light')
  })
})
