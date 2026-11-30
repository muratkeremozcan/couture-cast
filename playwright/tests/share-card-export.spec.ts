// Learning path Step 48: Safe branded share-card export.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-48-safe-branded-share-card-export
// Learning path Step 93: Face privacy for shared photos.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-93-face-privacy-for-shared-photos
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import pg from 'pg'
import {
  withBrowserWatermarkLock,
  browserWatermarkChecks,
  assertBrowserWatermarkEvidence,
  closedBrowserWatermarkFailure,
} from '../../scripts/lib/story68-browser-watermark.mjs'
import { COMMUNITY_AUTHORIZATION_BUDGET_MS } from '../../apps/api/src/modules/community/community-authorization-budget'
import AxeBuilder from '@axe-core/playwright'
import type {
  APIResponse,
  Locator,
  Page,
  Request,
  Response,
  Route,
  TestInfo,
} from '@playwright/test'
import {
  interceptNetworkCall as interceptPageNetworkCall,
  type InterceptNetworkCallFn,
} from '@seontechnologies/playwright-utils/intercept-network-call'
import {
  supportedLocales,
  prepareShareCardInputSchema,
  prepareShareCardResponseSchema,
  communitySponsoredFeedResponseSchema,
  resolveCommunityTargetsInputSchema,
  resolveCommunityTargetsResponseSchema,
  userProfileResponseSchema,
  type PrepareShareCardInput,
} from '@couture/api-client/contracts/http'
import { recurse } from '@seontechnologies/playwright-utils/recurse'
import { test, expect } from '../support/fixtures/share-card-fixtures'
import { selectLatestCommunityPost } from '../support/helpers/community-ui'
import {
  addFacePrivacyProbe,
  detectionStarted,
  displayedCardBytes,
  dragDownAtTop,
  drawFaceCover,
  expectCoveredCard,
  failEncoding,
  releaseDetection,
  scrollByPhotoGutter,
  setDetectionMode,
  sharedCardBytes,
  tapFaceCover,
} from '../support/share-card-face-privacy'
import {
  activateFocused,
  build,
  directory,
  downloadedDigest,
  env,
  fixture,
  identify,
  loadOwnFeed,
  modal,
  nextDownload,
  ownPhoto,
  openOwnCommunityDetail,
  previewBytes,
  proxy,
  sha256,
} from '../support/share-card-owned-runtime'
import {
  expectDialogFits,
  openForShare,
  shareEvents,
  shareStub,
  type ShareStubConfig,
} from '../support/share-card-web-share'
const cancellationWitness = (page: Page, request: Request) =>
  page
    .waitForEvent('requestfailed', {
      predicate: (failed) => failed === request,
      timeout: 5000,
    })
    .then(
      () => true,
      () => false
    )
type HandoffProbe = { inflight: Promise<unknown>[]; handoffs: number }
type HandoffProbeWindow = Window &
  typeof globalThis & { __shareCardHandoffProbe?: HandoffProbe }
// Init script. Tracks each asynchronous step a share-card save takes before its
// handoff (preparation fetch, its body read, digest) and counts download clicks.
function handoffProbe() {
  const target = window as HandoffProbeWindow
  if (target.__shareCardHandoffProbe) return
  const probe: HandoffProbe = { inflight: [], handoffs: 0 }
  target.__shareCardHandoffProbe = probe
  const preparation = (url: string) => url.endsWith('/api/v1/share-cards/prepare')
  const track = <T>(pending: Promise<T>) => {
    probe.inflight.push(
      pending.then(
        () => undefined,
        () => undefined
      )
    )
    return pending
  }
  const fetch = target.fetch
  target.fetch = (...args: Parameters<typeof fetch>) => {
    const pending = fetch.apply(target, args)
    const input = args[0]
    const url = typeof input === 'object' && 'url' in input ? input.url : String(input)
    return preparation(url) ? track(pending) : pending
  }
  // The Playwright Response type shadows the DOM one in this file.
  type BodyResponse = InstanceType<typeof target.Response>
  const body = target.Response.prototype as unknown as Record<
    string,
    (this: BodyResponse) => Promise<unknown>
  >
  for (const name of ['json', 'text', 'arrayBuffer', 'blob']) {
    const original = body[name]!
    body[name] = function (this: BodyResponse) {
      const pending = original.call(this)
      return preparation(this.url) ? track(pending) : pending
    }
  }
  const subtle = target.crypto.subtle
  const digest = subtle.digest.bind(subtle)
  subtle.digest = (...args: Parameters<SubtleCrypto['digest']>) => track(digest(...args))
  const anchor = target.HTMLAnchorElement.prototype
  // click is inherited from HTMLElement; read it as a value, then shadow it on anchors.
  const click = Object.getOwnPropertyDescriptor(target.HTMLElement.prototype, 'click')!
    .value as (this: HTMLAnchorElement) => void
  anchor.click = function (this: HTMLAnchorElement) {
    if (this.download) probe.handoffs += 1
    return click.call(this)
  }
}
// Runs in the page. Waits until every tracked step, including steps those steps
// started, has settled and a task boundary has passed, then reports handoffs.
async function settleHandoffProbe() {
  const probe = (window as HandoffProbeWindow).__shareCardHandoffProbe
  if (!probe) throw new Error('share_card_handoff_probe_missing')
  let settled = -1
  while (settled !== probe.inflight.length) {
    settled = probe.inflight.length
    await Promise.all(probe.inflight)
    await new Promise((resolve) => {
      const channel = new MessageChannel()
      channel.port1.onmessage = () => {
        channel.port1.close()
        resolve(undefined)
      }
      channel.port2.postMessage(null)
    })
  }
  return probe.handoffs
}
async function expectNoLateDownload(page: Page) {
  // A fulfilled route alone does not mean the browser has run its fetch callbacks.
  // The probe settles only after every continuation of the save path has run.
  expect(await page.evaluate(settleHandoffProbe), 'late download handoffs').toBe(0)
}
function renderCatalog(locale: string) {
  const catalog = JSON.parse(
    fs.readFileSync(
      path.resolve(`apps/api/src/modules/share-cards/assets/${locale}.json`),
      'utf8'
    )
  ) as {
    community: string
    climateBands: Record<string, string>
    watermarkRole: string
  }
  const body = [
    catalog.community,
    catalog.climateBands.temperate_dry,
    'CoutureCast',
  ].join('. ')
  return { body, watermarked: body + `. ${catalog.watermarkRole}: CoutureCast` }
}
const webCatalog = (locale: string) =>
  JSON.parse(
    fs.readFileSync(path.resolve(`apps/web/src/i18n/locales/${locale}.json`), 'utf8')
  ) as {
    shareCard: { photoPrivacyHelp: string; offline: string; retry: string }
    shareCardPrivacy: {
      manual: string
      checking: string
      secondCorner: string
      renderFailed: string
    }
    community: { notifications: { back: string; save: string } }
  }
