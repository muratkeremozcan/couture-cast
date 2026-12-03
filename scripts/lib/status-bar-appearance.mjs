// Learning path Step 118: GitHub Actions cache budget (CC-8.15 carry item 7).
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-118-github-actions-cache-budget
// Learning path Step 121: Expo SDK 57 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-121-expo-sdk-57-upgrade
//
// The CC-7.9 shell baselines now come from Expo Go 55 on the CI image, which paints the status
// bar black, so in light mode they no longer show the real light status bar. The development
// client lanes draw it as the product does: a light bar with dark icons. The live font proof
// checks that in each light capture on Android, from the screenshot itself: the status bar's
// bounds come from the same hierarchy read, and its pixels must be mostly light with dark icons
// (the clock, signal and battery) on them.
import zlib from 'node:zlib'

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
// A light bar: at least this share of its pixels at or above LIGHT luma.
export const LIGHT = 0.85
export const LIGHT_SHARE = 0.6
// Dark icons: at least this many pixels at or below DARK luma. The clock alone has hundreds.
export const DARK = 0.35
export const DARK_PIXELS = 100

/** The PNG filter predictor for one byte: none, sub, up, average or Paeth. */
export function predict(filter, left, up, upLeft) {
  if (filter === 0) return 0
  if (filter === 1) return left
  if (filter === 2) return up
  if (filter === 3) return (left + up) >> 1
  if (filter !== 4) throw new Error('status_bar_png_unsupported:filter')
  const p = left + up - upLeft
  const pa = Math.abs(p - left)
  const pb = Math.abs(p - up)
  const pc = Math.abs(p - upLeft)
  return pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft
}

/**
 * Decodes an 8-bit, non-interlaced RGB or RGBA PNG (what `adb exec-out screencap -p` writes) to
 * `{ width, height, channels, pixels }`. Anything else throws `status_bar_png_unsupported`.
 *
 * @param {Buffer} bytes
 */
export function decodePng(bytes) {
  const { header, data } = readChunks(bytes)
  const channels = header.color === 6 ? 4 : 3
  return {
    width: header.width,
    height: header.height,
    channels,
    pixels: unfilter(header, channels, data),
  }
}

/** The IHDR fields and the IDAT bytes of a PNG this check reads. */
function readChunks(bytes) {
  if (!Buffer.isBuffer(bytes) || !bytes.subarray(0, 8).equals(SIGNATURE))
    throw new Error('status_bar_png_unsupported:signature')
  let offset = 8
  let header
  const data = []
  while (offset + 8 <= bytes.length) {
    const length = bytes.readUInt32BE(offset)
    const type = bytes.toString('latin1', offset + 4, offset + 8)
    const body = bytes.subarray(offset + 8, offset + 8 + length)
    if (type === 'IEND') break
    if (type === 'IHDR')
      header = {
        width: body.readUInt32BE(0),
        height: body.readUInt32BE(4),
        depth: body[8],
        color: body[9],
        interlace: body[12],
      }
    else if (type === 'IDAT') data.push(body)
    offset += 12 + length
  }
  const readable =
    header?.depth === 8 && header.interlace === 0 && [2, 6].includes(header.color)
  if (!readable) throw new Error('status_bar_png_unsupported:format')
  return { header, data: Buffer.concat(data) }
}

/** The pixel bytes of the inflated, filtered scanlines. */
function unfilter({ width, height }, channels, data) {
  const raw = zlib.inflateSync(data)
  const stride = width * channels
  const pixels = Buffer.alloc(stride * height)
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)]
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1))
    for (let x = 0; x < stride; x += 1) {
      const left = x >= channels ? pixels[y * stride + x - channels] : 0
      const up = y > 0 ? pixels[(y - 1) * stride + x] : 0
      const upLeft = y > 0 && x >= channels ? pixels[(y - 1) * stride + x - channels] : 0
      pixels[y * stride + x] = (line[x] + predict(filter, left, up, upLeft)) & 0xff
    }
  }
  return pixels
}

/**
 * The bounds of the Android status bar in a Maestro hierarchy (`com.android.systemui:id/status_bar`),
 * as `{ left, top, right, bottom }`, or null when the read shows none.
 *
 * @param {unknown} tree the hierarchy, parsed or as text
 */
