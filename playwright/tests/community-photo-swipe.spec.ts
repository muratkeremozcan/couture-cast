// Learning path Step 94: Swipe through Community photos.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-94-swipe-through-community-photos
import type { CDPSession, Locator, Page } from '@playwright/test'
import { expect, test } from '../support/fixtures/merged-fixtures'
import { contrastRatio } from '../support/helpers/accessibility'
import {
  FIXED_NOW,
  openFixtureShell,
  roleRgb,
  waitForShellSettled,
} from '../support/helpers/app-shell'
import { selectLatestCommunityPost } from '../support/helpers/community-ui'
import { calmCommunityFixture } from '../support/helpers/shell-fixtures'

const first = 'calm-community-peer-2'
const second = 'calm-community-peer-1'

async function expectControlColors(
  control: Locator,
  scheme: 'light' | 'dark',
  ink: 'ink' | 'inkMuted' = 'ink'
) {
  const { color, background, opacity } = await control.evaluate((element) => {
    const style = getComputedStyle(element)
    return {
      color: style.color,
      background: style.backgroundColor,
      opacity: style.opacity,
    }
  })
  expect(color).toBe(roleRgb(scheme, ink))
  expect(background).toBe(roleRgb(scheme, 'page'))
  expect(opacity).toBe('1')
  expect(contrastRatio(color, background)).toBeGreaterThanOrEqual(4.5)
}

type TouchTraceEntry = {
  type: string
  target: string | null
  path: string[]
  trusted: boolean
  pointerType: string | null
  cancelable: boolean
  defaultPrevented: boolean
  scrollY: number
  coordinates: { x: number; y: number } | null
}

type TouchTraceWindow = Window & { communityPhotoTouchTrace?: TouchTraceEntry[] }

async function recordTouchInput(page: Page) {
  await page.evaluate(() => {
    const trace: TouchTraceEntry[] = []
    const browser = window as TouchTraceWindow
    browser.communityPhotoTouchTrace = trace
    for (const type of [
      'pointerdown',
      'pointerup',
      'pointercancel',
      'touchstart',
      'touchmove',
      'touchend',
      'touchcancel',
      'click',
    ]) {
      document.addEventListener(
        type,
        (event) => {
          const path = event
            .composedPath()
            .flatMap((node) =>
              node instanceof HTMLElement && node.dataset.testid
                ? [node.dataset.testid]
                : []
            )
          const point =
            event instanceof TouchEvent
              ? event.changedTouches[0]
              : event instanceof MouseEvent
                ? event
                : null
          const entry: TouchTraceEntry = {
            type,
            target:
              event.target instanceof HTMLElement
                ? (event.target.dataset.testid ?? event.target.tagName)
                : null,
            path,
            trusted: event.isTrusted,
            pointerType:
              event instanceof PointerEvent
                ? event.pointerType
                : event instanceof TouchEvent
                  ? 'touch'
                  : null,
            cancelable: event.cancelable,
            defaultPrevented: event.defaultPrevented,
            scrollY: window.scrollY,
            coordinates: point ? { x: point.clientX, y: point.clientY } : null,
          }
          trace.push(entry)
          requestAnimationFrame(() => {
            entry.defaultPrevented = event.defaultPrevented
          })
        },
        { capture: true, passive: true }
      )
    }
  })
}

async function tapWithTouch(session: CDPSession, target: Locator) {
  const point = await target.evaluate((element) => {
    const box = element.getBoundingClientRect()
    const x = (Math.max(0, box.left) + Math.min(innerWidth, box.right)) / 2
    const y = (Math.max(0, box.top) + Math.min(innerHeight, box.bottom)) / 2
    return element.contains(document.elementFromPoint(x, y)) ? { x, y } : null
  })
  expect(point, 'the deliberate touch target receives browser input').not.toBeNull()
  // Begin the next contact at the current viewport position and let Chromium time the tap.
  await session.send('Input.synthesizeTapGesture', {
    ...point!,
    gestureSourceType: 'touch',
    duration: 50,
  })
}

async function expectStationaryTouch(page: Page, target: string) {
  const [start, end] = await page.evaluate(
    () =>
      (window as TouchTraceWindow).communityPhotoTouchTrace
        ?.filter((event) => event.type.startsWith('touch'))
        .slice(-2) ?? []
  )
  const contact = {
    trusted: true,
    pointerType: 'touch',
    path: expect.arrayContaining([target]),
  }
  expect(start).toMatchObject({ type: 'touchstart', ...contact })
  expect(end).toMatchObject({ type: 'touchend', ...contact })
  expect(start?.coordinates).toEqual({ x: expect.any(Number), y: expect.any(Number) })
  expect(end?.coordinates).toEqual(start?.coordinates)
}