type ProfileRead = (apiOrigin: string) => Promise<{ status: number; body: unknown }>
function pinnedWatermarkDatabase(apiOrigin: string) {
  const database = new URL(env.DATABASE_URL)
  if (
    !['127.0.0.1', 'localhost'].includes(database.hostname) ||
    !/^\/tea_community_[a-f0-9]{32}$/.test(database.pathname) ||
    !['http://127.0.0.1:4088', 'http://localhost:4088'].includes(apiOrigin) ||
    new URL(env.API_BASE_URL).origin !== apiOrigin ||
    new URL(build.EXPO_PUBLIC_API_BASE_URL).origin !== apiOrigin
  )
    throw new Error('owned_watermark_database_and_api_required')
  const verified = fs
    .readFileSync(path.join(directory, 'api.log'), 'utf8')
    .split('\n')
    .some((line) => {
      try {
        const entry = JSON.parse(line) as { code?: string; database?: string }
        return (
          entry.code === 'owned_database_verified' &&
          entry.database === database.pathname.slice(1)
        )
      } catch {
        return false
      }
    })
  if (!verified) throw new Error('effective_owned_api_database_proof_required')
  return env.DATABASE_URL
}
async function rapidWatermarkDuringRealPreparation(
  page: Page,
  open: () => Promise<void>,
  apiOrigin: string,
  readProfile: ProfileRead
) {
  const started = performance.now()
  const browser = test.info().project.name
  const record = {
    version: 1,
    browser,
    passed: false,
    code: 'browser_watermark_failed',
    phase: 'profile-before',
    elapsedMs: 0,
    heldMs: 0,
    requests: 0,
    unavailableResponses: 0,
    checks: Object.fromEntries(browserWatermarkChecks.map((check) => [check, false])),
  }
  const phase = (value: string) => {
    record.phase = value
  }
  const check = (name: string, value: boolean) => {
    record.checks[name] = value
    if (!value)
      throw new Error(
        name === 'zero503'
          ? 'browser_watermark_prepare_503'
          : name === 'threeRequests'
            ? 'browser_watermark_three_requests_required'
            : 'browser_watermark_check_failed'
      )
  }
  const requests = new Set<Request>()
  const isPreparation = (request: Request, watermark?: boolean) =>
    request.url() === `${apiOrigin}/api/v1/share-cards/prepare` &&
    (watermark === undefined ||
      prepareShareCardInputSchema.parse(request.postDataJSON()).watermark === watermark)
  const requestObserved = (request: Request) => {
    if (isPreparation(request)) requests.add(request)
  }
  const responseObserved = (response: Response) => {
    if (
      response.url() === `${apiOrigin}/api/v1/share-cards/prepare` &&
      response.status() === 503
    )
      record.unavailableResponses += 1
  }
  // playwright-utils deviation: interceptNetworkCall resolves on one request and
  // matches only URL and method; this proof counts every preparation and every 503.
  page.on('request', requestObserved)
  page.on('response', responseObserved)
  try {
    const connectionString = pinnedWatermarkDatabase(apiOrigin)
    const owner = await readProfile(apiOrigin)
    check(
      'ownerVerified',
      owner.status === 200 &&
        userProfileResponseSchema.parse(owner.body).user.id ===
          fixture.identities[0]!.appUserId
    )
    await withBrowserWatermarkLock({
      connectionString,
      // Every source read the barrier blocks runs under this API budget, and the
      // barrier's own deadline is a share of it.
      authorizationBudgetMs: COMMUNITY_AUTHORIZATION_BUDGET_MS,
      createClient: (options) => new pg.Client(options),
      onPhase: phase,
      onCheck: check,
      onHeld: (ms) => {
        record.heldMs = ms
      },
      whileLocked: async ({ signal, waitForBlocked, checkBlocked }) => {
        const live = () => {
          if (signal.aborted) throw signal.reason
        }
        // playwright-utils deviation: interceptNetworkCall cannot select a request by
        // its body, and each wait here selects the preparation by its watermark value.
        phase('initial')
        const initial = page.waitForRequest((request) => isPreparation(request, true))
        await open()
        await initial
        live()
        check('initialRequest', true)
        phase('blocked')
        await waitForBlocked()
        check('blockedSource', true)
        // Keyboard toggles skip pointer actionability waits, which keeps the held
        // window short on a slow browser.
        const checkbox = modal(page).getByRole('checkbox')
        phase('off')
        const off = page.waitForRequest((request) => isPreparation(request, false))
        await checkbox.press('Space')
        await off
        live()
        check('watermarkOff', true)
        phase('on')
        const on = page.waitForRequest((request) => isPreparation(request, true))
        await checkbox.press('Space')
        await on
        live()
        check('watermarkOn', true)
        phase('profile-after')
        check('authenticatedProfile', (await readProfile(apiOrigin)).status === 200)
        phase('blocked-after')
        check('blockedAtRelease', await checkBlocked())
      },
    })
    phase('preview')
    await expect(modal(page).getByTestId('share-card-preview')).toHaveAttribute(
      'data-loaded',
      'true'
    )
    check('previewLoaded', true)
    phase('requests')
    record.requests = requests.size
    check('threeRequests', record.requests >= 3)
    check('zero503', record.unavailableResponses === 0)
    record.passed = true
    record.code = 'ok'
    phase('complete')
  } catch (error) {
    record.code = closedBrowserWatermarkFailure(error)
    throw new Error(
      `P-WATERMARK ${record.code}; phase=${record.phase}; heldMs=${Math.round(record.heldMs)}; checks=${JSON.stringify(record.checks)}`
    )
  } finally {
    page.off('request', requestObserved)
    page.off('response', responseObserved)
    record.requests = requests.size
    record.elapsedMs = Math.max(0, performance.now() - started)
    assertBrowserWatermarkEvidence(record)
    fs.writeFileSync(
      path.join(directory, `browser-watermark-${browser}.json`),
      JSON.stringify(record, null, 2) + '\n',
      { mode: 0o600 }
    )
    const failureFile = path.join(directory, `browser-watermark-failure-${browser}.json`)
    if (!record.passed && !fs.existsSync(failureFile))
      fs.writeFileSync(failureFile, JSON.stringify(record, null, 2) + '\n', {
        mode: 0o600,
        flag: 'wx',
      })
    await test.info().attach('browser-watermark-proof', {
      body: Buffer.from(JSON.stringify(record)),
      contentType: 'application/json',
    })
  }
}

async function markDocument(page: Page) {
  const token = await page.evaluate(() => {
    const token = crypto.randomUUID()
    document.documentElement.dataset.shareCardDocument = token
    return token
  })
  return () =>
    expect(page.locator('html')).toHaveAttribute('data-share-card-document', token)
}
// One held route step: the handler records the request, signals entry and waits for
// the test to release it.
function routeGate() {
  let release!: () => void
  let enter!: () => void
  let settle!: () => void
  const gate = {
    request: undefined as Request | undefined,
    released: new Promise<void>((resolve) => {
      release = resolve
    }),
    started: new Promise<void>((resolve) => {
      enter = resolve
    }),
    finished: new Promise<void>((resolve) => {
      settle = resolve
    }),
    release: () => release(),
    enter: () => enter(),
    settle: () => settle(),
  }
  return gate
}
const detailModal = (page: Page) =>
  page.locator('[aria-labelledby="community-detail-title"]')
// The page state every open dialog shares: which dialogs are reachable, whether anything
// behind them is still inert or hidden from assistive technology, and the scroll lock.
function modalPageState(page: Page) {
  return page.evaluate(() => ({
    dialogs: Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"]')).map(
      (dialog) => ({
        labelledBy: dialog.getAttribute('aria-labelledby'),
        inert: dialog.inert,
        hidden: dialog.getAttribute('aria-hidden'),
        display: getComputedStyle(dialog).display,
      })
    ),
    background: Array.from(document.body.children)
      .filter(
        (element): element is HTMLElement =>
          element instanceof HTMLElement &&
          !element.matches('script,style,link,[role="dialog"]') &&
          (element.inert || element.getAttribute('aria-hidden') === 'true')
      )
      .map((element) => element.tagName.toLowerCase()),
    overflow: document.body.style.overflow,
  }))
}
// Opens the own post's detail, then its share dialog from inside the detail.
async function openDetailThenShare(
  page: Page,
  interceptNetworkCall: InterceptNetworkCallFn
) {
  await loadOwnFeed(page, interceptNetworkCall)
  const card = await selectLatestCommunityPost(page, fixture.postId)
  await card.getByTestId(`lookbook-open-${fixture.postId}`).click()
  const detail = detailModal(page)
  await expect(detail).toBeVisible()
  await detail.getByTestId('share-card-open').click()
  const share = modal(page)
  await expect(share.getByTestId('share-card-preview')).toHaveAttribute(
    'data-loaded',
    'true'
  )
  return { card, detail, share }
}
// Holds the next catch-up request, then simulates the tab returning to the foreground,
// which hides community content until that request verifies access again.
async function holdForegroundRevalidation(
  page: Page,
  answer: (route: Route) => Promise<void>
) {
  const gate = routeGate()
  await page.route('**/api/v1/community/events**', async (route) => {
    if (gate.request) return route.continue()
    gate.request = route.request()
    gate.enter()
    await gate.released
    try {
      await answer(route)
    } finally {
      gate.settle()
    }
  })
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await gate.started
  return gate
}
async function fulfillUnlessCancelled(route: Route, response: APIResponse) {
  try {
    await route.fulfill({ response })
  } catch (error) {
    if (
      !(error instanceof Error) ||
      !/Target closed|Request canceled|Request was aborted|already handled|Invalid InterceptionId/i.test(
        error.message
      )
    )
      throw error
  }
}
async function holdThenFulfill(
  route: Route,
  request: Request,
  gate: ReturnType<typeof routeGate>
) {
  gate.request = request
  const response = await route.fetch()
  gate.enter()
  await gate.released
  try {
    await fulfillUnlessCancelled(route, response)
  } finally {
    gate.settle()
  }
}
// The settings form loads above the page's links; click them only once it is in place.
const settingsLoaded = (page: Page) =>
  expect(page.getByRole('button', { name: 'Save settings', exact: true })).toBeVisible()
