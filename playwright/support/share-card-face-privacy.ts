import type { BrowserContext, CDPSession, Locator, Page } from '@playwright/test'
import { validateShareCardPng } from '@couture/api-client'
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
  gutter: Locator,
  surface: Locator,
  cancel: Locator
) {
  await gutter.scrollIntoViewIfNeeded()
  const geometry = await gutter.evaluate((node) => {
    const panel = node.closest<HTMLElement>('[data-testid="layer-body"]')!
    const panelBox = panel.getBoundingClientRect()
    const gutterBox = node.getBoundingClientRect()
    const left = Math.max(0, panelBox.left, gutterBox.left)
    const right = Math.min(innerWidth, panelBox.right, gutterBox.right)
    const panelTop = Math.max(0, panelBox.top)
    const panelBottom = Math.min(innerHeight, panelBox.bottom)
    const top = Math.max(panelTop, gutterBox.top)
    const bottom = Math.min(panelBottom, gutterBox.bottom)
    const x = Math.round((left + right) / 2)
    const y = Math.round((top + bottom * 2) / 3)
    const hit = document.elementFromPoint(x, y)
    return {
      x,
      y,
      panelBottom,
      length: Math.min(88, y - panelTop - 8),
      insideVisibleGutter: left < x && x < right && top < y && y < bottom,
      insidePanel: hit !== null && panel.contains(hit),
      hitsGutter: hit !== null && node.contains(hit),
      hitsPlacement: Boolean(hit?.closest('[data-testid="share-card-cover-area"]')),
      target: hit?.getAttribute('data-testid') ?? hit?.tagName,
      touchAction: hit && getComputedStyle(hit).touchAction,
      panelTouchAction: getComputedStyle(panel).touchAction,
      before: panel.scrollTop,
      remaining: panel.scrollHeight - panel.clientHeight - panel.scrollTop,
    }
  })
  const diagnostic = JSON.stringify(geometry)
  expect(geometry, diagnostic).toMatchObject({
    insideVisibleGutter: true,
    insidePanel: true,
    hitsGutter: true,
    hitsPlacement: false,
  })
  expect(geometry.length, diagnostic).toBeGreaterThanOrEqual(48)
  expect(geometry.remaining, diagnostic).toBeGreaterThan(0)
  await gutter.evaluate((node) => {
    const panel = node.closest<HTMLElement>('[data-testid="layer-body"]')!
    panel.removeAttribute('data-test-scroll-ended-at')
    panel.addEventListener('scrollend', (event) => {
      if (event.target === panel)
        panel.setAttribute('data-test-scroll-ended-at', String(panel.scrollTop))
    })
    panel.addEventListener(
      'pointerdown',
      (event) => {
        const target = event.target
        if (
          !event.isTrusted ||
          event.pointerType !== 'touch' ||
          !(target instanceof Element)
        )
          return
        const owner = target.closest(
          '[data-testid="share-card-cover-area"], [data-testid="share-card-photo-gutter"]'
        )
        node.setAttribute(
          'data-test-touch-owner',
          owner?.getAttribute('data-testid') ?? target.tagName
        )
      },
      { once: true, capture: true, passive: true }
    )
  })
  const client = await page.context().newCDPSession(page)
  const swipe = (startY: number, length: number) =>
    dragTouch(client, { x: geometry.x, y: startY }, { x: 0, y: -length })
  try {
    await swipe(geometry.y, geometry.length)
    await expect(gutter, diagnostic).toHaveAttribute(
      'data-test-touch-owner',
      'share-card-photo-gutter',
      { timeout: 2_000 }
    )
    // Chromium can keep the touch scroll active during its momentum animation.
    await recurse(
      () =>
        surface.evaluate((node) => ({
          current: node.scrollTop,
          settled:
            node.getAttribute('data-test-scroll-ended-at') === String(node.scrollTop),
        })),
      ({ current, settled }) => settled && current > geometry.before,
      {
        timeout: 4_000,
        error: `Touch from the visible photo gutter did not finish moving the panel: ${diagnostic}`,
      }
    )
    const continuationGeometry = () =>
      cancel.evaluate((node) => {
        const panel = node.closest<HTMLElement>('[data-testid="layer-body"]')!
        const panelBox = panel.getBoundingClientRect()
        const cancelBox = node.getBoundingClientRect()
        const viewport = visualViewport
        const viewportLeft = viewport?.offsetLeft ?? 0
        const viewportTop = viewport?.offsetTop ?? 0
        const left = Math.max(viewportLeft, panelBox.left + panel.clientLeft)
        const right = Math.min(
          viewportLeft + (viewport?.width ?? innerWidth),
          panelBox.left + panel.clientLeft + panel.clientWidth
        )
        const top = Math.max(viewportTop, panelBox.top + panel.clientTop)
        const bottom = Math.min(
          viewportTop + (viewport?.height ?? innerHeight),
          panelBox.top + panel.clientTop + panel.clientHeight
        )
        const cancelHit = document.elementFromPoint(
          (cancelBox.left + cancelBox.right) / 2,
          (cancelBox.top + cancelBox.bottom) / 2
        )
        // Start in the panel's own padding, which stays outside the moving editor controls.
        const starts = [left + 8, right - 8].map((x) => {
          const y = bottom - 40
          const hit = document.elementFromPoint(x, y)
          return {
            x,
            y,
            hit: hit?.getAttribute('data-testid') ?? hit?.tagName ?? null,
            ownsScroll: hit === panel,
          }
        })
        return {
          left,
          right,
          top,
          bottom,
          cancelTop: cancelBox.top,
          cancelBottom: cancelBox.bottom,
          cancelFits:
            cancelBox.left >= left &&
            cancelBox.right <= right &&
            cancelBox.top >= top &&
            cancelBox.bottom <= bottom,
          cancelReceivesInput: node.contains(cancelHit),
          before: panel.scrollTop,
          remaining: panel.scrollHeight - panel.clientHeight - panel.scrollTop,
          settled:
            panel.getAttribute('data-test-scroll-ended-at') === String(panel.scrollTop),
          panelTouchAction: getComputedStyle(panel).touchAction,
          starts,
        }
      })
    let panel = await continuationGeometry()
    for (let attempt = 0; attempt < 5 && !panel.cancelFits; attempt++) {
      if (panel.remaining <= 0.5) break
      const message = `Share panel wheel continuation: ${JSON.stringify(panel)}`
      const point = panel.starts.find((candidate) => candidate.ownsScroll)
      expect(point, message).toBeDefined()
      const { x, y } = point!
      const distance = Math.ceil(panel.remaining)
      const expectedScroll = panel.before + panel.remaining
      expect(distance, message).toBeGreaterThan(0)
      // Wait for the wheel to reach Cancel or the measured scroll limit before another input.
      await page.mouse.move(x, y)
      await page.mouse.wheel(0, distance)
      panel = await recurse(
        continuationGeometry,
        (current) =>
          current.cancelFits ||
          current.before >= expectedScroll - 1 ||
          (current.settled && current.before > panel.before),
        { timeout: 2_000, error: message }
      )
    }
    await expect(
      cancel,
      `Share panel final geometry: ${JSON.stringify(panel)}`
    ).toBeInViewport({
      ratio: 1,
    })
    expect(
      await continuationGeometry(),
      'Cancel fits the panel and receives input after the wheel scroll'
    ).toMatchObject({ cancelFits: true, cancelReceivesInput: true })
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
    const { x, y, width, height } = faces[face]
    const coverRow = Buffer.alloc(width * 3, Buffer.from([0x38, 0x2d, 0x43]))
    const isCovered = covered.includes(face)
    // Confirm the original fixture contains distinct skin, eye, and mouth pixels.
    const skin = slice(before, x + 29, y + 36, 1)
    expect(skin.equals(slice(before, x + 46, y + 62, 1))).toBe(false)
    expect(skin.equals(slice(before, x + 69, y + 98, 1))).toBe(false)
    const mismatch = Array.from({ length: height }, (_, index) => y + index).find(
      (row) => {
        const expected = isCovered ? coverRow : slice(before, x, row, width)
        return !slice(raw, x, row, width).equals(expected)
      }
    )
    expect(mismatch, `first unexpected row of face ${face + 1}`).toBeUndefined()
  }
}