async function dragPhoto(
  session: CDPSession,
  photo: Locator,
  dx: number,
  dy = 0,
  end: 'touchEnd' | 'touchCancel' = 'touchEnd'
) {
  const start = await photo.evaluate(
    (element, { dx, dy }) => {
      const box = element.getBoundingClientRect()
      const x = Math.round(
        (Math.max(0, box.left) + Math.min(innerWidth, box.right) - dx) / 2
      )
      const y = Math.round(
        (Math.max(0, box.top) + Math.min(innerHeight, box.bottom) - dy) / 2
      )
      return element.contains(document.elementFromPoint(x, y)) ? { x, y } : null
    },
    { dx, dy }
  )
  expect(start, 'the active photo receives the start of the drag').not.toBeNull()
  const { x, y } = start!
  await session.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x, y }],
  })
  for (const fraction of [0.25, 0.5, 0.75, 1]) {
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: x + dx * fraction, y: y + dy * fraction }],
    })
  }
  await session.send('Input.dispatchTouchEvent', { type: end, touchPoints: [] })
}

test.use({
  authSessionEnabled: false,
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  locale: 'en-US',
  timezoneId: 'America/Chicago',
})

test.describe('Community photo browsing @local-lane', () => {
  test.beforeEach(async ({ page, interceptNetworkCall }) => {
    await page.clock.setFixedTime(FIXED_NOW)
    const shell = await openFixtureShell(page, interceptNetworkCall, {
      mode: 'populated',
      screen: 'home',
      community: calmCommunityFixture(false),
    })
    await page.goto('/')
    await waitForShellSettled(page, shell.router)
    shell.setScreen('community')
    await page.getByTestId('bottom-nav-community').click()
    await expect(page).toHaveURL('/community')
    await expect(page.getByTestId(`lookbook-open-${first}`)).toBeVisible()
  })

  test.afterEach(async ({ page }, info) => {
    if (info.status === info.expectedStatus || page.isClosed()) return
    const events = await page
      .evaluate(() => (window as TouchTraceWindow).communityPhotoTouchTrace)
      .catch(() => undefined)
    if (events?.length)
      await info.attach('community-touch-input', {
        body: JSON.stringify(events, null, 2),
        contentType: 'application/json',
      })
  })

  test('touch changes the active photo without opening it and the next deliberate tap works', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'Touch drag uses Chromium browser input')
    const session = await page.context().newCDPSession(page)
    await recordTouchInput(page)
    const opener = (id: string) => page.getByTestId(`lookbook-open-${id}`)
    const detail = page.getByTestId('community-detail')
    const openRequests: string[] = []
    page.on('request', (request) => {
      const path = new URL(request.url()).pathname
      if (/\/community\/posts\/[^/]+\/opened$/.test(path)) openRequests.push(path)
    })

    await dragPhoto(session, opener(first), -160)
    await expect(opener(first)).toHaveCount(0)
    await expect(opener(second)).toBeVisible()
    await expect(detail).toHaveCount(0)
    expect(openRequests).toEqual([])

    await tapWithTouch(session, opener(second))
    await expect(detail).toBeVisible()
    await expect(detail).toContainText('Blue layers')
    await expectStationaryTouch(page, `lookbook-open-${second}`)
    await page.keyboard.press('Escape')
    await expect(opener(second)).toBeFocused()
    const openedSecond = [`/api/v1/community/posts/${second}/opened`]
    await expect.poll(() => openRequests).toEqual(openedSecond)

    await dragPhoto(session, opener(second), 160)
    await expect(opener(first)).toBeVisible()
    await expect(detail).toHaveCount(0)
    await dragPhoto(session, opener(first), 160)
    await expect(opener(first)).toBeVisible()
    await expect(detail).toHaveCount(0)
    expect(openRequests).toEqual(openedSecond)

    await tapWithTouch(session, opener(first))
    await expect(detail).toContainText('Rain shell')
    await page.keyboard.press('Escape')
    await expect(opener(first)).toBeFocused()
    const openedBoth = [...openedSecond, `/api/v1/community/posts/${first}/opened`]
    await expect.poll(() => openRequests).toEqual(openedBoth)

    await dragPhoto(session, opener(first), -160, 0, 'touchCancel')
    await expect(opener(first)).toBeVisible()
    await expect(opener(second)).toHaveCount(0)
    await expect(detail).toHaveCount(0)
    expect(openRequests).toEqual(openedBoth)
    await tapWithTouch(session, opener(first))
    await expect(detail).toContainText('Rain shell')
  })

  test('vertical and diagonal touch scroll the active photo without selecting another post', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'Touch drag uses Chromium browser input')
    const session = await page.context().newCDPSession(page)
    const opener = page.getByTestId(`lookbook-open-${first}`)
    for (const dx of [0, -72]) {
      await opener.evaluate((photo) => photo.scrollIntoView({ block: 'center' }))
      const position = await page.evaluate(() => window.scrollY)
      await dragPhoto(session, opener, dx, -144)
      await expect
        .poll(() => page.evaluate(() => window.scrollY))
        .toBeGreaterThan(position)
      await expect(opener).toBeVisible()
      await expect(page.getByTestId(`lookbook-open-${second}`)).toHaveCount(0)
      await expect(page.getByTestId('community-detail')).toHaveCount(0)
    }
  })

  test('fresh touch on Previous, Next, and the current post menu works immediately after swiping', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'Touch drag uses Chromium browser input')
    const session = await page.context().newCDPSession(page)
    const navigator = page.getByTestId('community-feed-photo-browser')
    await recordTouchInput(page)
    const opener = (id: string) => navigator.getByTestId(`lookbook-open-${id}`)
    const active = navigator.getByRole('article')
    const checkActive = async (id: string) => {
      await expect(active).toHaveAttribute('id', `lookbook-card-${id}`)
      await expect(page.getByTestId('community-detail')).toHaveCount(0)
    }

    // Each deliberate tap is the next contact on the same Chromium input session.
    await dragPhoto(session, opener(first), -160)
    await checkActive(second)
    await tapWithTouch(session, navigator.getByTestId('community-feed-previous'))
    await checkActive(first)
    await expectStationaryTouch(page, 'community-feed-previous')

    await dragPhoto(session, opener(first), -160)
    await checkActive(second)
    await dragPhoto(session, opener(second), 160)
    await checkActive(first)
    await tapWithTouch(session, navigator.getByTestId('community-feed-next'))
    await checkActive(second)

    await active.getByTestId('community-card-actions').scrollIntoViewIfNeeded()
    await dragPhoto(session, opener(second), 160)
    await checkActive(first)
    await tapWithTouch(session, active.getByTestId('community-card-actions'))
    await expect(active.getByTestId(`report-button-${first}`)).toBeVisible()
    await checkActive(first)
  })

  test('controls and scoped keys retain focus at the edges and after Spotlight', async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: 'light' })
    const navigator = page.getByTestId('community-feed-photo-browser')
    const previous = navigator.getByTestId('community-feed-previous')
    const next = navigator.getByTestId('community-feed-next')
    const live = page.getByTestId('community-live-region')
    const cards = navigator.getByTestId(/^lookbook-card-calm-community-peer-/)
    const entry = page.getByTestId('community-spotlight-entry')
    await expect(cards).toHaveCount(1)
    await expect(previous).toHaveAccessibleName(/previous/i)
    await expect(next).toHaveAccessibleName(/next/i)
    await expect(previous).toBeDisabled()
    for (const button of [previous, next]) {
      const box = (await button.boundingBox())!
      expect(box.width).toBeGreaterThanOrEqual(44)
      expect(box.height).toBeGreaterThanOrEqual(44)
    }

    await next.press('Enter')
    await expect(cards).toHaveCount(1)
    await expect(cards).toHaveAttribute('data-testid', `lookbook-card-${second}`)
    await expect(live).toContainText('Blue layers')
    await expect(live.getByText(/last post/i)).toHaveCount(1)
    await expect(next).toBeFocused()
    await expect(next).toBeDisabled()
    await page.keyboard.press('ArrowRight')
    await expect(cards).toHaveAttribute('data-testid', `lookbook-card-${second}`)
    await expect(next).toBeFocused()

    await expectControlColors(previous, 'light')
    await expectControlColors(next, 'light', 'inkMuted')
    await expectControlColors(entry, 'light')
    await page.emulateMedia({ colorScheme: 'dark' })
    await expectControlColors(previous, 'dark')
    await expectControlColors(next, 'dark', 'inkMuted')
    await expectControlColors(entry, 'dark')
    await expect(cards).toHaveAttribute('data-testid', `lookbook-card-${second}`)
    await expect(next).toBeFocused()
    await expect(next).toBeDisabled()

    await page.keyboard.press('ArrowLeft')
    await expect(cards).toHaveAttribute('data-testid', `lookbook-card-${first}`)
    await expect(live).toContainText('Rain shell')
    await expect(next).toBeFocused()
    const postAction = cards.getByTestId('community-card-actions')
    await postAction.press('ArrowRight')
    await expect(cards).toHaveAttribute('data-testid', `lookbook-card-${first}`)
    await expect(postAction).toBeFocused()

    await entry.press('Enter')
    await expect(navigator).toHaveCount(0)
    const spotlight = page.getByTestId('community-spotlight-surface')
    const spotlightHeading = spotlight.getByRole('heading', { level: 2 })
    const ranked = spotlight.getByTestId(`spotlight-lookbook-card-${second}`)
    const back = spotlight.getByRole('button', { name: 'Back to Latest' })
    await expect(spotlightHeading).toBeFocused()
    await expect(ranked).toBeVisible()
    await expectControlColors(back, 'dark')

    await page.emulateMedia({ colorScheme: 'light' })
    await expectControlColors(back, 'light')
    await expect(ranked).toBeVisible()
    await expect(spotlightHeading).toBeFocused()
    await expect(navigator).toHaveCount(0)

    await back.click()
    await expect(cards).toHaveAttribute('data-testid', `lookbook-card-${first}`)
    await expect(entry).toBeFocused()
  })

  test('reaches the exact fixture deeper than twelve Next presses', async ({ page }) => {
    const feed = calmCommunityFixture(false).feed('auto')
    const [firstPhoto, targetPhoto] = feed.items
    const near = Array.from({ length: 12 }, (_, index) => ({
      ...firstPhoto!,
      id: index === 0 ? first : `nearby-photo-${index}`,
    }))
    const cursor = 'fixture-page-two'
    const requests: (string | null)[] = []
    await page.route('**/api/v1/community/feed?*', async (route) => {
      const requested = new URL(route.request().url()).searchParams.get('cursor')
      requests.push(requested)
      await route.fulfill({
        json: {
          data: {
            ...feed,
            items:
              requested === null
                ? near
                : [{ ...firstPhoto!, id: 'page-two-leading-photo' }, targetPhoto!],
            nextCursor: requested === null ? cursor : null,
          },
        },
      })
    })
    await page.reload()
    const card = await selectLatestCommunityPost(page, second, 'next', 13)
    expect(requests.filter(Boolean)).toEqual([cursor])
    await card.getByTestId(`lookbook-open-${second}`).click()
    await expect(page.getByRole('dialog', { name: 'Blue layers' })).toBeVisible()
  })

  test.describe('narrow dark screen', () => {
    test.use({ viewport: { width: 320, height: 640 }, colorScheme: 'dark' })

    test('buttons and details remain reachable at 200 percent text', async ({
      page,
    }, info) => {
      await page.addStyleTag({ content: 'html { font-size: 200% !important; }' })
      await expect(page.locator('html')).toHaveCSS('font-size', '32px')
      const navigator = page.getByTestId('community-feed-photo-browser')
      const previous = navigator.getByTestId('community-feed-previous')
      const next = navigator.getByTestId('community-feed-next')
      for (const button of [previous, next]) {
        const box = (await button.boundingBox())!
        expect(box.width).toBeGreaterThanOrEqual(44)
        expect(box.height).toBeGreaterThanOrEqual(44)
        expect(box.x).toBeGreaterThanOrEqual(0)
        expect(box.x + box.width).toBeLessThanOrEqual(320)
      }
      await expect(page.locator('html')).toHaveJSProperty('scrollWidth', 320)
      await page.screenshot({
        animations: 'disabled',
        caret: 'hide',
        path: info.outputPath('community-320-dark-200-text-actual.png'),
      })
      await next.tap()
      const photo = navigator.getByRole('img', { name: 'Illustration of blue layers.' })
      await expect(photo).toHaveCSS('object-fit', 'contain')
      const action = navigator.getByTestId('community-card-actions')
      await action.scrollIntoViewIfNeeded()
      await expect(action).toBeInViewport()
      await expect(navigator.getByTestId(`lookbook-card-${second}`)).toBeVisible()
    })
  })
})
