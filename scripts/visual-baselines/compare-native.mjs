#!/usr/bin/env node
/**
 * Story CC-7.9 (TEA, 7.9-NVIS-001..008): compares the ten native shell screens (five tabs since CC-7.11) the visual shard
 * captured against the committed baselines, after the flow has captured all of them.
 *
 * The Maestro flow (`maestro/shell-visual-snapshots.yaml`) only captures: comparing inside the
 * flow stopped at the first missing or changed screen, so one run could never collect the other
 * seven (Codex P1-1). This step runs after the flow, reports every screen at once, writes a
 * `<name>-diff.png` beside each changed capture, and fails the job on any missing capture,
 * missing baseline, size change or pixel change above the budget.
 *
 * Usage: node scripts/visual-baselines/compare-native.mjs [--actual dir] [--baseline dir]
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

export const NATIVE_SCREENS = [
  ...['light', 'dark'].flatMap((scheme) =>
    ['home', 'wardrobe', 'looks', 'community', 'profile'].map((tab) => `${scheme}-${tab}`)
  ),
  'light-home-empty-closet',
  'light-home-missing-photo',
]
/** A channel moving by this much or less is antialiasing noise, not a change. */
export const CHANNEL_TOLERANCE = 16
/** Share of pixels allowed to differ beyond the tolerance (the flow's former 99% threshold). */
export const MAX_CHANGED_RATIO = 0.01

/**
 * The committed masks (`maestro/snapshots/shell-visual/masks.json`): per tab, the rectangles whose
 * text changes every run by design (a generated email or alias). Both schemes use them.
 */
export const readMasks = (baselineDir) => readRects(baselineDir, 'masks.json')

/** Rectangles per tab, each with its reason. A folder without the file has none. */
function readRects(baselineDir, fileName) {
  const file = path.join(baselineDir, fileName)
  if (!fs.existsSync(file)) return {}
  const rects = JSON.parse(fs.readFileSync(file, 'utf8'))
  delete rects._comment
  return rects
}

/** The masks of one screen (`dark-profile` uses the `profile` entry). */
export const masksFor = (name, masks) =>
  (masks[name.split('-').slice(1).join('-')] ?? []).map((mask) => mask.rect)

/** True when pixel (x, y) sits in one of `rects`. */
const masked = (x, y, rects) =>
  rects.some(
    ([left, top, width, height]) =>
      x >= left && x < left + width && y >= top && y < top + height
  )

/**
 * Compares two RGBA buffers of equal size. Returns the changed share and a diff mask (changed
 * pixels red over a dimmed copy of the baseline).
 */
export function compareRaw(baseline, actual, { width, height }, rects = []) {
  const diff = Buffer.alloc(width * height * 4)
  let changed = 0
  for (let offset = 0; offset < baseline.length; offset += 4) {
    const pixel = offset / 4
    if (rects.length && masked(pixel % width, Math.floor(pixel / width), rects)) {
      diff.set([0, 0, 255, 255], offset)
      continue
    }
    const moved = [0, 1, 2, 3].some(
      (channel) =>
        Math.abs(baseline[offset + channel] - actual[offset + channel]) >
        CHANNEL_TOLERANCE
    )
    if (moved) {
      changed += 1
      diff.set([255, 0, 0, 255], offset)
    } else {
      const grey = Math.round(
        (baseline[offset] + baseline[offset + 1] + baseline[offset + 2]) / 3 / 3 + 170
      )
      diff.set([grey, grey, grey, 255], offset)
    }
  }
  return { ratio: changed / (width * height), diff }
}

const rgba = (file) =>
  sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true })

const percent = (ratio) => `${(ratio * 100).toFixed(2)}%`

/** The pixels of one rectangle of a picture. */
const crop = ({ data, info }, [left, top, width, height]) =>
  Buffer.concat(
    Array.from({ length: height }, (_, row) => {
      const start = ((top + row) * info.width + left) * 4
      return data.subarray(start, start + width * 4)
    })
  )

/**
 * The first close-up that changed, in words. A close-up (`close-ups.json`) is a small part of a
 * screen with the same budget of its own, because the budget of the whole screen can hide it.
 */
function changedCloseUp(name, baseline, actual, closeUps) {
  for (const rect of masksFor(name, closeUps)) {
    const [, , width, height] = rect
    const { ratio } = compareRaw(crop(baseline, rect), crop(actual, rect), {
      width,
      height,
    })
    if (ratio > MAX_CHANGED_RATIO)
      return `${percent(ratio)} of the close-up at ${rect.join(', ')} changed`
  }
}