export function statusBarBounds(tree) {
  let root = tree
  if (typeof tree === 'string') {
    try {
      root = JSON.parse(tree.slice(tree.indexOf('{'), tree.lastIndexOf('}') + 1))
    } catch {
      return null
    }
  }
  const stack = [root]
  while (stack.length) {
    const node = stack.pop()
    if (!node || typeof node !== 'object') continue
    const attributes = node.attributes ?? {}
    if (attributes['resource-id'] === 'com.android.systemui:id/status_bar') {
      const match = /^\[(\d+),(\d+)\]\[(\d+),(\d+)\]$/.exec(
        String(attributes.bounds ?? '')
      )
      if (match) {
        const [left, top, right, bottom] = match.slice(1).map(Number)
        if (right > left && bottom > top) return { left, top, right, bottom }
      }
    }
    for (const child of node.children ?? []) stack.push(child)
  }
  return null
}

/**
 * Whether the status bar in `png` is drawn light with dark icons. `{ light: true }` or
 * `{ light: false, reason }`, with the measured shares either way.
 *
 * @param {Buffer} png
 * @param {{ left: number, top: number, right: number, bottom: number } | null} bounds
 */
// The native harness runs before workspace packages are built. Its WCAG sRGB calculation
// depends only on Node and the screenshot bytes.
const MIN_ICON_CONTRAST = 4.5
const LINEAR_CHANNEL = Array.from({ length: 256 }, (_, byte) => {
  const channel = byte / 255
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
})

function focusedLightWindow(dump, appId, windowType) {
  if (typeof dump !== 'string') return null
  const focus = /^ {2}mCurrentFocus=Window\{([a-f0-9]+) u\d+ ([^}]+)\}$/m.exec(dump)
  const component = `${appId}/${appId}.MainActivity`
  if (focus?.[2] !== component) return null
  const window = dump
    .split(/\n {2}Window #/)
    .slice(1)
    .find((block) => {
      const identity = /^\d+ Window\{([a-f0-9]+) u\d+ ([^}]+)\}:/.exec(block)
      return identity?.[1] === focus[1] && identity[2] === component
    })
  const owner = /^ {4}mOwnerUid=\d+ [^\n]*\bpackage=(\S+)/m.exec(window ?? '')?.[1]
  if (owner !== appId) return null
  const attributes = /^ {4}mAttrs=\{([^\n]*(?:\n {6}[^\n]*)*?)\}$/m.exec(
    window ?? ''
  )?.[1]
  const type = /\bty=(\w+)/.exec(attributes ?? '')?.[1]
  if (type !== windowType) return null
  const appearance = /^ {6}apr=([^\n]+)/m.exec(attributes)?.[1]
  return appearance?.split(/\s+/).includes('LIGHT_STATUS_BARS') ? focus[1] : null
}

function luminanceAt(pixels, at) {
  return (
    0.2126 * LINEAR_CHANNEL[pixels[at]] +
    0.7152 * LINEAR_CHANNEL[pixels[at + 1]] +
    0.0722 * LINEAR_CHANNEL[pixels[at + 2]]
  )
}

// Flat patches distinguish the backing from thin antialiased glyph edges. SystemUI's single
// tone is 60% black over the backing. Any different flat color leaves the backing ambiguous.
function uniformLightBacking(image, { left, top, right, bottom }) {
  const { width, channels, pixels } = image
  const row = width * channels
  const colors = new Map()
  for (let y = top + 1; y < bottom - 1; y += 1) {
    for (let x = left + 1; x < right - 1; x += 1) {
      const at = (y * width + x) * channels
      const rgb = pixels.readUIntBE(at, 3)
      if (colors.has(rgb)) continue
      const neighbors = [at - channels, at + channels, at - row, at + row]
      if (neighbors.every((index) => pixels.readUIntBE(index, 3) === rgb)) {
        colors.set(rgb, at)
        if (colors.size > 2) return null
      }
    }
  }
  for (const at of colors.values()) {
    const red = pixels[at]
    const green = pixels[at + 1]
    const blue = pixels[at + 2]
    if ((0.299 * red + 0.587 * green + 0.114 * blue) / 255 < LIGHT) continue
    const darkTint =
      (Math.round(red * 0.4) << 16) |
      (Math.round(green * 0.4) << 8) |
      Math.round(blue * 0.4)
    if (colors.size === 1 || colors.has(darkTint)) {
      return {
        rgb: pixels.readUIntBE(at, 3),
        darkTint,
        luminance: luminanceAt(pixels, at),
      }
    }
  }
  return null
}

const AXES = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
]

