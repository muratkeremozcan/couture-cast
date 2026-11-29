import type { BrowserContext, CDPSession, Locator, Page } from '@playwright/test'
import { validateShareCardPng } from '@couture/api-client/share-card-png'
import { recurse } from '@seontechnologies/playwright-utils/recurse'
import sharp from 'sharp'
import { expect } from './fixtures/share-card-fixtures'
import type { ShareStubWindow } from './share-card-web-share'

// Full-card coordinates for the synthetic faces in scripts/e2e-share-card/prepare.mjs.
const photo = { x: 72, y: 240, width: 936, height: 900 }
const faces = [
  { x: 226, y: 345, width: 148, height: 158 },
  { x: 706, y: 345, width: 148, height: 158 },
] as const
type Face = 0 | 1
type DetectionMode = 'both' | 'partial' | 'missing' | 'empty' | 'held'
type PrivacyProbe = {
  setMode: (mode: DetectionMode) => void
  started: boolean
  release: () => void
  failEncoding: boolean
}
type PrivacyWindow = Window & typeof globalThis & { __shareCardPrivacy: PrivacyProbe }

// Runs before navigation. A real browser API can be absent on every test engine, so
// supply deterministic detections while leaving the app's pixel pipeline intact.
export function addFacePrivacyProbe(context: BrowserContext, initial: DetectionMode) {
  return context.addInitScript(
    ({ mode, regions }) => {
      let active = mode
      const BrowserWorker = window.Worker
      const probe: PrivacyProbe = {
        setMode(next) {
          active = next
          probe.started = false
          Object.defineProperty(window, 'FaceDetector', {
            configurable: true,
            value: next === 'missing' ? undefined : Detector,
          })
          Object.defineProperty(window, 'Worker', {
            configurable: true,
            value: next === 'missing' ? undefined : BrowserWorker,
          })
        },
        started: false,
        release: () => undefined,
        failEncoding: false,
      }
      class Detector {
        async detect() {
          const result = regions.map(({ x, y, width, height }) => ({
            boundingBox: new DOMRectReadOnly(x, y, width, height),
          }))
          if (active === 'empty') return []
          if (active === 'partial') return result.slice(0, 1)
          if (active === 'held') {
            await new Promise<void>((resolve) => {
              probe.release = resolve
              probe.started = true
            })
          }
          return result
        }
      }
      ;(window as PrivacyWindow).__shareCardPrivacy = probe
      probe.setMode(mode)
      const BrowserCompressionStream = window.CompressionStream
      window.CompressionStream = class extends BrowserCompressionStream {
        constructor(format: CompressionFormat) {
          if (format === 'deflate' && probe.failEncoding) {
            throw new Error('synthetic PNG encoding failure')
          }
          super(format)
        }
      }
    },
    { mode: initial, regions: faces }
  )
}

export function setDetectionMode(page: Page, mode: DetectionMode) {
  return page.evaluate(
    (value) => (window as PrivacyWindow).__shareCardPrivacy.setMode(value),
    mode
  )
}

export function failEncoding(page: Page, fail: boolean) {
  return page.evaluate((value) => {
    ;(window as PrivacyWindow).__shareCardPrivacy.failEncoding = value
  }, fail)
}

export function detectionStarted(page: Page) {
  return page.evaluate(() => (window as PrivacyWindow).__shareCardPrivacy.started)
}

export function releaseDetection(page: Page) {
  return page.evaluate(async () => {
    ;(window as PrivacyWindow).__shareCardPrivacy.release()
    // Give the detector continuation a render boundary before reading the editor again.
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
    )
  })
}

async function coverCorners(area: Locator, face: Face) {
  await area.scrollIntoViewIfNeeded()
  const box = (await area.boundingBox())!
  const region = faces[face]
  const x = (pixel: number) => box.x + ((pixel - photo.x) / photo.width) * box.width
  const y = (pixel: number) => box.y + ((pixel - photo.y) / photo.height) * box.height
  return {
    start: { x: x(region.x - 8), y: y(region.y - 8) },
    end: { x: x(region.x + region.width + 8), y: y(region.y + region.height + 8) },
  }
}

export async function drawFaceCover(page: Page, area: Locator, face: Face) {
  const { start, end } = await coverCorners(area, face)
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(end.x, end.y, { steps: 4 })
  await page.mouse.up()
}

export async function tapFaceCover(page: Page, area: Locator, face: Face) {
  const { start, end } = await coverCorners(area, face)
  await page.touchscreen.tap(start.x, start.y)
  await expect(area).toBeVisible()
  await page.touchscreen.tap(end.x, end.y)
}

async function dragTouch(
  client: CDPSession,
  from: { x: number; y: number },
  delta: { x: number; y: number }
) {
  await client.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [from],
  })
  for (const step of [1, 2, 3, 4]) {
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [
        { x: from.x + (delta.x * step) / 4, y: from.y + (delta.y * step) / 4 },
      ],
    })
  }
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
}