/** One screen's verdict: null when it matches, else the problem in words. */
export async function compareScreen(name, { actualDir, baselineDir }) {
  const actualFile = path.join(actualDir, `${name}.png`)
  const baselineFile = path.join(baselineDir, `${name}.png`)
  if (!fs.existsSync(actualFile))
    return `${name}: not captured (the flow stopped before it)`
  if (!fs.existsSync(baselineFile))
    return `${name}: no baseline at ${path.relative(root, baselineFile)} (review the capture, then npm run visual:pull-baselines)`
  const [baseline, actual] = await Promise.all([rgba(baselineFile), rgba(actualFile)])
  const { width, height } = baseline.info
  if (actual.info.width !== width || actual.info.height !== height)
    return `${name}: size ${actual.info.width}x${actual.info.height}, baseline ${width}x${height}`
  const { ratio, diff } = compareRaw(
    baseline.data,
    actual.data,
    { width, height },
    masksFor(name, readMasks(baselineDir))
  )
  const change =
    ratio > MAX_CHANGED_RATIO
      ? `${percent(ratio)} of pixels changed`
      : changedCloseUp(name, baseline, actual, readRects(baselineDir, 'close-ups.json'))
  if (!change) return null
  const diffFile = path.join(actualDir, `${name}-diff.png`)
  await sharp(diff, { raw: { width, height, channels: 4 } })
    .png()
    .toFile(diffFile)
  return `${name}: ${change} (budget ${MAX_CHANGED_RATIO * 100}%), diff ${path.relative(root, diffFile)}`
}

/** Every problem at once: a screen that differs, and a picture no screen is compared with. */
export async function compareAll(dirs) {
  const verdicts = await Promise.all(
    NATIVE_SCREENS.map((name) => compareScreen(name, dirs))
  )
  return [
    ...verdicts.filter(Boolean),
    ...unknownPictures(dirs.actualDir, { diffs: true }).map(
      (name) => `${name}: captured, ${NOT_COMPARED}`
    ),
    ...unknownPictures(dirs.baselineDir).map(
      (name) => `${name}: a baseline, ${NOT_COMPARED}`
    ),
  ]
}

const NOT_COMPARED = `but not one of the ${NATIVE_SCREENS.length} compared screens`

/** The pictures in a folder that are not a compared screen; `diffs` also allows its diff. */
const unknownPictures = (dir, { diffs = false } = {}) =>
  (fs.existsSync(dir) ? fs.readdirSync(dir) : [])
    .filter((file) => file.endsWith('.png'))
    .map((file) => file.slice(0, -'.png'.length))
    .filter((name) => !NATIVE_SCREENS.includes(diffs ? name.replace(/-diff$/, '') : name))
    .sort()

/**
 * The folder holding this run's captures: the newest `takeScreenshot/maestro/artifacts/shell-visual`
 * under Maestro's debug output (`artifactRoot`), where Maestro puts the flow's relative capture
 * path. null when the flow captured nothing.
 */
export function findCaptureDir(artifactRoot) {
  if (!fs.existsSync(artifactRoot)) return null
  const found = fs
    .readdirSync(artifactRoot, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join(entry.parentPath ?? entry.path, entry.name))
    .filter((dir) =>
      dir
        .split(path.sep)
        .join('/')
        .endsWith('/takeScreenshot/maestro/artifacts/shell-visual')
    )
  found.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)
  return found[0] ?? null
}

const readArg = (name, fallback) => {
  const index = process.argv.indexOf(`--${name}`)
  return index === -1 ? fallback : path.resolve(process.argv[index + 1])
}

// A symlinked checkout still runs this file directly (scripts/direct-run-guard.test.mjs).
if (
  process.argv[1] &&
  fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const artifactRoot = path.join(root, 'maestro/artifacts')
  const actualDir = readArg(
    'actual',
    findCaptureDir(artifactRoot) ?? path.join(artifactRoot, 'shell-visual')
  )
  console.log(`Comparing the captures in ${path.relative(root, actualDir)}`)
  const problems = await compareAll({
    actualDir,
    baselineDir: readArg('baseline', path.join(root, 'maestro/snapshots/shell-visual')),
  })
  if (problems.length) {
    for (const problem of problems) console.error(`::error::native snapshot ${problem}`)
    console.error(
      `\n${problems.length} of ${NATIVE_SCREENS.length} native shell snapshots differ`
    )
    process.exit(1)
  }
  console.log(`All ${NATIVE_SCREENS.length} native shell snapshots match their baselines`)
}