// Holds identity verification, then the preferences read, and checks that the Back link
// keeps one box and the settings region reports busy until the settings render.
async function expectStableSettingsLayout(
  page: Page,
  locale: string,
  intercept: InterceptNetworkCallFn
) {
  const copy = webCatalog(locale).community.notifications
  const verification = routeGate()
  const preferences = routeGate()
  const hold =
    (gate: ReturnType<typeof routeGate>) => async (route: Route, request: Request) => {
      if (!gate.request) {
        gate.request = request
        gate.enter()
        await gate.released
      }
      await route.continue()
    }
  const heldSession = intercept({
    method: 'GET',
    url: '**/api/v1/user/profile',
    handler: hold(verification),
  })
  const heldPreferences = intercept({
    method: 'GET',
    url: '**/api/v1/community/notification-preferences',
    handler: hold(preferences),
  })
  await page.goto('/notification-settings')
  const back = page.getByRole('link', { name: copy.back, exact: true })
  const region = page.getByRole('main')
  const boxes = []
  try {
    await heldSession
    await verification.started
    await expect(back).toBeVisible()
    await expect(region).toHaveAttribute('aria-busy', 'true')
    boxes.push(await back.boundingBox())
    verification.release()
    await heldPreferences
    await preferences.started
    await expect(region).toHaveAttribute('aria-busy', 'true')
    boxes.push(await back.boundingBox())
  } finally {
    verification.release()
    preferences.release()
  }
  await expect(page.getByRole('button', { name: copy.save, exact: true })).toBeVisible()
  await expect(region).not.toHaveAttribute('aria-busy')
  boxes.push(await back.boundingBox())
  // The form's place is held while identity and settings load, so links never move.
  expect(boxes, `${locale} Back link box while verifying, loading and loaded`).toEqual([
    boxes[0],
    boxes[0],
    boxes[0],
  ])
  return back
}
for (const locale of supportedLocales)
  test.describe(locale, () => {
    test.use({ locale })
    test('P-POST P-PHOTO-PREVIEW P-LOCALE: exact localized labels, privacy help and unclipped layout', async ({
      context,
      page,
      interceptNetworkCall,
    }, info) => {
      // Share sits beside Download, and its preparation answers preview_changed so the
      // stale layout is measured with every action this dialog can show.
      const { preview, dialog, share } = await openForShare(
        context,
        page,
        interceptNetworkCall,
        { canShare: true, outcomes: ['resolve'] },
        (route) =>
          route.fulfill({
            status: 409,
            json: {
              code: 'preview_changed',
              statusCode: 409,
              message: 'preview_changed',
            },
          })
      )
      await expect(preview).toHaveAttribute('alt', renderCatalog(locale).watermarked)
      await expect(
        dialog.getByText(webCatalog(locale).shareCard.photoPrivacyHelp, { exact: true })
      ).toBeVisible()
      expect(sha256(await previewBytes(preview))).toBe(
        await preview.getAttribute('data-sha256')
      )
      for (const width of [1440, 390]) {
        await page.setViewportSize({ width, height: 1100 })
        await expect(dialog.getByTestId('share-card-save')).toBeVisible()
        await expect(dialog).toHaveJSProperty(
          'scrollWidth',
          await dialog.evaluate((el) => el.clientWidth)
        )
        await page.screenshot({
          path: info.outputPath(`${locale}-${width}.png`),
        })
      }
      // In every locale the stale alert and Refresh still fit short desktop viewports,
      // so focusing Refresh never scrolls the dialog.
      await page.setViewportSize({ width: 1366, height: 768 })
      await activateFocused(share)
      await expect(dialog.getByTestId('share-card-recovery')).toBeFocused()
      await expectDialogFits(page, dialog, info, 'stale')
    })
    test('P-WATERMARK: OFF then ON returns the original approved digest', async ({
      context,
      page,
      interceptNetworkCall,
      apiRequest,
    }) => {
      const member = await identify(context)
      const readProfile: ProfileRead = (apiOrigin) =>
        apiRequest({
          method: 'GET',
          baseUrl: apiOrigin,
          path: '/api/v1/user/profile',
          headers: { Authorization: `Bearer ${member.access_token}` },
          retryConfig: { maxRetries: 0 },
        })
      const { preview, dialog } = await ownPhoto(
        page,
        interceptNetworkCall,
        locale === 'en-US'
          ? (open, origin) =>
              rapidWatermarkDuringRealPreparation(page, open, origin, readProfile)
          : undefined
      )
      const labels = renderCatalog(locale)
      await expect(preview).toHaveAttribute('alt', labels.watermarked)
      const digest = await preview.getAttribute('data-sha256')
      await dialog.getByRole('checkbox').uncheck()
      await expect(preview).toHaveAttribute('alt', labels.body)
      await expect(preview).toHaveAttribute('data-loaded', 'true')
      await dialog.getByRole('checkbox').check()
      await expect(preview).toHaveAttribute('data-sha256', digest!)
      await expect(preview).toHaveAttribute('data-loaded', 'true')
      await expect(preview).toHaveAttribute('alt', labels.watermarked)
    })
    test('P-DOWNLOAD-BYTES: the downloaded file is the approved preview PNG', async ({
      context,
      page,
      interceptNetworkCall,
    }, info) => {
      await identify(context)
      const { preview, dialog } = await ownPhoto(page, interceptNetworkCall)
      const bytes = await previewBytes(preview)
      const downloaded = nextDownload(page)
      await dialog.getByTestId('share-card-save').click()
      const download = await downloaded
      expect(download.suggestedFilename()).toBe('couturecast-card.png')
      const file = info.outputPath('couturecast-card.png')
      await download.saveAs(file)
      expect(fs.readFileSync(file)).toEqual(Buffer.from(bytes))
      expect(sha256(fs.readFileSync(file))).toBe(
        await preview.getAttribute('data-sha256')
      )
    })
    test('P-A11Y: axe-clean dialog, keyboard Save keeps focus, opener and fallback focus return', async ({
      context,
      page,
      interceptNetworkCall,
    }) => {
      await identify(context)
      const { opener, preview, dialog } = await ownPhoto(page, interceptNetworkCall)
      expect(
        (
          await new AxeBuilder({ page })
            .include('[aria-labelledby="share-card-title"]')
            .analyze()
        ).violations
      ).toEqual([])
      const downloaded = nextDownload(page)
      await activateFocused(dialog.getByTestId('share-card-save'))
      await downloaded
      await expect(dialog.getByTestId('share-card-save')).toBeFocused()
      await page.keyboard.press('Escape')
      await expect(opener).toBeFocused()
      await opener.click()
      await expect(preview).toHaveAttribute('data-loaded', 'true')
      await opener.evaluate((el) => el.setAttribute('disabled', ''))
      await page.keyboard.press('Escape')
      await expect(detailModal(page).getByTestId('app-top-bar-back')).toBeFocused()
    })
  })
async function openFacePrivacyCard(
  page: Page,
  intercept: InterceptNetworkCallFn,
  options: {
    answer?: (
      route: Route,
      request: Request,
      input: PrepareShareCardInput
    ) => Promise<void>
    shareOutcomes?: ShareStubConfig['outcomes']
  } = {}
) {
  const context = page.context()
  await page.setViewportSize({ width: 390, height: 844 })
  await identify(context)
  await context.addInitScript<ShareStubConfig>(shareStub, {
    canShare: true,
    outcomes: options.shareOutcomes ?? ['resolve'],
  })
  const preparations: PrepareShareCardInput[] = []
  const prepare = intercept({
    method: 'POST',
    url: '**/api/v1/share-cards/prepare',
    handler: async (route, request) => {
      // The strict contract verifies that covers, edited bytes and detector output stay local.
      const input = prepareShareCardInputSchema.parse(request.postDataJSON())
      preparations.push(input)
      if (options.answer) await options.answer(route, request, input)
      else await route.continue()
    },
  })
  const { preview, dialog, opener } = await ownPhoto(page, intercept)
  await prepare
  const button = (name: string) => dialog.getByRole('button', { name, exact: true })
  return {
    preview,
    dialog,
    opener,
    preparations,
    share: dialog.getByTestId('share-card-share'),
    download: dialog.getByTestId('share-card-save'),
    area: dialog.getByTestId('share-card-cover-area'),
    hide: button('Hide faces'),
    editorHeading: dialog.getByRole('heading', { name: 'Hide faces', exact: true }),
    editedHeading: dialog.getByRole('heading', { name: 'Edited preview', exact: true }),
    placement: button('Cover placement'),
    edit: button('Edit covers'),
    original: button('Use original'),
    review: button('Review covers'),
    undo: button('Undo last cover'),
    retry: button('Retry preview'),
    status: (text: string) => dialog.getByRole('status').filter({ hasText: text }),
  }
}

async function captureFacePrivacyState(
  page: Page,
  dialog: Locator,
  info: TestInfo,
  state: 'manual' | 'reviewed' | 'failure'
) {
  expect(
    (
      await new AxeBuilder({ page })
        .include('[aria-labelledby="share-card-title"]')
        .analyze()
    ).violations
  ).toEqual([])
  // Only the synthetic share dialog enters evidence. The rest of the signed-in page stays private.
  const surface = dialog.locator(':scope > div')
  try {
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme })
      await surface.screenshot({
        animations: 'disabled',
        scale: 'css',
        path: path.join(
          directory,
          `web-face-privacy-${info.project.name}-${state}-${colorScheme}.png`
        ),
      })
    }
  } finally {
    await page.emulateMedia({ colorScheme: null })
  }
}