export async function dragDownAtTop(page: Page, area: Locator, surface: Locator) {
  await surface.evaluate((node) => {
    node.scrollTop = 0
  })
  await expect(surface).toHaveJSProperty('scrollTop', 0)
  const box = (await area.boundingBox())!
  const start = { x: box.x + 24, y: box.y + 12 }
  const delta = { x: 48, y: 106 }
  const panel = (await surface.boundingBox())!
  expect(start.y).toBeGreaterThan(panel.y)
  expect(start.y + delta.y).toBeLessThan(
    Math.min(box.y + box.height, panel.y + panel.height)
  )
  const client = await page.context().newCDPSession(page)
  try {
    await dragTouch(client, start, delta)
  } finally {
    await client.detach()
  }
}

export async function scrollByPhotoGutter(
  page: Page,
  area: Locator,
  preview: Locator,
  surface: Locator,
  cancel: Locator
) {
  await area.scrollIntoViewIfNeeded()
  const box = (await area.boundingBox())!
  const image = (await preview.boundingBox())!
  const panel = (await surface.boundingBox())!
  const x = (image.x + box.x) / 2
  const photoY = box.y + box.height / 2
  const scrollTop = () => surface.evaluate((node) => node.scrollTop)
  const client = await page.context().newCDPSession(page)
  const swipe = (startY: number, length: number) =>
    dragTouch(client, { x, y: startY }, { x: 0, y: -length })
  try {
    const before = await scrollTop()
    await swipe(photoY, 88)
    await recurse(scrollTop, (current) => current > before)
    const cancelFits = () =>
      cancel.evaluate((node) => {
        const box = node.getBoundingClientRect()
        const panel = node.closest('[data-testid="layer-body"]')!.getBoundingClientRect()
        return box.top >= panel.top && box.bottom <= panel.bottom
      })
    for (let attempt = 0; attempt < 5 && !(await cancelFits()); attempt++) {
      await swipe(panel.y + panel.height - 40, 148)
    }
    await expect(cancel).toBeInViewport({ ratio: 1 })
  } finally {
    await client.detach()
  }
}

export async function displayedCardBytes(preview: Locator) {
  const bytes = await preview.evaluate(async (image: HTMLImageElement) => {
    const response = await fetch(image.currentSrc)
    return Array.from(new Uint8Array(await response.arrayBuffer()))
  })
  return Buffer.from(bytes)
}

export async function sharedCardBytes(page: Page) {
  const files = await page.evaluate(async () => {
    const shared = (window as ShareStubWindow).__shareCardShareFiles ?? []
    return Promise.all(
      shared.map(async (file) => ({
        name: file.name,
        type: file.type,
        bytes: Array.from(new Uint8Array(await file.arrayBuffer())),
      }))
    )
  })
  return files.map(({ bytes, ...file }) => ({ ...file, bytes: Buffer.from(bytes) }))
}

export async function expectCoveredCard(
  exported: Buffer,
  original: Buffer,
  covered: readonly Face[]
) {
  // A single opaque RGB PNG with an exact end marker excludes ancillary metadata,
  // alpha-channel data, and any source bytes appended after the image.
  validateShareCardPng(exported)
  const [raw, before] = await Promise.all([
    sharp(exported).raw().toBuffer(),
    sharp(original).raw().toBuffer(),
  ])
  const rowBytes = 1080 * 3
  const slice = (data: Buffer, x: number, y: number, width: number) => {
    const offset = y * rowBytes + x * 3
    return data.subarray(offset, offset + width * 3)
  }
  // Branding above and below the picture is unchanged.
  expect(
    raw.subarray(0, photo.y * rowBytes).equals(before.subarray(0, photo.y * rowBytes))
  ).toBe(true)
  const footer = (photo.y + photo.height) * rowBytes
  expect(raw.subarray(footer).equals(before.subarray(footer))).toBe(true)
  for (const face of [0, 1] as const) {
    const region = faces[face]
    const x = region.x + 29
    const y = region.y + 36
    const pixel = slice(raw, x, y, 1)
    const landmarkRow = Buffer.alloc(89 * 3, pixel)
    const isCovered = covered.includes(face)
    // Confirm the original fixture contains distinct skin, eye, and mouth pixels.
    expect(slice(before, x, y, 1).equals(slice(before, x + 17, y + 26, 1))).toBe(false)
    expect(slice(before, x, y, 1).equals(slice(before, x + 40, y + 62, 1))).toBe(false)
    const mismatch = Array.from({ length: 86 }, (_, index) => y + index).find((row) => {
      const expected = isCovered ? landmarkRow : slice(before, x, row, 89)
      return !slice(raw, x, row, 89).equals(expected)
    })
    expect(mismatch, `first unexpected row of face ${face + 1}`).toBeUndefined()
    if (isCovered) {
      expect(pixel.equals(slice(before, x + 17, y + 26, 1))).toBe(false)
      expect(pixel.equals(slice(before, x + 40, y + 62, 1))).toBe(false)
    }
  }
}