// Follow the ink to its edge. A short antialiased transition can lead to the backing;
// an intervening patch cannot borrow contrast from more distant white pixels.
function localBackingInDirection(image, bounds, backing, x, y, dx, dy) {
  let transitionPixels = 0
  let previousLuminance = luminanceAt(
    image.pixels,
    (y * image.width + x) * image.channels
  )
  for (
    x += dx, y += dy;
    x >= bounds.left && x < bounds.right && y >= bounds.top && y < bounds.bottom;
    x += dx, y += dy
  ) {
    const at = (y * image.width + x) * image.channels
    const rgb = image.pixels.readUIntBE(at, 3)
    if (rgb === backing.rgb) return true
    if (rgb === backing.darkTint && transitionPixels === 0) continue
    if (++transitionPixels > 2) return false
    const luminance = luminanceAt(image.pixels, at)
    if (luminance <= previousLuminance || luminance >= backing.luminance) return false
    previousLuminance = luminance
  }
  return null
}

function hasLocalBacking(image, bounds, backing, x, y) {
  let matched = 0
  for (const [dx, dy] of AXES) {
    const result = localBackingInDirection(image, bounds, backing, x, y, dx, dy)
    if (result === false) return false
    if (result === true) matched += 1
  }
  // A crop can obscure one side. The other three directions still cover both axes.
  return matched >= 3
}

function localContrastPixels(image, bounds, backing) {
  const { width, channels, pixels } = image
  const maxIconLuminance = (backing.luminance + 0.05) / MIN_ICON_CONTRAST - 0.05
  let count = 0
  for (let y = bounds.top; y < bounds.bottom; y += 1) {
    for (let x = bounds.left; x < bounds.right; x += 1) {
      const at = (y * width + x) * channels
      if (
        pixels.readUIntBE(at, 3) === backing.darkTint &&
        luminanceAt(pixels, at) <= maxIconLuminance &&
        hasLocalBacking(image, bounds, backing, x, y)
      )
        count += 1
    }
  }
  return count
}

function api36StatusBarEvidence(
  image,
  bounds,
  { androidApi, appId, screen, readWindow }
) {
  if (androidApi !== 36 || !appId || !readWindow) return null
  const backing = uniformLightBacking(image, bounds)
  if (!backing) return null
  const contrastPixels = localContrastPixels(image, bounds, backing)
  if (contrastPixels < DARK_PIXELS) return null
  const { before, after } = readWindow() ?? {}
  const windowType = screen === 'composer' ? 'dialog' : 'activity'
  const nativeType = windowType === 'dialog' ? 'APPLICATION' : 'BASE_APPLICATION'
  const focusedWindowId = focusedLightWindow(before, appId, nativeType)
  if (
    !focusedWindowId ||
    focusedWindowId !== focusedLightWindow(after, appId, nativeType)
  )
    return null
  return {
    androidApi,
    focusedWindowId,
    windowType,
    lightStatusBars: true,
    windowSnapshots: 2,
    contrastPixels,
    minimumContrast: MIN_ICON_CONTRAST,
    backgroundLuminance: backing.luminance,
  }
}

export function lightStatusBar(png, bounds, deviceEvidence = {}) {
  if (!bounds) return { light: false, reason: 'status_bar_not_found' }
  const image = decodePng(png)
  const right = Math.min(bounds.right, image.width)
  const bottom = Math.min(bounds.bottom, image.height)
  let total = 0
  let lightPixels = 0
  let darkPixels = 0
  for (let y = bounds.top; y < bottom; y += 1) {
    for (let x = bounds.left; x < right; x += 1) {
      const at = (y * image.width + x) * image.channels
      // Rec. 601 luma keeps the existing brightness thresholds.
      const luma =
        (0.299 * image.pixels[at] +
          0.587 * image.pixels[at + 1] +
          0.114 * image.pixels[at + 2]) /
        255
      total += 1
      if (luma >= LIGHT) lightPixels += 1
      if (luma <= DARK) darkPixels += 1
    }
  }
  const measured = { lightShare: total ? lightPixels / total : 0, darkPixels }
  if (measured.lightShare < LIGHT_SHARE)
    return { light: false, reason: 'status_bar_background_not_light', ...measured }
  if (darkPixels >= DARK_PIXELS) return { light: true, ...measured }

  // API 36 SystemUI draws translucent black icons. Require the same pixel count with
  // readable contrast and verify the focused window owned by the app for this screen.
  const fallback = api36StatusBarEvidence(
    image,
    { ...bounds, right, bottom },
    deviceEvidence
  )
  if (fallback) return { light: true, ...measured, fallback }
  return { light: false, reason: 'status_bar_icons_not_dark', ...measured }
}