test('P-FACE-PRIVACY-BYTES: reviewed automatic covers reach Share and Download at phone width', async ({
  context,
  page,
  interceptNetworkCall,
}, info) => {
  await addFacePrivacyProbe(context, 'both')
  await context.addInitScript(handoffProbe)
  let saveFailure: 'stale' | 'ordinary' | null = 'stale'
  let workerFixture: Buffer | undefined
  const card = await openFacePrivacyCard(page, interceptNetworkCall, {
    answer: async (route, _, input) => {
      if (input.purpose === 'save' && saveFailure) {
        const status = saveFailure === 'stale' ? 409 : 503
        const code = saveFailure === 'stale' ? 'preview_changed' : 'service_unavailable'
        return route.fulfill({
          status,
          json: { code, statusCode: status, message: code },
        })
      }
      if (!workerFixture || input.purpose !== 'preview') return route.continue()
      const response = await route.fetch()
      const card = prepareShareCardResponseSchema.parse(await response.json())
      const headers = response.headers()
      delete headers['content-length']
      delete headers['content-encoding']
      return route.fulfill({
        response,
        headers,
        json: {
          data: {
            ...card.data,
            pngBase64: workerFixture.toString('base64'),
            sha256: sha256(workerFixture),
          },
        },
      })
    },
  })
  const original = await displayedCardBytes(card.preview)
  const baseSha = sha256(original)
  await expect(card.download).toBeEnabled()
  await card.hide.click()
  await expect(card.download).toBeDisabled()
  await expect(card.share).toBeDisabled()
  await card.review.click()
  await expect(card.download).toBeEnabled()
  await expect(card.editedHeading).toBeFocused()

  await test.step('refresh a stale edited Download and clear an ordinary save error when editing', async () => {
    await card.download.click()
    const refresh = card.dialog.getByRole('button', {
      name: 'Refresh preview',
      exact: true,
    })
    await expect(refresh).toBeVisible()
    await expect(card.original).toBeVisible()
    await expect(card.download).toBeDisabled()
    await expect(card.share).toBeDisabled()
    await expectNoLateDownload(page)
    await refresh.click()
    await expect(card.editorHeading).toBeFocused()
    await expect(card.download).toBeDisabled()
    await expect(card.share).toBeDisabled()
    await expect(card.dialog.getByTestId('share-card-recovery')).toHaveCount(0)
    await card.review.click()
    await expect(card.editedHeading).toBeFocused()

    saveFailure = 'ordinary'
    const reviewed = await displayedCardBytes(card.preview)
    await card.download.click()
    await expect(
      card.dialog.getByRole('button', { name: 'Try again', exact: true })
    ).toBeVisible()
    expect((await displayedCardBytes(card.preview)).equals(reviewed)).toBe(true)
    await expectNoLateDownload(page)
    await card.edit.click()
    await expect(card.dialog.getByRole('alert')).toHaveCount(0)
    await expect(card.dialog.getByTestId('share-card-recovery')).toHaveCount(0)
    await expect(card.download).toBeDisabled()
    await expect(card.share).toBeDisabled()
    await card.review.click()
    await expect(card.editedHeading).toBeFocused()
    saveFailure = null
  })

  for (const action of [
    card.edit,
    card.download,
    card.share,
    card.dialog.getByTestId('share-card-cancel'),
  ]) {
    await page.keyboard.press('Tab')
    await expect(action).toBeFocused()
  }
  const approved = await displayedCardBytes(card.preview)
  await expect(card.dialog).toHaveJSProperty(
    'scrollWidth',
    await card.dialog.evaluate((dialog) => dialog.clientWidth)
  )
  await card.preview.scrollIntoViewIfNeeded()
  await expect(card.preview).toBeInViewport()
  await captureFacePrivacyState(page, card.dialog, info, 'reviewed')

  const downloaded = nextDownload(page)
  await card.download.click()
  const file = info.outputPath('face-privacy-download.png')
  await (await downloaded).saveAs(file)
  const download = fs.readFileSync(file)
  expect(download.equals(approved)).toBe(true)
  await expectCoveredCard(download, original, [0, 1])

  await card.share.click()
  const [shared] = await recurse(
    () => sharedCardBytes(page),
    (files) => files.length === 1
  )
  expect(shared).toMatchObject({ name: 'couturecast-card.png', type: 'image/png' })
  expect(shared!.bytes.equals(approved)).toBe(true)
  const composition = {
    source: { kind: 'community_post', postId: fixture.postId },
    locale: 'en-US',
    watermark: true,
  }
  expect(card.preparations).toEqual(
    ['preview', 'save', 'preview', 'save', 'save', 'share'].map((purpose) =>
      purpose === 'preview'
        ? { ...composition, purpose }
        : { ...composition, purpose, expectedSha256: baseSha }
    )
  )
  const events = await recurse(
    () => shareEvents(page),
    (events) => events.length === 1
  )
  expect(events).toEqual([
    {
      client: 'web',
      target: 'unknown',
      outcome: 'handed_off',
      duration_ms: expect.any(Number),
      locale: 'en-US',
    },
  ])

  await test.step('a rejected native detector uses the packaged same-origin worker', async () => {
    // Public-domain StyleGAN portraits at the two locations used by the device probe.
    // https://commons.wikimedia.org/wiki/File:Woman_1.jpg
    // https://commons.wikimedia.org/wiki/File:Man_2.jpg
    workerFixture = fs.readFileSync(
      path.resolve('playwright/support/fixtures/share-card-worker-portraits.png')
    )
    await card.original.click()
    await card.dialog.getByRole('checkbox').uncheck()
    await expect(card.preview).toHaveAttribute('data-sha256', sha256(workerFixture))
    await expect(card.preview).toHaveAttribute('data-loaded', 'true')
    await page.evaluate(() => {
      Object.defineProperty(window, 'FaceDetector', {
        configurable: true,
        value: class {
          detect() {
            throw new DOMException(
              'Native detector backend unavailable',
              'NotSupportedError'
            )
          }
        },
      })
    })
    const requests: { url: URL; method: string }[] = []
    const record = (request: Request) =>
      requests.push({ url: new URL(request.url()), method: request.method() })
    const leavesLoopback = (url: URL) =>
      ['http:', 'https:'].includes(url.protocol) &&
      !['127.0.0.1', 'localhost'].includes(url.hostname)
    const blockExternal = (route: Route) => route.abort('blockedbyclient')
    await context.route(leavesLoopback, blockExternal)
    context.on('request', record)
    try {
      const workerReady = page.waitForEvent('worker')
      await card.hide.click()
      const worker = new URL((await workerReady).url())
      const origin = new URL(page.url()).origin
      expect(worker.origin).toBe(origin)
      expect(worker.pathname).toMatch(/^\/_next\/static\//)
      await expect(card.status('2 covers placed.')).toHaveCount(1)
      await card.review.click()
      await expect(card.editedHeading).toBeFocused()
      await expect(card.download).toBeEnabled()
      expect((await displayedCardBytes(card.preview)).equals(workerFixture)).toBe(false)
      expect(
        requests.filter(({ url }) => leavesLoopback(url)).map(({ url }) => url.origin)
      ).toEqual([])
      const modelRequests = requests.filter(({ url }) =>
        url.pathname.startsWith('/share-card-model/')
      )
      expect(
        modelRequests.every(
          ({ url, method }) => url.origin === origin && method === 'GET'
        )
      ).toBe(true)
      expect(modelRequests.length).toBeLessThanOrEqual(2)
      if (info.project.name === 'chromium') {
        expect(
          modelRequests.map(({ url }) => url.pathname.split('/').at(-1)).sort()
        ).toEqual(['group1-shard1of1.bin', 'model.json'])
      }
    } finally {
      context.off('request', record)
      await context.unroute(leavesLoopback, blockExternal)
    }
  })
})

test('P-FACE-PRIVACY-FALLBACK: a missed face, missing detector and encoding failure recover locally', async ({
  browser,
}, info) => {
  const context = await browser.newContext({
    hasTouch: true,
    baseURL: info.project.use.baseURL,
    locale: 'en-US',
  })
  try {
    await addFacePrivacyProbe(context, 'partial')
    const page = await context.newPage()
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    const card = await openFacePrivacyCard(
      page,
      (options) => interceptPageNetworkCall({ ...options, page }),
      { shareOutcomes: ['NotAllowedError', 'resolve'] }
    )
    const copy = webCatalog('en-US').shareCardPrivacy
    const original = await displayedCardBytes(card.preview)
    await card.hide.click()
    await card.review.click()
    await expect(card.download).toBeEnabled()
    const partial = await displayedCardBytes(card.preview)
    await expectCoveredCard(partial, original, [0])
    await card.share.click()
    await expect(card.dialog.getByTestId('share-card-feedback')).toContainText(
      /tap share again/i
    )
    expect((await sharedCardBytes(page))[0]?.bytes.equals(partial)).toBe(true)

    await card.edit.click()
    await tapFaceCover(page, card.area, 1)
    await expect(card.download).toBeDisabled()
    await expect(card.share).toBeDisabled()
    await card.review.click()
    await expect(card.download).toBeEnabled()
    const reviewed = await displayedCardBytes(card.preview)
    await card.share.click()
    const shown = await recurse(
      () => sharedCardBytes(page),
      (files) => files.length === 2
    )
    expect(shown[1]?.bytes.equals(reviewed)).toBe(true)
    await expectCoveredCard(shown[1]!.bytes, original, [0, 1])
    const downloaded = nextDownload(page)
    await card.download.click()
    const file = info.outputPath('face-privacy-manual-download.png')
    await (await downloaded).saveAs(file)
    await expectCoveredCard(fs.readFileSync(file), original, [0, 1])
    await card.original.click()
    await expect(card.hide).toBeFocused()
    await expect(card.download).toBeEnabled()
    expect((await displayedCardBytes(card.preview)).equals(original)).toBe(true)

    await setDetectionMode(page, 'missing')
    await card.hide.click()
    await expect(card.editorHeading).toBeFocused()
    await expect(card.placement).toBeEnabled()
    await expect(card.status(copy.manual)).toHaveCount(1)
    await expect(card.placement).toHaveAccessibleDescription(/cover/i)
    await expect(card.download).toBeDisabled()
    await expect(card.share).toBeDisabled()
    await captureFacePrivacyState(page, card.dialog, info, 'manual')
    await page.keyboard.press('Tab')
    await expect(card.placement).toBeFocused()
    await expect(card.placement.getByTestId('share-card-cover-cursor')).toBeVisible()
    await page.keyboard.press('Enter')
    await expect(card.status(copy.secondCorner)).toHaveCount(1)
    await expect(card.undo).toBeEnabled()
    await page.keyboard.press('Escape')
    await expect(card.dialog).toBeVisible()
    await expect(card.undo).toBeDisabled()
    await page.keyboard.press('Enter')
    await page.keyboard.press('Shift+ArrowRight')
    await page.keyboard.press('Shift+ArrowDown')
    await page.keyboard.press('Space')
    await expect(card.review).toBeEnabled()
    await card.undo.click()
    await expect(card.review).toBeDisabled()

    // Move before either corner using the same controls available to mobile assistive input.
    const disclosure = card.dialog.getByRole('button', { name: 'Move placement marker' })
    await expect(disclosure).toHaveAttribute('aria-expanded', 'false')
    await activateFocused(disclosure)
    await expect(disclosure).toHaveAttribute('aria-expanded', 'true')
    await expect(card.placement.getByTestId('share-card-cover-cursor')).toBeVisible()
    const movement = card.dialog.getByRole('group', { name: 'Move placement marker' })
    const direction = (name: string) =>
      movement.getByRole('button', { name: `Move marker ${name}` })
    const left = direction('left')
    const right = direction('right')
    const up = direction('up')
    const down = direction('down')
    await left.focus()
    for (const button of [left, right, up, down]) {
      await expect(button).toBeFocused()
      const box = await button.boundingBox()
      expect(box?.width).toBeGreaterThanOrEqual(44)
      expect(box?.height).toBeGreaterThanOrEqual(44)
      if (button !== down) await page.keyboard.press('Tab')
    }
    await left.dispatchEvent('click', { detail: 0 })
    await up.dispatchEvent('click', { detail: 0 })
    await expect(card.status('Position 50% across, 50% down.')).toHaveCount(1)
    await expect(card.status('0 covers placed.')).toHaveCount(1)
    await expect(card.status(copy.secondCorner)).toHaveCount(0)
    await expect(card.undo).toBeDisabled()

    // The named control records each moved corner through standard button activation.
    const markCorner = movement.getByRole('button', { name: 'Mark corner', exact: true })
    await markCorner.click()
    await expect(card.status(copy.secondCorner)).toHaveCount(1)
    await right.dispatchEvent('click', { detail: 0 })
    await down.dispatchEvent('click', { detail: 0 })
    await expect(card.status('Position 54% across, 54% down.')).toHaveCount(1)
    await down.focus()
    await page.keyboard.press('Tab')
    await expect(markCorner).toBeFocused()
    await markCorner.click()
    await expect(card.review).toBeEnabled()
    await expect(card.status('1 cover placed.')).toHaveCount(1)
    await activateFocused(card.undo)
    await expect(card.undo).toBeDisabled()
    await expect(card.placement).toBeFocused()
    await expect(card.status('0 covers placed.')).toHaveCount(1)

    const surface = card.dialog.getByTestId('layer-body')
    const cancel = card.dialog.getByTestId('share-card-cancel')
    if (info.project.name === 'chromium') {
      await dragDownAtTop(page, card.area, surface)
      await expect(card.dialog).toBeVisible()
      await expect(card.status('1 cover placed.')).toHaveCount(1)
      await card.undo.click()
      await expect(card.status('0 covers placed.')).toHaveCount(1)
      await page.setViewportSize({ width: 390, height: 600 })
      const largeText = await page.addStyleTag({
        content: 'html { font-size: 150% !important; }',
      })
      await scrollByPhotoGutter(
        page,
        card.dialog.getByTestId('share-card-photo-gutter'),
        surface,
        cancel
      )
      await expect(card.dialog).toBeVisible()
      await expect(card.undo).toBeDisabled()
      await largeText.evaluate((style) => (style as HTMLStyleElement).remove())
    }
    await page.setViewportSize({ width: 320, height: 600 })
    const zoomedText = await page.addStyleTag({
      content: 'html { font-size: 200% !important; }',
    })
    const geometry = await surface.evaluate((panel) => {
      const left = panel.getBoundingClientRect().left + panel.clientLeft
      const right = left + panel.clientWidth
      const overflow = Array.from(
        panel.querySelectorAll('button, label, p, img, [role="group"]')
      ).flatMap((node) => {
        const box = node.getBoundingClientRect()
        if (!box.width || (box.left >= left - 0.5 && box.right <= right + 0.5)) return []
        return [
          {
            element:
              node.getAttribute('data-testid') ??
              node.getAttribute('aria-label') ??
              node.textContent?.trim().slice(0, 60) ??
              node.tagName,
            left: Math.round(box.left - left),
            right: Math.round(box.right - left),
          },
        ]
      })
      return { clientWidth: panel.clientWidth, scrollWidth: panel.scrollWidth, overflow }
    })
    expect(geometry.scrollWidth, JSON.stringify(geometry)).toBe(geometry.clientWidth)
    const watermark = card.dialog.getByRole('checkbox', {
      name: 'Show watermark',
      exact: true,
    })
    await watermark.scrollIntoViewIfNeeded()
    await expect(watermark).toBeInViewport({ ratio: 1 })
    const watermarkFit = await watermark.evaluate((checkbox) => {
      const label = checkbox.closest('label')!
      const panel = label.closest<HTMLElement>('[data-testid="layer-body"]')!
      const left = panel.getBoundingClientRect().left + panel.clientLeft
      const right = left + panel.clientWidth
      const box = label.getBoundingClientRect()
      const labelContents = document.createRange()
      labelContents.selectNodeContents(label)
      return {
        label: box.left >= left - 0.5 && box.right <= right + 0.5,
        contents: Array.from(labelContents.getClientRects()).every(
          (part) =>
            !part.width || (part.left >= box.left - 0.5 && part.right <= box.right + 0.5)
        ),
      }
    })
    expect(watermarkFit).toEqual({ label: true, contents: true })
    await expect(disclosure).toHaveAttribute('aria-expanded', 'true')
    await markCorner.scrollIntoViewIfNeeded()
    await expect(markCorner).toBeInViewport({ ratio: 1 })
    await cancel.scrollIntoViewIfNeeded()
    await expect(cancel).toBeInViewport({ ratio: 1 })
    await zoomedText.evaluate((style) => (style as HTMLStyleElement).remove())
    await page.setViewportSize({ width: 390, height: 844 })

    await failEncoding(page, true)
    await drawFaceCover(page, card.area, 0)
    await expect(card.retry).toBeFocused()
    const error = card.dialog.getByRole('alert')
    await expect(error).toHaveCount(1)
    await expect(error).toHaveText(copy.renderFailed)
    await expect(card.download).toBeDisabled()
    await expect(card.share).toBeDisabled()
    await expect(card.undo).toBeEnabled()
    await expect(card.original).toBeVisible()
    await expect(card.dialog.getByTestId('share-card-cancel')).toBeVisible()
    await captureFacePrivacyState(page, card.dialog, info, 'failure')
    await failEncoding(page, false)
    await activateFocused(card.retry)
    await expect(card.review).toBeFocused()
    await card.review.click()
    await expect(card.download).toBeEnabled()
    await expectCoveredCard(await displayedCardBytes(card.preview), original, [0])
    await card.edit.click()
    await card.undo.click()
    await expect(card.download).toBeDisabled()
    await expect(card.share).toBeDisabled()
    await card.original.click()

    await setDetectionMode(page, 'empty')
    await card.hide.click()
    await expect(card.area).toBeVisible()
    await expect(card.status(copy.manual)).toHaveCount(1)
    await expect(card.download).toBeDisabled()
    await expect(card.share).toBeDisabled()
    await tapFaceCover(page, card.area, 1)
    await card.review.click()
    await expect(card.download).toBeEnabled()
    await expectCoveredCard(await displayedCardBytes(card.preview), original, [1])
    await card.original.click()
    await expect(card.share).toBeEnabled()
    await card.share.click()
    const files = await recurse(
      () => sharedCardBytes(page),
      (files) => files.length === 3
    )
    expect(files[2]?.bytes.equals(original)).toBe(true)
    expect(card.preparations.map(({ purpose }) => purpose)).toEqual([
      'preview',
      'share',
      'share',
      'save',
      'share',
    ])
    expect(errors).toEqual([])
  } finally {
    await context.close()
  }
})

test('P-FACE-PRIVACY-STALE: composition changes and denied authorization stop old edited handoffs', async ({
  context,
  page,
  interceptNetworkCall,
}) => {
  await addFacePrivacyProbe(context, 'held')
  await context.addInitScript(handoffProbe)
  const gate = routeGate()
  const heldWatermark = routeGate()
  let denyShare = true
  const card = await openFacePrivacyCard(page, interceptNetworkCall, {
    answer: async (route, request, input) => {
      if (input.purpose === 'preview' && !input.watermark && !heldWatermark.request)
        return holdThenFulfill(route, request, heldWatermark)
      if (input.purpose !== 'share') return route.continue()
      if (!denyShare) return holdThenFulfill(route, request, gate)
      denyShare = false
      await route.fulfill({
        status: 403,
        json: { statusCode: 403, message: 'Guardian consent was revoked' },
      })
    },
  })
  const watermark = card.dialog.getByRole('checkbox')
  const copy = webCatalog('en-US').shareCardPrivacy
  const original = await displayedCardBytes(card.preview)
  const previous = sha256(original)
  try {
    await test.step('returning to the current watermark abandons the pending alternate image', async () => {
      await watermark.uncheck()
      await heldWatermark.started
      await expect(card.download).toBeDisabled()
      const cancelled = cancellationWitness(page, heldWatermark.request!)
      await watermark.check()
      heldWatermark.release()
      await heldWatermark.finished
      expect(await cancelled).toBe(true)
      await expect(card.preview).toHaveAttribute('data-sha256', previous)
      await expect(card.preview).toHaveAttribute('data-loaded', 'true')
      await expect(card.download).toBeEnabled()
      await expect(card.share).toBeEnabled()
      expect((await displayedCardBytes(card.preview)).equals(original)).toBe(true)
    })

    await card.hide.click()
    await recurse(() => detectionStarted(page), Boolean)
    await expect(card.status(copy.checking)).toHaveCount(1)
    await drawFaceCover(page, card.area, 1)
    await card.review.click()
    const manuallyApproved = await displayedCardBytes(card.preview)
    await expectCoveredCard(manuallyApproved, original, [1])
    await releaseDetection(page)
    await expect(card.editedHeading).toBeFocused()
    await expect(card.share).toBeEnabled()
    expect((await displayedCardBytes(card.preview)).equals(manuallyApproved)).toBe(true)

    await card.original.click()
    await setDetectionMode(page, 'held')
    await card.hide.click()
    await recurse(() => detectionStarted(page), Boolean)
    await setDetectionMode(page, 'missing')
    await watermark.uncheck()
    await expect(card.preview).not.toHaveAttribute('data-sha256', previous)
    await expect(card.placement).toBeEnabled()
    const current = await displayedCardBytes(card.preview)
    await releaseDetection(page)
    // One manual cover on the new composition leaves the first face visible. If an
    // earlier detector result committed, the pixel oracle would find that face covered.
    await expect(card.download).toBeDisabled()
    await expect(card.share).toBeDisabled()
    await drawFaceCover(page, card.area, 1)
    await card.review.click()
    await expect(card.share).toBeEnabled()
    await expectCoveredCard(await displayedCardBytes(card.preview), current, [1])

    await test.step('foreground revalidation requires a fresh edited review', async () => {
      const sameDocument = await markDocument(page)
      const revalidation = await holdForegroundRevalidation(page, (route) =>
        route.continue()
      )
      try {
        await expect(card.dialog).toHaveCount(0)
      } finally {
        revalidation.release()
      }
      await revalidation.finished
      await expect(card.dialog).toBeVisible()
      await sameDocument()
      await expect(card.original).toBeVisible()
      await expect(card.placement).toBeEnabled()
      await expect(card.download).toBeDisabled()
      await expect(card.share).toBeDisabled()
      await expectNoLateDownload(page)
      expect(await sharedCardBytes(page)).toEqual([])
      await drawFaceCover(page, card.area, 1)
      await card.review.click()
      await expect(card.share).toBeEnabled()
      await expectCoveredCard(await displayedCardBytes(card.preview), current, [1])
    })

    await card.share.click()
    await expect(card.dialog.getByRole('alert')).toBeVisible()
    await expectNoLateDownload(page)
    expect(await sharedCardBytes(page)).toEqual([])
    await card.dialog.getByTestId('share-card-cancel').click()
    await expect(card.dialog).toHaveCount(0)

    await card.opener.click()
    await expect(card.preview).toHaveAttribute('data-loaded', 'true')
    await card.hide.click()
    await drawFaceCover(page, card.area, 1)
    await card.review.click()
    await expect(card.share).toBeEnabled()
    await card.share.click()
    await gate.started
    const control = await context.newPage()
    try {
      await control.goto('/notification-settings')
      await settingsLoaded(control)
      await expect(card.dialog).toBeVisible()
      const sameDocument = await markDocument(page)
      const signOut = control.getByRole('button', { name: 'Sign out', exact: true })
      await expect(signOut).toBeEnabled()
      const cancelled = cancellationWitness(page, gate.request!)
      await signOut.click()
      await control.waitForURL('/')
      await expect(card.dialog).toHaveCount(0)
      await sameDocument()
      gate.release()
      await gate.finished
      expect(await cancelled).toBe(true)
      await expectNoLateDownload(page)
      expect(await sharedCardBytes(page)).toEqual([])
    } finally {
      await control.close()
    }
  } finally {
    await releaseDetection(page)
    heldWatermark.release()
    gate.release()
  }
})

test('P-BOOTSTRAP: the rebuilt own feed post is verified before the initial feed response arrives', async ({
  context,
  page,
  interceptNetworkCall,
}) => {
  await identify(context)
  let release!: () => void
  const released = new Promise<void>((resolve) => {
    release = resolve
  })
  let feeds = 0
  let ownedResolution: Promise<boolean> | undefined
  const resolved = (response: Response) => {
    if (
      response.status() !== 200 ||
      new URL(response.url()).pathname !== '/api/v1/community/targets/resolve'
    )
      return
    const input = resolveCommunityTargetsInputSchema.safeParse(
      response.request().postDataJSON()
    )
    if (
      !input.success ||
      !input.data.targets.some(
        (target) => target.key === fixture.postId && target.postId === fixture.postId
      )
    )
      return
    ownedResolution = response
      .json()
      .then((body: unknown) => {
        const parsed = resolveCommunityTargetsResponseSchema.safeParse(body)
        return (
          parsed.success &&
          parsed.data.data.targets.some(
            (target) => target.key === fixture.postId && target.status === 'available'
          )
        )
      })
      .catch(() => false)
  }
  let checkFirstReplay!: (verified: boolean) => void
  const firstReplay = new Promise<boolean>((resolve) => {
    checkFirstReplay = resolve
  })
  let replayObserved = false
  const replayStarted = (request: Request) => {
    const url = new URL(request.url())
    if (
      replayObserved ||
      url.pathname !== '/api/v1/community/events' ||
      !url.searchParams.has('cursor')
    )
      return
    replayObserved = true
    // Freeze the resolution already observed at the first cursor request. A later
    // reconnect must prove its own recovery without satisfying this bootstrap check.
    const beforeReplay = ownedResolution ?? Promise.resolve(false)
    void beforeReplay.then((verified) => {
      checkFirstReplay(verified)
      if (verified) release()
    })
  }
  page.on('response', resolved)
  page.on('request', replayStarted)
  // Retain both real API responses. Deliver the bootstrap rebuild first so its
  // target validation cannot borrow the initial feed's committed React state.
  await page.route('**/api/v1/community/feed?*', async (route) => {
    if (++feeds !== 1) return route.continue()
    const response = await route.fetch()
    await released
    await route.fulfill({ response })
  })
  try {
    const opened = ownPhoto(page, interceptNetworkCall)
    void opened.catch(() => undefined)
    await expect(
      firstReplay,
      'owned target resolved before the first cursor request'
    ).resolves.toBe(true)
    const { preview } = await opened
    expect(feeds).toBeGreaterThanOrEqual(2)
    expect(sha256(await previewBytes(preview))).toBe(
      await preview.getAttribute('data-sha256')
    )
  } finally {
    release()
    page.off('response', resolved)
    page.off('request', replayStarted)
    await page.unrouteAll({ behavior: 'wait' })
  }
})
test('P-FOREIGN P-IDENTITY: a second genuine account has no export action or access to former member source', async ({
  context,
  page,
  interceptNetworkCall,
  apiRequest,
}) => {
  const secondary = await identify(context, 1)
  const profile = interceptNetworkCall({ method: 'GET', url: '**/api/v1/user/profile' })
  const feed = interceptNetworkCall({ method: 'GET', url: '**/api/v1/community/feed*' })
  await page.goto('/community')
  const verified = await profile
  expect(verified.status).toBe(200)
  expect(userProfileResponseSchema.parse(verified.responseJson).user.id).toBe(
    fixture.identities[1]!.appUserId
  )
  const listed = await feed
  expect(listed.status).toBe(200)
  expect(listed.request?.headers().authorization).toBe(`Bearer ${secondary.access_token}`)
  const item = communitySponsoredFeedResponseSchema
    .parse(listed.responseJson)
    .data.items.find(({ id }) => id === fixture.postId)
  expect(item?.author.isSelf).toBe(false)
  const foreign = await selectLatestCommunityPost(page, fixture.postId)
  // Reactions render only for a signed-in viewer, the same gate as the export action.
  await expect(
    foreign.locator(`[data-testid$="community-reactions-${fixture.postId}"]`)
  ).toBeVisible()
  await foreign.getByTestId(`lookbook-open-${fixture.postId}`).click()
  const detail = detailModal(page)
  await expect(detail).toBeVisible()
  await expect(detail.getByTestId('share-card-open')).toHaveCount(0)
  const { status, body } = await apiRequest({
    method: 'POST',
    baseUrl: env.API_BASE_URL,
    path: '/api/v1/share-cards/prepare',
    headers: { Authorization: `Bearer ${secondary.access_token}` },
    body: {
      source: { kind: 'community_post', postId: fixture.postId },
      locale: 'en-US',
      watermark: true,
      purpose: 'preview',
    },
    retryConfig: { maxRetries: 0 },
  })
  expect(status).toBe(404)
  expect(body).not.toHaveProperty('data')
})
test('P-REVALIDATE P-DOWNLOAD-ERROR: final conflict and handoff error retain the approved preview, and Retry downloads it', async ({
  context,
  page,
  interceptNetworkCall,
}, info) => {
  await identify(context)
  let conflict = true
  let refresh: ReturnType<typeof routeGate> | null = null
  let retry: ReturnType<typeof routeGate> | null = null
  const purposes: string[] = []
  // Body-dependent authorization and a deferred handoff need a route handler.
  const prepareRoute = interceptNetworkCall({
    url: '**/api/v1/share-cards/prepare',
    handler: async (route, request) => {
      const input = prepareShareCardInputSchema.parse(request.postDataJSON())
      purposes.push(input.purpose)
      const gate = input.purpose === 'preview' ? refresh : retry
      if (input.purpose === 'save' && conflict)
        await route.fulfill({
          status: 409,
          json: {
            code: 'preview_changed',
            statusCode: 409,
            message: 'preview_changed',
          },
        })
      else if (gate && !gate.request) await holdThenFulfill(route, request, gate)
      else await route.continue()
    },
  })
  const { dialog, preview } = await ownPhoto(page, interceptNetworkCall)
  await prepareRoute
  const digest = await preview.getAttribute('data-sha256')
  await activateFocused(dialog.getByTestId('share-card-save'))
  await expect(dialog.getByRole('alert')).toContainText('changed')
  await expect(dialog.getByTestId('share-card-save')).toBeFocused()
  await expect(dialog.getByTestId('share-card-save')).toHaveAttribute(
    'aria-disabled',
    'true'
  )
  await expect(preview).toHaveAttribute('data-sha256', digest!)
  conflict = false
  const recovery = dialog.getByTestId('share-card-recovery')
  await expect(recovery).toHaveText('Refresh preview')
  const refreshGate = routeGate()
  refresh = refreshGate
  try {
    await activateFocused(recovery)
    await refreshGate.started
    await expect(recovery).toBeFocused()
  } finally {
    refreshGate.release()
  }
  await expect(preview).toHaveAttribute('data-loaded', 'true')
  await expect(recovery).toHaveCount(0)
  await expect(dialog.getByTestId('share-card-save')).toBeFocused()
  await page.evaluate(() => {
    const original = URL.createObjectURL.bind(URL)
    URL.createObjectURL = () => {
      URL.createObjectURL = original
      throw new Error('observable_handoff_failure')
    }
  })
  const downloads: string[] = []
  page.on('download', (item) => downloads.push(item.suggestedFilename()))
  await activateFocused(dialog.getByTestId('share-card-save'))
  await expect(dialog.getByRole('alert')).toContainText('Something went wrong')
  await expect(preview).toHaveAttribute('data-loaded', 'true')
  const retryButton = dialog.getByRole('button', { name: 'Try again', exact: true })
  const retried = nextDownload(page)
  const retryGate = routeGate()
  retry = retryGate
  try {
    await activateFocused(retryButton)
    await retryGate.started
    await expect(retryButton).toBeFocused()
  } finally {
    retryGate.release()
  }
  const download = await retried
  expect(download.suggestedFilename()).toBe('couturecast-card.png')
  expect(await downloadedDigest(download, info.outputPath('retried.png'))).toBe(digest)
  expect(purposes).toEqual(['preview', 'save', 'preview', 'save', 'save'])
  await expect(retryButton).toHaveCount(0)
  await expect(dialog.getByTestId('share-card-save')).toBeFocused()
  await expect(preview).toHaveAttribute('data-sha256', digest!)
  await page.keyboard.press('Escape')
  await expect(dialog).not.toBeVisible()
  expect(downloads).toEqual(['couturecast-card.png'])
})

test('P-MODAL-STACK: detail and share dialogs resume in order after foreground revalidation and release the page when closed', async ({
  context,
  page,
  interceptNetworkCall,
}) => {
  await identify(context)
  const { card, detail, share } = await openDetailThenShare(page, interceptNetworkCall)
  const open = (await modalPageState(page)).dialogs
  expect(open.find((d) => d.labelledBy === 'share-card-title')).toMatchObject({
    inert: false,
    hidden: null,
  })
  expect(open.find((d) => d.labelledBy === 'community-detail-title')).toMatchObject({
    inert: true,
    hidden: 'true',
  })

  const revalidation = await holdForegroundRevalidation(page, (route) => route.continue())
  await expect(share).toHaveCount(0)
  await expect(detail).toBeHidden()
  revalidation.release()
  await revalidation.finished

  // Both come back together; the share dialog is the one that is reachable.
  await expect(share).toBeVisible()
  await expect(detail).toHaveAttribute('aria-hidden', 'true')
  const resumed = await modalPageState(page)
  expect(resumed.dialogs.find((d) => d.labelledBy === 'share-card-title')).toMatchObject({
    inert: false,
    hidden: null,
  })
  expect(
    resumed.dialogs.find((d) => d.labelledBy === 'community-detail-title')
  ).toMatchObject({ inert: true, hidden: 'true' })
  expect(resumed.overflow).toBe('hidden')

  // Escape closes the share dialog first, then the detail.
  await page.keyboard.press('Escape')
  await expect(share).toHaveCount(0)
  await expect(detail).toBeVisible()
  await expect(detail).not.toHaveAttribute('aria-hidden', 'true')
  expect((await modalPageState(page)).overflow).toBe('hidden')
  // Focus returns to the control inside the detail that opened the share dialog.
  await expect(detail.getByTestId('share-card-open')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(detail).toHaveCount(0)
  // Revalidation remounted the card that opened the detail; focus returns to its
  // replacement on the same surface.
  await expect(card.getByTestId(`lookbook-open-${fixture.postId}`)).toBeFocused()

  // The shell is interactive again and the scroll lock is gone.
  expect(await modalPageState(page)).toEqual({
    dialogs: [],
    background: [],
    overflow: '',
  })
  // Opened and closed again with no revalidation in between, focus returns to the
  // card control that opened the detail.
  const invoker = card.getByTestId(`lookbook-open-${fixture.postId}`)
  await invoker.click()
  await expect(detailModal(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(detailModal(page)).toHaveCount(0)
  await expect(invoker).toBeFocused()
})

test('P-MODAL-STACK: access denied during foreground revalidation removes both dialogs and releases the page', async ({
  context,
  page,
  interceptNetworkCall,
}) => {
  await identify(context)
  const { detail, share } = await openDetailThenShare(page, interceptNetworkCall)
  const revalidation = await holdForegroundRevalidation(page, (route) =>
    route.fulfill({
      status: 403,
      json: { code: 'forbidden', statusCode: 403, message: 'forbidden' },
    })
  )
  revalidation.release()
  await revalidation.finished
  await expect(share).toHaveCount(0)
  await expect(detail).toHaveCount(0)
  expect(await modalPageState(page)).toEqual({
    dialogs: [],
    background: [],
    overflow: '',
  })
})

test('P-OUTFIT P-CANCEL: all persisted scenarios render, and reopening retains each composition', async ({
  context,
  page,
  interceptNetworkCall,
}) => {
  const member = await identify(context)
  const profileGate = routeGate()
  const heldProfile = interceptNetworkCall({
    url: '**/api/v1/user/profile',
    handler: async (route) => {
      profileGate.enter()
      await profileGate.released
      await route.continue()
    },
  })
  const ritual = interceptNetworkCall({ method: 'GET', url: '**/api/v1/ritual?*' })
  await page.goto('/')
  try {
    await heldProfile
    await profileGate.started
    await expect(page.getByTestId('share-card-open')).toHaveCount(0)
  } finally {
    profileGate.release()
  }
  const ritualCall = await ritual
  expect(ritualCall.status).toBe(200)
  expect(ritualCall.request?.headers().authorization).toBe(
    `Bearer ${member.access_token}`
  )
  const live = page.getByTestId('home-live-outfit')
  await expect(live).toBeVisible()
  await live.getByTestId('today-outfit-details').click()
  for (const label of ['Before school', 'Midday', 'Going out']) {
    const scenario = live.getByRole('button', { name: label, exact: true })
    await scenario.click()
    await expect(scenario).toHaveAttribute('aria-pressed', 'true')
    const opener = live.getByTestId('share-card-open')
    await opener.click()
    const preview = modal(page).getByTestId('share-card-preview')
    await expect(preview).toHaveAttribute('data-loaded', 'true')
    await expect(preview).toHaveAttribute('alt', new RegExp(`^Outfit\\. ${label}\\.`))
    await expect(modal(page).getByRole('button', { name: 'Hide faces' })).toHaveCount(0)
    const digest = await preview.getAttribute('data-sha256')
    await page.keyboard.press('Escape')
    await expect(modal(page)).not.toBeVisible()
    await opener.click()
    await expect(preview).toHaveAttribute('data-loaded', 'true')
    await expect(preview).toHaveAttribute('data-sha256', digest!)
    await page.keyboard.press('Escape')
    await expect(modal(page)).not.toBeVisible()
  }
})
test('P-OFFLINE: a community card refuses export offline and keeps its composition through the reconnect resync', async ({
  context,
  page,
  interceptNetworkCall,
}, info) => {
  await identify(context)
  const { preview, dialog } = await ownPhoto(page, interceptNetworkCall)
  // A non-default composition shows that the reconnect keeps the member's choices.
  await dialog.getByRole('checkbox').uncheck()
  await expect(preview).toHaveAttribute('alt', renderCatalog('en-US').body)
  await expect(preview).toHaveAttribute('data-loaded', 'true')
  const digest = await preview.getAttribute('data-sha256')
  const copy = webCatalog('en-US').shareCard
  const saved = interceptNetworkCall({
    method: 'POST',
    url: '**/api/v1/share-cards/prepare',
  })
  // Reconnecting re-verifies community access, which hides the feed and its cards
  // until this catch-up resolves the rendered posts again.
  const caughtUp = interceptNetworkCall({
    method: 'POST',
    url: '**/api/v1/community/targets/resolve',
  })
  await context.setOffline(true)
  try {
    await dialog.getByTestId('share-card-save').click()
    await expect(dialog.getByRole('alert')).toHaveText(copy.offline)
    await expect(preview).toHaveAttribute('data-sha256', digest!)
  } finally {
    await context.setOffline(false)
  }
  expect((await caughtUp).status).toBe(200)
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('checkbox')).not.toBeChecked()
  await expect(preview).toHaveAttribute('data-loaded', 'true')
  await expect(preview).toHaveAttribute('data-sha256', digest!)
  const downloaded = nextDownload(page)
  await dialog.getByTestId('share-card-save').click()
  const download = await downloaded
  const authorization = await saved
  expect(authorization.status).toBe(200)
  expect(prepareShareCardInputSchema.parse(authorization.requestJson)).toMatchObject({
    purpose: 'save',
    watermark: false,
    expectedSha256: digest,
  })
  expect(await downloadedDigest(download, info.outputPath('community.png'))).toBe(digest)
})
test('P-OFFLINE: an outfit card refuses export offline, keeps its preview, and the same member retry downloads it', async ({
  context,
  page,
  interceptNetworkCall,
}, info) => {
  await identify(context)
  const ritual = interceptNetworkCall({ method: 'GET', url: '**/api/v1/ritual?*' })
  await page.goto('/')
  expect((await ritual).status).toBe(200)
  const live = page.getByTestId('home-live-outfit')
  await expect(live).toBeVisible()
  await live.getByTestId('today-outfit-details').click()
  await live.getByTestId('share-card-open').click()
  const dialog = modal(page)
  const preview = dialog.getByTestId('share-card-preview')
  await expect(preview).toHaveAttribute('data-loaded', 'true')
  const digest = await preview.getAttribute('data-sha256')
  const copy = webCatalog('en-US').shareCard
  // Observes the next preparation; an offline Save that reached the network would
  // resolve this with a failed request before the online retry.
  const saved = interceptNetworkCall({
    method: 'POST',
    url: '**/api/v1/share-cards/prepare',
  })
  await context.setOffline(true)
  try {
    await dialog.getByTestId('share-card-save').click()
    await expect(dialog.getByRole('alert')).toHaveText(copy.offline)
    await expect(preview).toHaveAttribute('data-sha256', digest!)
  } finally {
    await context.setOffline(false)
  }
  const downloaded = nextDownload(page)
  await dialog.getByRole('button', { name: copy.retry, exact: true }).click()
  const download = await downloaded
  const authorization = await saved
  expect(authorization.status).toBe(200)
  expect(prepareShareCardInputSchema.parse(authorization.requestJson)).toMatchObject({
    purpose: 'save',
    expectedSha256: digest,
  })
  expect(download.suggestedFilename()).toBe('couturecast-card.png')
  expect(await downloadedDigest(download, info.outputPath('retried.png'))).toBe(digest)
  await expect(dialog.getByRole('alert')).toHaveCount(0)
  await expect(preview).toHaveAttribute('data-sha256', digest!)
})
test('P-CANCEL P-IDENTITY: an open dialog drops its held preview across same-document cross-tab sign-out and account switch', async ({
  context,
  page,
  interceptNetworkCall,
}) => {
  await identify(context)
  await context.addInitScript(handoffProbe)
  const gate = routeGate()
  const heldPreview = interceptNetworkCall({
    url: '**/api/v1/share-cards/prepare',
    handler: async (route, request) => {
      if (gate.request) await route.continue()
      else await holdThenFulfill(route, request, gate)
    },
  })
  await page.goto('/community')
  const sameDocument = await markDocument(page)
  const detail = await openOwnCommunityDetail(page)
  const opener = detail.getByTestId('share-card-open')
  await expect(opener).toBeVisible()
  const downloads: string[] = []
  page.on('download', (d) => downloads.push(d.suggestedFilename()))
  await opener.click()
  const { request: heldRequest } = await heldPreview
  await gate.started
  await expect(modal(page)).toBeVisible()
  const control = await context.newPage()
  try {
    await control.goto('/notification-settings')
    await settingsLoaded(control)
    // The original document and open dialog receive Supabase's real storage event.
    await expect(modal(page)).toBeVisible()
    const cancelled = cancellationWitness(page, heldRequest!)
    await control.getByRole('button', { name: 'Sign out', exact: true }).click()
    await control.waitForURL('/')
    await expect(
      page.getByTestId('community-detail').getByTestId('share-card-open')
    ).toHaveCount(0)
    await sameDocument()
    gate.release()
    await gate.finished
    expect(await cancelled, 'former member preview request was cancelled').toBe(true)
    await expectNoLateDownload(page)
    await expect(page.getByTestId('share-card-preview')).toHaveCount(0)
    await control.goto('/notification-settings')
    await control.getByRole('link', { name: 'Sign in', exact: true }).click()
    const since = Date.now()
    const account = fixture.identities[1]!
    await control.getByLabel('Email', { exact: true }).fill(account.email)
    await control.getByRole('button', { name: 'Send sign-in code', exact: true }).click()
    await expect(
      control.getByText('Check your email for the sign-in code.', {
        exact: true,
      })
    ).toBeVisible()
    const code = JSON.parse(
      fs.readFileSync(
        path.join(
          proxy.otpDir,
          createHash('sha256').update(account.email).digest('hex') + '.json'
        ),
        'utf8'
      )
    ) as { issuedAt: number; code: string }
    expect(code.issuedAt).toBeGreaterThanOrEqual(since)
    const switched = interceptNetworkCall({
      method: 'GET',
      url: '**/api/v1/user/profile',
    })
    await control.getByLabel('Email code', { exact: true }).fill(code.code)
    await control.getByRole('button', { name: 'Verify code', exact: true }).click()
    await control.waitForURL('/')
    const switchedProfile = await switched
    const switchedBearer = await control.evaluate(
      () =>
        (
          JSON.parse(localStorage.getItem('couturecast.auth-session')!) as {
            access_token: string
          }
        ).access_token
    )
    // The profile is private and never stored, so every engine reads it fresh for the
    // new bearer; its JWT subject and the profile both name the second account.
    expect(switchedProfile.request?.headers().authorization).toBe(
      `Bearer ${switchedBearer}`
    )
    expect(
      (
        JSON.parse(
          Buffer.from(switchedBearer.split('.')[1]!, 'base64url').toString('utf8')
        ) as { sub: string }
      ).sub
    ).toBe(account.authUserId)
    expect(switchedProfile.status).toBe(200)
    expect(switchedProfile.response?.headers()['cache-control']).toBe('private, no-store')
    expect(userProfileResponseSchema.parse(switchedProfile.responseJson).user.id).toBe(
      account.appUserId
    )
    await sameDocument()
    await expect(page.getByTestId('share-card-preview')).toHaveCount(0)
    await expect(
      page.getByTestId('community-detail').getByTestId('share-card-open')
    ).toHaveCount(0)
    expect(downloads).toEqual([])
  } finally {
    gate.release()
    await control.close()
  }
})

test('P-CANCEL-SAVE: closing during held save authorization prevents browser handoff and retains composition', async ({
  browser,
  context,
  page,
  interceptNetworkCall,
}) => {
  await identify(context)
  await context.addInitScript(handoffProbe)
  let hold: ReturnType<typeof routeGate> | null = null
  const prepareRoute = interceptNetworkCall({
    url: '**/api/v1/share-cards/prepare',
    handler: async (route, request) => {
      const gate = hold
      const input = prepareShareCardInputSchema.parse(request.postDataJSON())
      if (input.purpose !== 'save' || !gate || gate.request) await route.continue()
      else await holdThenFulfill(route, request, gate)
    },
  })
  const back = await expectStableSettingsLayout(page, 'en-US', interceptNetworkCall)
  for (const [locale, width] of [
    ['en-US', 375],
    ['de-DE', 1440],
    ['de-DE', 375],
  ] as const) {
    const variant = await browser.newContext({
      locale,
      viewport: { width, height: 1100 },
      baseURL: test.info().project.use.baseURL,
    })
    try {
      await identify(variant)
      const variantPage = await variant.newPage()
      await expectStableSettingsLayout(variantPage, locale, (options) =>
        interceptPageNetworkCall({ ...options, page: variantPage })
      )
    } finally {
      await variant.close()
    }
  }
  const sameDocument = await markDocument(page)
  await back.click()
  await expect(page).toHaveURL('/')
  await sameDocument()
  await page.getByRole('link', { name: 'Community', exact: true }).click()
  await expect(page).toHaveURL('/community')
  const { opener, preview, dialog } = await ownPhoto(page, null)
  await prepareRoute
  const digest = await preview.getAttribute('data-sha256')
  const closeGate = routeGate()
  hold = closeGate
  const downloads: string[] = []
  page.on('download', (download) => downloads.push(download.suggestedFilename()))
  try {
    await dialog.getByTestId('share-card-save').click()
    await closeGate.started
    const cancelled = cancellationWitness(page, closeGate.request!)
    await page.keyboard.press('Escape')
    await expect(dialog).not.toBeVisible()
    await expect(opener).toBeFocused()
    closeGate.release()
    await closeGate.finished
    expect(await cancelled, 'closed save authorization request was cancelled').toBe(true)
  } finally {
    closeGate.release()
  }
  await expectNoLateDownload(page)
  await opener.click()
  await expect(preview).toHaveAttribute('data-loaded', 'true')
  await expect(preview).toHaveAttribute('data-sha256', digest!)
  await expect(dialog.getByRole('alert')).toHaveCount(0)
  expect(downloads).toEqual([])
  await page.keyboard.press('Escape')
  hold = null
  await opener.click()
  await expect(preview).toHaveAttribute('data-loaded', 'true')
  await expect(dialog).not.toContainText('Saving')
  const navigationGate = routeGate()
  hold = navigationGate
  try {
    await dialog.getByTestId('share-card-save').click()
    await navigationGate.started
    const navigationCancelled = cancellationWitness(page, navigationGate.request!)
    const layerUrl = page.url()
    // Share and post detail each own a same-URL history entry.
    await page.goBack()
    await expect(dialog).not.toBeVisible()
    expect(page.url(), 'back closed the layer without leaving the page').toBe(layerUrl)
    await expect(detailModal(page)).toBeVisible()
    await expect(opener).toBeFocused()
    navigationGate.release()
    await navigationGate.finished
    expect(
      await navigationCancelled,
      'closed save authorization request was cancelled'
    ).toBe(true)
    await page.goBack()
    await expect(detailModal(page)).toHaveCount(0)
    expect(page.url(), 'back closed the detail without leaving the page').toBe(layerUrl)
    await page.goBack()
    await expect(page).toHaveURL('/')
    await sameDocument()
  } finally {
    navigationGate.release()
  }
  await expectNoLateDownload(page)
  await sameDocument()
  expect(downloads).toEqual([])
})
