// Learning path Step 65: Signed-in shell without flashes.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-65-signed-in-shell-without-flashes
// Story CC-7.7 test owner (TEA): 7.7-E2E-001..008, AC1 to AC5 and spec D1 to D5, D7.
// Test design: _bmad-output/test-artifacts/test-design-7-7-signed-in-shell-without-flashes.md.
// Owner walk 2026-11-21: Home cold load at phone width scored 0.574 with the signed-out sample
// outfit replaced by the member's. This is the PR-gate budget that keeps it fixed: Chromium at
// 390 x 844, every tab cold and in a scripted tab switch, against fixed empty, populated and
// delayed responses (helpers/shell-fixtures.ts). The meter (helpers/layout-shift-meter.ts) sums
// every layout-shift entry, the ones after input included, over the whole transition; above 0.1
// fails and names what moved. The production measurement is the .prod.spec.ts beside this file.
// Story CC-7.12 (Step 69): Looks opens on Saved (look and capsule tiles) or, with nothing saved,
// on Ideas with the empty line.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-96-diagnose-signed-in-looks-canary-timeouts
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-98-keep-weather-in-looks-ideas-without-the-full-ritual
import {
  selectCommunityClimate,
  selectLatestCommunityPost,
} from '../support/helpers/community-ui'
import { randomUUID } from 'node:crypto'
import type { Page } from '@playwright/test'
import type { InterceptNetworkCallFn } from '@seontechnologies/playwright-utils/intercept-network-call'
import { recurse } from '@seontechnologies/playwright-utils/recurse'
import { createMemberLookbook } from '@couture/utils'
import { expect, test } from '../support/fixtures/merged-fixtures'
import { seedWebSession } from '../support/helpers/commerce-session'
import {
  describeShifts,
  firstRectMove,
  installMeter,
  isSettled,
  meterNow,
  readMeter,
  readSettleDiagnostics,
  settleMemberLooks,
  settleTransition,
  shiftScore,
  SHELL_METER_CONFIG,
  sightings,
  sightingsBeforeReady,
  textSightings,
  trackInflight,
  type MeterSnapshot,
} from '../support/helpers/layout-shift-meter'
import { localE2EAccessToken } from '../support/helpers/local-e2e-token'
import {
  holdIdeasResponse,
  observeIdeasRequest,
} from '../support/helpers/looks-transport-witness'
import {
  closeCommunitySocket,
  SHELL_PROFILE_NAME,
  createShellRouter,
  DELAY_MS,
  ownerMarker,
  SHELL_CAPSULE_ID,
  SHELL_SAVED_LOOK_ID,
  type ShellMode,
  type ShellScreen,
} from '../support/helpers/shell-fixtures'

const BUDGET = 0.1

test.use({
  authSessionEnabled: false,
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 3,
  isMobile: true,
  hasTouch: true,
})

const TABS: Record<ShellScreen, { path: string; nav: string }> = {
  home: { path: '/', nav: 'bottom-nav-home' },
  closet: { path: '/wardrobe', nav: 'bottom-nav-wardrobe' },
  // Story CC-7.11 D1: the Looks tab joins the CC-7.7 shift budget.
  looks: { path: '/looks', nav: 'bottom-nav-looks' },
  community: { path: '/community', nav: 'bottom-nav-community' },
  profile: { path: '/settings', nav: 'bottom-nav-settings' },
}
const SCREENS = Object.keys(TABS) as ShellScreen[]
const SIGNED_OUT_CONTENT = [
  'home-demo-outfit',
  'guest-preview-entry',
  'landing-sign-in',
  'landing-sign-up',
]

async function openShell(
  page: Page,
  interceptNetworkCall: InterceptNetworkCallFn,
  options: {
    mode: ShellMode
    screen: ShellScreen
    signedIn: boolean
    memberId?: string
    /** Members whose Home outfit text the meter watches for in every frame. */
    watchMembers?: string[]
    /** Other strings the meter watches for in the rendered text every frame. */
    watchText?: string[]
    /** Extra delay per read (shell-fixtures `hold`). */
    hold?: Partial<Record<string, number>>
    /**
     * Sign in the way a returning member arrives: a stored session the head script reads as
     * `pending`, verified by the profile read, instead of the fixture bearer that is a member at
     * first paint.
     */
    storedSession?: boolean
    readOnly?: boolean
    currentWeather?: Parameters<typeof createShellRouter>[0]['currentWeather']
    /** Let a named SDK read go to the loopback HTTP witness. */
    upstreamRead?: string
  }
) {
  const memberId = options.memberId ?? `shell-${randomUUID()}`
  let active = options.screen
  const router = createShellRouter({
    mode: options.mode,
    screen: () => active,
    requireBearer: options.signedIn,
    hold: options.hold,
    currentWeather: options.currentWeather,
  })
  // Declared before navigation: every read the tabs make is served from here.
  void interceptNetworkCall({
    url: '**/api/v1/**',
    handler: (route, request) => {
      if (options.readOnly && request.method() !== 'GET') return route.abort()
      return options.upstreamRead &&
        new URL(request.url()).pathname === options.upstreamRead
        ? route.fallback()
        : router.handler(route, request)
    },
  })
  await closeCommunitySocket(page)
  await installMeter(page, {
    ...SHELL_METER_CONFIG,
    watchText: [
      ...(options.watchMembers ?? []).map(ownerMarker),
      ...(options.watchText ?? []),
    ],
  })
  if (options.storedSession) await seedStoredSession(page, memberId)
  else if (options.signedIn) await seedWebSession(page, localE2EAccessToken(memberId))
  return {
    router,
    memberId,
    setScreen: (screen: ShellScreen) => {
      active = screen
    },
  }
}

/**
 * A stored Supabase session in this browser and no verified bearer yet: the shape a returning
 * member's tab has before the app verifies it (`landing-session.ts` names it `pending`). The
 * access token is a local fixture bearer, so the profile verification read is served by the
 * fixtures for this member; it expires in an hour, so no refresh call leaves the browser.
 */
async function seedStoredSession(page: Page, memberId: string) {
  const now = Math.floor(Date.now() / 1000)
  const session = {
    access_token: localE2EAccessToken(memberId),
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: now + 3600,
    refresh_token: `shell-refresh-${memberId}`,
    user: {
      id: memberId,
      aud: 'authenticated',
      role: 'authenticated',
      email: 'shell-member@example.test',
      app_metadata: {},
      user_metadata: {},
      created_at: '2026-11-20T12:00:00.000Z',
    },
  }
  await page.addInitScript(
    ({ key, value }) => {
      if (window.location.origin !== 'null') window.localStorage.setItem(key, value)
    },
    { key: 'couturecast.auth-session', value: JSON.stringify(session) }
  )
}

function expectWithinBudget(snapshot: MeterSnapshot, fromMs: number, label: string) {
  const score = shiftScore(snapshot.shifts, fromMs)
  expect(
    score,
    `${label}: shift score ${score.toFixed(4)} over ${BUDGET}\n` +
      describeShifts(snapshot.shifts, fromMs).join('\n')
  ).toBeLessThanOrEqual(BUDGET)
}

/** AC2: the header and tab bar hold their position over the whole transition. */
function expectShellStill(snapshot: MeterSnapshot, fromMs: number, label: string) {
  for (const key of ['header', 'nav'] as const) {
    expect(
      firstRectMove(snapshot.frames, key, fromMs),
      `${label}: ${key} moved`
    ).toBeNull()
  }
}

function expectUnknownReadsNone(router: ReturnType<typeof createShellRouter>) {
  expect(
    router.unknown().filter((request) => request.startsWith('GET ')),
    'reads this spec does not stub: add them to helpers/shell-fixtures.ts'
  ).toEqual([])
  expect(router.unauthenticated(), 'member reads sent without the bearer').toEqual([])
}

/**
 * Codex P2-10: a ready gate alone does not prove the member loaded (a failed session also opens
 * it). Each tab shows content only the member's own stubbed reads produce, and the session
 * resolved to the member. Fixtures refuse member reads without a bearer, so none of this can
 * come from a lost session.
 */
async function expectMemberContent(
  page: Page,
  screen: ShellScreen,
  mode: ShellMode,
  memberId: string
) {
  await expect(page.locator('html')).toHaveAttribute('data-session', 'member')
  const empty = mode === 'empty'
  if (screen === 'home') {
    if (empty) await expect(page.getByTestId('member-sample-outfit')).toBeVisible()
    else if (mode === 'ritual-503')
      await expect(page.getByTestId('home-outfit-retry')).toBeVisible()
    else
      await expect(page.getByTestId('home-live-outfit')).toContainText(
        ownerMarker(memberId)
      )
  }
  if (screen === 'closet') {
    // Story CC-7.11 D4: no setup banner above the grid; an empty closet opens on its Add.
    if (empty) await expect(page.getByTestId('closet-empty-state')).toBeVisible()
    else await expect(page.getByTestId('garment-card-shell-garment-1')).toBeVisible()
  }
  if (screen === 'looks') {
    // Story CC-7.12 D1: Looks opens on Saved when the member has a saved look or capsule, and on
    // Ideas with one line when there is none.
    const first = page.getByTestId('looks-first-content')
    if (empty || mode === 'guardian-pending') {
      await expect(page.getByTestId('looks-segment-ideas')).toHaveAttribute(
        'aria-selected',
        'true'
      )
      await expect(first).toContainText('Save a look to see it here')
    } else {
      await expect(page.getByTestId('looks-segment-saved')).toHaveAttribute(
        'aria-selected',
        'true'
      )
      await expect(
        first.getByTestId(`saved-look-card-${SHELL_SAVED_LOOK_ID}`)
      ).toBeVisible()
      await expect(
        first.getByTestId(`looks-capsule-card-${SHELL_CAPSULE_ID}`)
      ).toBeVisible()
    }
  }
  if (screen === 'community') {
    if (empty) await expect(page.getByTestId('community-feed-empty')).toBeVisible()
    else await expect(page.getByTestId('lookbook-card-shell-look-1')).toBeVisible()
  }
  if (screen === 'profile')
    await expect(page.getByTestId('profile-account-row')).toContainText(
      SHELL_PROFILE_NAME
    )
}

const firstReadyAt = (snapshot: MeterSnapshot, screen: ShellScreen, fromMs: number) =>
  snapshot.frames.find((frame) => frame.t >= fromMs && frame.ready.includes(screen))?.t ??
  null

test.describe('Step 98 Ideas transport deadline @local-lane', () => {
  test.use({ trace: 'off', video: 'off', screenshot: 'off' })

  for (const hold of ['headers', 'body'] as const) {
    test(`[P0] 98-E2E-001 default Ideas cancels the upstream weather ${hold} hold`, async ({
      context,
      page,
      baseURL,
      interceptNetworkCall,
    }, testInfo) => {
      const path = '/api/v1/ritual/weather'
      const { router, memberId } = await openShell(page, interceptNetworkCall, {
        mode: 'empty',
        screen: 'looks',
        signedIn: true,
        storedSession: true,
        readOnly: true,
        upstreamRead: path,
      })
      const inflight = trackInflight(page, (url) =>
        new URL(url).pathname.startsWith('/api/')
      )
      const observed = await observeIdeasRequest(page, path, inflight.count)
      if (!baseURL) throw new Error('The isolated shell requires a web origin')
      const upstream = await holdIdeasResponse(hold, memberId, new URL(baseURL).origin)
      let settledAt: number | null = null
      try {
        // playwright-utils deviation: context routing keeps the read-only policy and sends the
        // original Chromium request to a real socket. A fixture fetch owns a different transport.
        await context.route('**/*', (route) => {
          const request = route.request()
          if (request.method() !== 'GET') return route.abort()
          const url = new URL(request.url())
          return url.pathname === path
            ? route.fallback({ url: `${upstream.origin}${url.pathname}${url.search}` })
            : route.fallback()
        })
        await page.goto(TABS.looks.path)
        await expectMemberContent(page, 'looks', 'empty', memberId)
        await expect(page.getByTestId('member-lookbook')).toBeVisible()
        await recurse(() => Promise.resolve(upstream.received()), Boolean, {
          timeout: 5_000,
          log: false,
        })
        if (hold === 'body')
          await recurse(() => Promise.resolve(observed.receivedHeaders()), Boolean, {
            timeout: 5_000,
            log: false,
          })
        expect(inflight.diagnostics().map(({ routeClass }) => routeClass)).toContain(
          'weather'
        )

        const snapshot = await settleMemberLooks(page, inflight, testInfo)
        settledAt = Math.round(snapshot.now)
        expect(snapshot.now).toBeLessThanOrEqual(25_000)
        await recurse(() => Promise.resolve(upstream.closed()), Boolean, {
          timeout: 2_000,
          log: false,
        })
        const lifetime = await observed.signalLifetimeMs()
        expect(
          lifetime,
          'the SDK signal fired on the 16-second deadline'
        ).toBeGreaterThanOrEqual(15_500)
        expect(lifetime).toBeLessThan(19_000)
        expect(observed.terminal()).toMatchObject({ event: 'failed', pending: 0 })
        expect(upstream.lifetimeMs()).toBeGreaterThanOrEqual(15_500)
        expect(upstream.lifetimeMs()).toBeLessThan(19_000)
        await expect(page.getByTestId('lookbook-weather-reason')).toHaveText(
          /outer layer|mild/i
        )
        await expectMemberContent(page, 'looks', 'empty', memberId)
        expect(router.calls('ritual')).toBe(0)
        expectWithinBudget(snapshot, 0, 'member Ideas after the upstream deadline')
        expect(sightings(snapshot.frames, SIGNED_OUT_CONTENT, 0)).toEqual({})
        expectUnknownReadsNone(router)
      } finally {
        const upstreamLifetimeMs = upstream.lifetimeMs()
        upstream.close()
        const looks = await readSettleDiagnostics(page, 'looks').catch(() => null)
        await testInfo.attach('ideas-transport-witness', {
          body: JSON.stringify({
            routeClass: 'weather',
            hold,
            firstReadyMs: looks?.firstReadyMs ?? null,
            signalLifetimeMs: await observed.signalLifetimeMs().catch(() => null),
            upstreamLifetimeMs,
            receivedHeaders: observed.receivedHeaders(),
            terminal: observed.terminal(),
            settledAt,
          }),
          contentType: 'application/json',
        })
      }
    })
  }
})

test.describe('7.7 signed-in shell layout shift at 390 x 844 @local-lane', () => {
  for (const mode of ['empty', 'populated', 'delayed'] as const) {
    for (const screen of SCREENS) {
      test(`[P0] 7.7-E2E-001/003/004 member ${screen} cold load, ${mode}: within ${BUDGET}, shell still, no signed-out content`, async ({
        page,
        interceptNetworkCall,
      }) => {
        const { router, memberId } = await openShell(page, interceptNetworkCall, {
          mode,
          screen,
          signedIn: true,
        })

        await page.goto(TABS[screen].path)
        if (mode === 'delayed') {
          // D1: while the reads are pending the body is a busy placeholder (DELAY_MS still runs).
          await expect(page.getByTestId('screen-placeholder').first()).toBeVisible()
          await expect(page.getByTestId('screen-placeholder').first()).toHaveAttribute(
            'aria-busy',
            'true'
          )
        }
        const snapshot = await settleTransition(page, {
          screen,
          fromMs: 0,
          inflight: router.inflight,
        })

        expectWithinBudget(snapshot, 0, `${screen} ${mode}`)
        expectShellStill(snapshot, 0, `${screen} ${mode}`)
        // AC1, D2: a member never sees signed-out content, before or after the screen is ready.
        expect(sightings(snapshot.frames, SIGNED_OUT_CONTENT, 0)).toEqual({})
        // D2: the sample outfit only after the ritual read settled without an outfit.
        expect(
          sightingsBeforeReady(snapshot.frames, ['member-sample-outfit'], screen, 0)
        ).toEqual({})
        const readyAt = firstReadyAt(snapshot, screen, 0)!
        // D3: once the body is revealed it stays revealed, and the placeholder is gone.
        const afterReady = snapshot.frames.filter((frame) => frame.t >= readyAt)
        expect(afterReady.every((frame) => frame.ready.includes(screen))).toBe(true)
        expect(sightings(afterReady, ['screen-placeholder'], readyAt)).toEqual({})
        if (mode === 'delayed') {
          // D1: the neutral placeholder holds the space while the reads are pending.
          expect(sightings(snapshot.frames, ['screen-placeholder'], 0)).toHaveProperty(
            'screen-placeholder'
          )
          expect(readyAt).toBeGreaterThanOrEqual(DELAY_MS)
        }
        await expectMemberContent(page, screen, mode, memberId)
        if (screen === 'home') {
          const never = mode === 'empty' ? 'home-live-outfit' : 'member-sample-outfit'
          expect(sightings(snapshot.frames, [never], 0)).toEqual({})
        }
        expectUnknownReadsNone(router)
      })
    }
  }

  test('[P1] member Looks timeout identifies a held read and settles once it finishes', async ({
    page,
    interceptNetworkCall,
  }, testInfo) => {
    const { router, memberId } = await openShell(page, interceptNetworkCall, {
      mode: 'populated',
      screen: 'looks',
      signedIn: true,
    })
    const inflight = trackInflight(page, (url) =>
      new URL(url).pathname.startsWith('/api/')
    )
    const release = router.hold('capsules')
    const diagnostics = () =>
      testInfo.attachments.filter(({ name }) => name === 'member-looks-settle-failure')

    try {
      await page.goto(TABS.looks.path)
      await expect(page.locator('html')).toHaveAttribute('data-session', 'member')
      await expect.poll(() => router.calls('capsules')).toBeGreaterThan(0)
      await expect(settleMemberLooks(page, inflight, testInfo, 750)).rejects.toThrow(
        /timed out/i
      )

      expect(diagnostics()).toHaveLength(1)
      const body = diagnostics()[0]?.body?.toString('utf8')
      expect(body).toBeDefined()
      expect(body).not.toContain(memberId)
      expect(body).not.toContain('/api/')
      const diagnostic = JSON.parse(body!) as {
        looks: { firstReadyMs: number | null; lastShiftMs: number | null }
        lastMeterSampleMs: number
        outstandingApiCount: number
        outstandingApiAgesMs: number[]
        outstandingApiRouteClasses: string[]
      }
      expect(diagnostic).toMatchObject({
        looks: {
          session: 'member',
          ready: false,
          lastFrameMs: expect.any(Number),
          meterNowMs: expect.any(Number),
        },
        lastMeterSampleMs: expect.any(Number),
      })
      // The shell can briefly open before session verification. Its last frame is what blocks
      // settling, and the first ready time still belongs to the diagnostic.
      for (const time of [diagnostic.looks.firstReadyMs, diagnostic.looks.lastShiftMs]) {
        if (time !== null) expect(time).toBeGreaterThanOrEqual(0)
      }
      expect(diagnostic.outstandingApiCount).toBeGreaterThan(0)
      expect(diagnostic.outstandingApiAgesMs).toHaveLength(diagnostic.outstandingApiCount)
      expect(diagnostic.outstandingApiRouteClasses).toHaveLength(
        diagnostic.outstandingApiCount
      )
      expect(diagnostic.outstandingApiRouteClasses).toContain('capsules')
      for (const age of diagnostic.outstandingApiAgesMs)
        expect(age).toBeGreaterThanOrEqual(0)
    } finally {
      release()
    }

    const snapshot = await settleMemberLooks(page, inflight, testInfo)
    expect(diagnostics()).toHaveLength(1)
    expectWithinBudget(snapshot, 0, 'Looks after the held read finishes')
    expect(sightings(snapshot.frames, SIGNED_OUT_CONTENT, 0)).toEqual({})
    await expectMemberContent(page, 'looks', 'populated', memberId)
    expectUnknownReadsNone(router)
  })

  for (const mode of ['empty', 'guardian-pending'] as const) {
    test(`[P1] 98-E2E-002 default Ideas settles on the visible forecast (${mode})`, async ({
      page,
      interceptNetworkCall,
    }, testInfo) => {
      const { router, memberId } = await openShell(page, interceptNetworkCall, {
        mode,
        screen: 'looks',
        signedIn: true,
        storedSession: true,
        readOnly: true,
        currentWeather: { temperature: 9, condition: 'rain' },
      })
      const inflight = trackInflight(page, (url) =>
        new URL(url).pathname.startsWith('/api/')
      )
      const release = router.hold('weather')
      const card = page.getByTestId('looks-idea-card-current')
      const reason = page.getByTestId('lookbook-weather-reason')
      const dry = createMemberLookbook('mild-dry')[0]!.result
      const rainy = createMemberLookbook('cool-rainy')[0]!.result
      const diagnostics = () =>
        testInfo.attachments.filter(({ name }) => name === 'member-looks-settle-failure')

      try {
        await page.goto(TABS.looks.path)
        await expectMemberContent(page, 'looks', mode, memberId)
        await expect(card).toHaveAttribute('data-look-id', dry.look!.id)
        await expect(reason).toHaveText(/outer layer|mild/i)
        await recurse(
          () => Promise.resolve(router.calls('weather')),
          (calls) => calls === 1
        )
        await recurse(
          () => Promise.resolve(inflight.count()),
          (count) => count === 1
        )
        await recurse(
          () => readMeter(page, 0),
          (snapshot) =>
            isSettled({
              snapshot,
              fromMs: 0,
              screen: 'looks',
              inflight: 0,
              quietMs: 2000,
            }),
          { timeout: 5_000, log: false }
        )
        await expect(settleMemberLooks(page, inflight, testInfo, 750)).rejects.toThrow(
          /timed out/i
        )

        expect(diagnostics()).toHaveLength(1)
        const body = diagnostics()[0]?.body?.toString('utf8')
        expect(body).toBeDefined()
        expect(JSON.parse(body!)).toMatchObject({
          looks: { session: 'member', ready: true },
          outstandingApiCount: 1,
          outstandingApiRouteClasses: ['weather'],
        })
      } finally {
        release()
      }

      const snapshot = await settleMemberLooks(page, inflight, testInfo)
      expect(diagnostics()).toHaveLength(1)
      expect(snapshot.now).toBeLessThanOrEqual(25_000)
      await expect(card).toHaveAttribute('data-look-id', rainy.look!.id)
      await expect(reason).toHaveText(/rain/i)
      expectWithinBudget(snapshot, 0, 'member Ideas after the held forecast finishes')
      expect(sightings(snapshot.frames, SIGNED_OUT_CONTENT, 0)).toEqual({})
      await expectMemberContent(page, 'looks', mode, memberId)
      expect(router.calls('ritual')).toBe(0)
      expectUnknownReadsNone(router)
    })
  }

  test('[P1] ready member Looks reports only the fixed family of a pending API request', async ({
    page,
    interceptNetworkCall,
  }, testInfo) => {
    const { router, memberId } = await openShell(page, interceptNetworkCall, {
      mode: 'populated',
      screen: 'looks',
      signedIn: true,
    })
    const inflight = trackInflight(page, (url) =>
      new URL(url).pathname.startsWith('/api/')
    )
    const diagnostics = () =>
      testInfo.attachments.filter(({ name }) => name === 'member-looks-settle-failure')
    const probe = {
      query: `query-${randomUUID()}`,
      header: `header-${randomUUID()}`,
      body: `body-${randomUUID()}`,
    }
    const path = `/api/v1/community/targets/resolve?canaryProbe=${probe.query}`
    let release!: () => void
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    let interceptedProbe = false
    void interceptNetworkCall({
      url: `**${path}`,
      method: 'POST',
      handler: async (route, request) => {
        interceptedProbe =
          request.headers()['x-canary-fixture'] === probe.header &&
          request.postData() === JSON.stringify({ marker: probe.body })
        await held
        await route.fulfill({ json: {} })
      },
    })

    await page.goto(TABS.looks.path)
    await settleMemberLooks(page, inflight, testInfo)
    await expectMemberContent(page, 'looks', 'populated', memberId)
    expect(diagnostics()).toHaveLength(0)

    // Hold a fixture-only read after readiness so network activity is the sole blocker.
    const request = page
      .evaluate(
        async ({ path, header, body }) => {
          const response = await fetch(path, {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-canary-fixture': header },
            body: JSON.stringify({ marker: body }),
          })
          return response.status
        },
        { path, header: probe.header, body: probe.body }
      )
      .catch(() => null)
    try {
      await expect.poll(() => interceptedProbe).toBe(true)
      await expect(settleMemberLooks(page, inflight, testInfo, 750)).rejects.toThrow(
        /timed out/i
      )

      const attachments = diagnostics()
      expect(attachments).toHaveLength(1)
      const body = attachments[0]?.body?.toString('utf8')
      expect(body).toBeDefined()
      for (const value of [...Object.values(probe), memberId, '/api/']) {
        expect(body).not.toContain(value)
      }
      const diagnostic = JSON.parse(body!) as {
        looks: { lastShiftMs: number | null } | null
        outstandingApiAgesMs: number[]
      }
      expect(diagnostic).toStrictEqual({
        looks: {
          session: 'member',
          ready: true,
          firstReadyMs: expect.any(Number),
          lastShiftMs: diagnostic.looks?.lastShiftMs === null ? null : expect.any(Number),
          lastFrameMs: expect.any(Number),
          meterNowMs: expect.any(Number),
        },
        lastMeterSampleMs: expect.any(Number),
        outstandingApiCount: 1,
        outstandingApiAgesMs: [expect.any(Number)],
        outstandingApiRouteClasses: ['community-resolve'],
      })
      expect(diagnostic.outstandingApiAgesMs[0]).toBeGreaterThanOrEqual(0)
    } finally {
      release()
    }
    expect(await request).toBe(200)

    const snapshot = await settleMemberLooks(page, inflight, testInfo)
    expect(diagnostics()).toHaveLength(1)
    expectWithinBudget(snapshot, 0, 'ready Looks after the held read finishes')
    expect(sightings(snapshot.frames, SIGNED_OUT_CONTENT, 0)).toEqual({})
    await expectMemberContent(page, 'looks', 'populated', memberId)
    expectUnknownReadsNone(router)
  })

  test('[P0] 7.7-E2E-001 member home cold load, ritual 503: sample and Retry in place, within budget', async ({
    page,
    interceptNetworkCall,
  }) => {
    test.info().annotations.push({
      type: 'skipNetworkMonitoring',
      description: 'The ritual read answers 503 on purpose (I/O matrix "Ritual fails").',
    })
    const { router, memberId } = await openShell(page, interceptNetworkCall, {
      mode: 'ritual-503',
      screen: 'home',
      signedIn: true,
    })

    await page.goto('/')
    const snapshot = await settleTransition(page, {
      screen: 'home',
      fromMs: 0,
      inflight: router.inflight,
    })

    expectWithinBudget(snapshot, 0, 'home ritual-503')
    expectShellStill(snapshot, 0, 'home ritual-503')
    expect(sightings(snapshot.frames, SIGNED_OUT_CONTENT, 0)).toEqual({})
    // The gate never hides the error and its Retry once the read settled.
    await expectMemberContent(page, 'home', 'ritual-503', memberId)
    expectUnknownReadsNone(router)
    expect(
      sightingsBeforeReady(snapshot.frames, ['member-sample-outfit'], 'home', 0)
    ).toEqual({})
  })

  for (const screen of SCREENS) {
    test(`[P0] 7.7-E2E-002 signed-out ${screen} cold load: within ${BUDGET}, no placeholder`, async ({
      page,
      interceptNetworkCall,
    }) => {
      const { router } = await openShell(page, interceptNetworkCall, {
        mode: 'populated',
        screen,
        signedIn: false,
      })

      await page.goto(TABS[screen].path)
      const snapshot = await settleTransition(page, {
        screen,
        fromMs: 0,
        inflight: router.inflight,
      })

      expectWithinBudget(snapshot, 0, `signed-out ${screen}`)
      expectShellStill(snapshot, 0, `signed-out ${screen}`)
      // D1: under data-session=none the signed-out page renders as before, with no placeholder.
      expect(sightings(snapshot.frames, ['screen-placeholder'], 0)).toEqual({})
      if (screen === 'home')
        await expect(page.getByTestId('landing-sign-in')).toBeVisible()
    })
  }

  // Closet and Profile are left out: every read they make on mount is a gate read (D3 as built),
  // so nothing lands late there.
  for (const screen of ['home', 'community'] as const) {
    test(`[P1] 7.7-E2E-005 member ${screen}: late sections land after the first tap without moving content`, async ({
      page,
      interceptNetworkCall,
    }) => {
      const { router, memberId } = await openShell(page, interceptNetworkCall, {
        mode: 'late',
        screen,
        signedIn: true,
      })
      await page.goto(TABS[screen].path)
      await expect(
        page.locator(`[data-testid="screen-gate"][data-screen="${screen}"]`)
      ).toHaveAttribute('data-ready', 'true')

      // The first tap: on the header's title text, which is no control (the Community header
      // starts with a link, so a corner tap would navigate).
      const pendingAtTap = router.inflight()
      const tappedAt = await meterNow(page)
      await page.getByTestId('app-header').locator('h1, p').first().click()
      const snapshot = await settleTransition(page, {
        screen,
        fromMs: tappedAt,
        inflight: router.inflight,
      })

      // AC3: the late reads (every read outside this gate, DELAY_MS late) were still pending at
      // the tap, so their sections landed after it.
      expect(pendingAtTap, 'no read was still pending at the tap').toBeGreaterThan(0)
      const afterTap = shiftScore(snapshot.shifts, tappedAt)
      expect(
        afterTap,
        `content moved after the first tap:\n${describeShifts(snapshot.shifts, tappedAt).join('\n')}`
      ).toBe(0)
      await expectMemberContent(page, screen, 'late', memberId)
      expectUnknownReadsNone(router)
    })
  }

  for (const mode of ['empty', 'populated', 'delayed'] as const) {
    test(`[P0] 7.7-E2E-006 member tab switches Today > Closet > Looks > Community > Profile > Today, ${mode}: each within ${BUDGET}`, async ({
      page,
      interceptNetworkCall,
    }) => {
      test.setTimeout(150_000)
      const { router, setScreen, memberId } = await openShell(
        page,
        interceptNetworkCall,
        {
          mode,
          screen: 'home',
          signedIn: true,
        }
      )
      await page.goto('/')
      await settleTransition(page, {
        screen: 'home',
        fromMs: 0,
        inflight: router.inflight,
      })
      // A full navigation would start a new document and a new meter: the marker proves each
      // switch stayed in this document, where the meter keeps counting.
      await page.evaluate(() => {
        ;(window as unknown as { __ccSameDocument: boolean }).__ccSameDocument = true
      })

      const route: ShellScreen[] = ['closet', 'looks', 'community', 'profile', 'home']
      let previous: ShellScreen = 'home'
      for (const screen of route) {
        setScreen(screen)
        const tappedAt = await meterNow(page)
        await page.getByTestId(TABS[screen].nav).click()
        const snapshot = await settleTransition(page, {
          screen,
          fromMs: tappedAt,
          inflight: router.inflight,
        })
        const label = `${previous} > ${screen} (${mode})`

        expect(
          await page.evaluate(
            () => (window as unknown as { __ccSameDocument?: boolean }).__ccSameDocument
          ),
          `${label}: the tab link reloaded the page`
        ).toBe(true)
        expectWithinBudget(snapshot, tappedAt, label)
        // The tab bar never moves; the header is measured from the destination's first frame,
        // because each tab keeps its own header until CC-7.9 unifies them.
        expect(
          firstRectMove(snapshot.frames, 'nav', tappedAt),
          `${label}: tab bar moved`
        ).toBeNull()
        const arrivedAt =
          snapshot.frames.find(
            (frame) => frame.present.includes(screen) && !frame.present.includes(previous)
          )?.t ?? tappedAt
        expect(
          firstRectMove(snapshot.frames, 'header', arrivedAt),
          `${label}: header moved`
        ).toBeNull()
        expect(sightings(snapshot.frames, SIGNED_OUT_CONTENT, tappedAt)).toEqual({})
        await expectMemberContent(page, screen, mode, memberId)
        if (screen === 'home' && mode !== 'empty') {
          // Codex P2-4: the first returning Home frame already holds the outfit and the
          // teaser above the feed; neither lands after the screen is visible.
          const firstReturn = snapshot.frames.find(
            (frame) => frame.present.includes('home') && !frame.present.includes(previous)
          )
          expect(firstReturn?.visible ?? []).toEqual(
            expect.arrayContaining(['home-live-outfit', 'home-spotlight-teaser'])
          )
        }
        if (screen === 'home') {
          // AC4: the return to a visited tab shows its last content at once, no placeholder.
          expect(sightings(snapshot.frames, ['screen-placeholder'], tappedAt)).toEqual({})
        }
        previous = screen
      }
      expectUnknownReadsNone(router)
    })
  }

  test('[P0] 7.7-E2E-011 returning member: a stored session held through the first paint shows the placeholder, then only the member', async ({
    page,
    interceptNetworkCall,
  }) => {
    const { router, memberId } = await openShell(page, interceptNetworkCall, {
      mode: 'populated',
      screen: 'home',
      signedIn: true,
      storedSession: true,
      // The session check (the profile read) answers well after the first paint.
      hold: { profile: 2500 },
    })

    await page.goto('/')
    const snapshot = await settleTransition(page, {
      screen: 'home',
      fromMs: 0,
      inflight: router.inflight,
    })

    // AC1, D1: while the session resolves, the first Home frame is the shell and the neutral
    // placeholder; nothing signed-out or sample shows in any frame on the way to the member.
    const firstHome = snapshot.frames.find((frame) => frame.present.includes('home'))
    expect(firstHome?.visible ?? []).toContain('screen-placeholder')
    expect(firstHome?.ready ?? []).not.toContain('home')
    expect(sightings(snapshot.frames, SIGNED_OUT_CONTENT, 0)).toEqual({})
    expect(sightings(snapshot.frames, ['member-sample-outfit'], 0)).toEqual({})
    expect(firstReadyAt(snapshot, 'home', 0)!).toBeGreaterThanOrEqual(2500)
    expectWithinBudget(snapshot, 0, 'stored session home')
    expectShellStill(snapshot, 0, 'stored session home')
    await expectMemberContent(page, 'home', 'populated', memberId)
    expectUnknownReadsNone(router)
  })

  test('[P0] 7.7-E2E-007 positive control: a block inserted above the content scores above the budget', async ({
    page,
    interceptNetworkCall,
  }) => {
    const { router } = await openShell(page, interceptNetworkCall, {
      mode: 'populated',
      screen: 'home',
      signedIn: true,
    })
    await page.goto('/')
    await settleTransition(page, { screen: 'home', fromMs: 0, inflight: router.inflight })

    const insertedAt = await meterNow(page)
    await page.evaluate(() => {
      const block = document.createElement('div')
      block.style.height = '300px'
      document
        .querySelector('[data-testid="screen-gate"][data-screen="home"]')!
        .prepend(block)
    })
    const snapshot = await recurse(
      () => readMeter(page, insertedAt),
      (current) => shiftScore(current.shifts, insertedAt) > 0,
      { timeout: 5000, interval: 100, log: false }
    )

    // Without this the budget above could pass because the meter sees nothing.
    expect(shiftScore(snapshot.shifts, insertedAt)).toBeGreaterThan(BUDGET)
  })

  test('[P0] 7.7-E2E-008 tab return: Closet comes back at its scroll offset in the first frame and refreshes in place', async ({
    page,
    interceptNetworkCall,
  }) => {
    test.setTimeout(90_000)
    const { router, setScreen } = await openShell(page, interceptNetworkCall, {
      mode: 'populated',
      screen: 'closet',
      signedIn: true,
    })
    await page.goto('/wardrobe')
    await settleTransition(page, {
      screen: 'closet',
      fromMs: 0,
      inflight: router.inflight,
    })
    await page.evaluate(() => window.scrollTo(0, 600))
    await recurse(
      () => page.evaluate(() => window.scrollY),
      (scrollY) => scrollY === 600,
      { timeout: 5000, interval: 50, log: false }
    )

    setScreen('community')
    const leftAt = await meterNow(page)
    await page.getByTestId(TABS.community.nav).click()
    await settleTransition(page, {
      screen: 'community',
      fromMs: leftAt,
      inflight: router.inflight,
    })
    const garmentReads = router.calls('garments')

    setScreen('closet')
    const returnedAt = await meterNow(page)
    await page.getByTestId(TABS.closet.nav).click()
    const snapshot = await settleTransition(page, {
      screen: 'closet',
      fromMs: returnedAt,
      inflight: router.inflight,
    })

    const firstFrame = snapshot.frames.find(
      (frame) => frame.present.includes('closet') && !frame.present.includes('community')
    )
    expect(firstFrame, 'Closet never rendered').toBeDefined()
    // AC4, D5: the first Closet frame is the remembered one: ready, at the old offset.
    expect(firstFrame!.ready).toContain('closet')
    expect(Math.abs(firstFrame!.scrollY - 600)).toBeLessThanOrEqual(1)
    expect(sightings(snapshot.frames, ['screen-placeholder'], returnedAt)).toEqual({})
    expectWithinBudget(snapshot, returnedAt, 'community > closet return')
    // Refreshed in place: the inventory read ran again behind the remembered grid.
    expect(router.calls('garments')).toBeGreaterThan(garmentReads)
    await expect(page.getByTestId('garment-card-shell-garment-1')).toBeAttached()
    expectUnknownReadsNone(router)
  })

  for (const path of [
    'sign-out-then-sign-in',
    'bearer-swap',
    'swap-while-reading',
  ] as const) {
    test(`[P0] 7.7-E2E-009 owner change in one document (${path}): member B never sees member A content`, async ({
      page,
      interceptNetworkCall,
    }) => {
      test.setTimeout(90_000)
      const memberA = `shell-a-${randomUUID()}`
      const memberB = `shell-b-${randomUUID()}`
      const { router, setScreen } = await openShell(page, interceptNetworkCall, {
        mode: 'populated',
        screen: 'home',
        signedIn: true,
        memberId: memberA,
        watchMembers: [memberA, memberB],
      })
      const tap = async (screen: ShellScreen) => {
        setScreen(screen)
        const tappedAt = await meterNow(page)
        await page.getByTestId(TABS[screen].nav).click()
        return tappedAt
      }
      const go = async (screen: ShellScreen) =>
        settleTransition(page, {
          screen,
          fromMs: await tap(screen),
          inflight: router.inflight,
        })
      const switchToB = () =>
        page.evaluate(
          ({ token }) => {
            window.sessionStorage.setItem('couturecast.access-token', token)
            window.dispatchEvent(new Event('couture:session'))
          },
          { token: localE2EAccessToken(memberB) }
        )

      await page.goto('/')
      await settleTransition(page, {
        screen: 'home',
        fromMs: 0,
        inflight: router.inflight,
      })
      // Member A's Home is on screen and remembered (D5) once Closet takes over.
      await expect(page.getByTestId('home-live-outfit')).toContainText(
        ownerMarker(memberA)
      )
      await go('closet')

      let switchedAt: number
      if (path === 'swap-while-reading') {
        // Codex P2-1, CodeRabbit r1 #30: back on Home (from A's snapshot) with A's refresh read
        // sent and held, B signs in while that read is still out; then it answers.
        const releaseA = router.hold('ritual')
        const ritualReads = router.calls('ritual')
        await tap('home')
        await recurse(
          () => Promise.resolve(router.calls('ritual')),
          (calls) => calls > ritualReads,
          { timeout: 10_000, interval: 50, log: false }
        )
        await switchToB()
        // A's Home was on screen up to the switch; the frame the switch lands in is A's own.
        // From the next frame on, nothing of A's may show.
        await page.evaluate(
          () =>
            new Promise((done) =>
              requestAnimationFrame(() => requestAnimationFrame(done))
            )
        )
        switchedAt = await meterNow(page)
        releaseA()
        await settleTransition(page, {
          screen: 'home',
          fromMs: switchedAt,
          inflight: router.inflight,
        })
        await go('closet')
      } else {
        if (path === 'sign-out-then-sign-in') {
          await go('profile')
          await page.getByTestId('profile-sign-out').click()
        }
        // Home is not mounted here, so the window starts before the switch itself.
        switchedAt = await meterNow(page)
        await switchToB()
        if (path === 'sign-out-then-sign-in') await go('closet')
      }

      // CodeRabbit r1 #20: B's ritual is held until the first Home frame is recorded, so that
      // frame cannot be ready from B's own reads; a ready first frame can only be a snapshot.
      const releaseB = router.hold('ritual')
      const homeAt = await tap('home')
      const firstFrames = await recurse(
        () => readMeter(page, homeAt),
        (current) => current.frames.some((frame) => frame.present.includes('home')),
        { timeout: 10_000, interval: 50, log: false }
      )
      const firstHome = firstFrames.frames.find((frame) => frame.present.includes('home'))
      if (path === 'bearer-swap') {
        // A's remembered Home was dropped: B's Home opens through the gate, not at once. The
        // other paths leave Home mounted while B signs in, so B legitimately has a Home of their
        // own to return to by now (CI, 61d7156e); for them the oracle is the text check below.
        expect(
          firstHome?.ready ?? [],
          'Home opened from a remembered snapshot'
        ).not.toContain('home')
      }
      releaseB()
      const snapshot = await settleTransition(page, {
        screen: 'home',
        fromMs: homeAt,
        inflight: router.inflight,
      })

      // D5 privacy: no frame from the switch on shows member A's outfit, on the mounted Home
      // or after the round trip (the whole window, not only the last transition).
      const sinceSwitch = await readMeter(page, switchedAt)
      expect(
        textSightings(sinceSwitch.frames, [ownerMarker(memberA)], switchedAt),
        'member A content shown after the owner changed'
      ).toEqual({})
      await expect(page.getByTestId('home-live-outfit')).toContainText(
        ownerMarker(memberB)
      )
      expect(sightings(snapshot.frames, SIGNED_OUT_CONTENT, homeAt)).toEqual({})
    })
  }

  test('[P0] 7.7-E2E-012 Profile return with delayed reads: the remembered rows and scroll are in the first frame', async ({
    page,
    interceptNetworkCall,
  }) => {
    test.setTimeout(90_000)
    await page.setViewportSize({ width: 390, height: 450 })
    // Codex P1-2: every tab, Profile included, returns with its content, not an empty shell.
    const { router, setScreen } = await openShell(page, interceptNetworkCall, {
      mode: 'delayed',
      screen: 'profile',
      signedIn: true,
      watchText: [SHELL_PROFILE_NAME],
    })
    await page.goto('/settings')
    await settleTransition(page, {
      screen: 'profile',
      fromMs: 0,
      inflight: router.inflight,
    })
    const targetScroll = await page.evaluate(() =>
      Math.min(200, document.documentElement.scrollHeight - window.innerHeight)
    )
    expect(targetScroll).toBeGreaterThan(0)
    await page.evaluate((target) => window.scrollTo(0, target), targetScroll)
    await recurse(
      () => page.evaluate(() => window.scrollY),
      (scrollY) => scrollY === targetScroll,
      { timeout: 5000, interval: 50, log: false }
    )

    setScreen('community')
    const leftAt = await meterNow(page)
    await page.getByTestId(TABS.community.nav).click()
    await settleTransition(page, {
      screen: 'community',
      fromMs: leftAt,
      inflight: router.inflight,
    })
    const profileReads = router.calls('profile')

    setScreen('profile')
    const returnedAt = await meterNow(page)
    await page.getByTestId(TABS.profile.nav).click()
    const snapshot = await settleTransition(page, {
      screen: 'profile',
      fromMs: returnedAt,
      inflight: router.inflight,
    })

    const firstFrame = snapshot.frames.find(
      (frame) => frame.present.includes('profile') && !frame.present.includes('community')
    )
    expect(firstFrame, 'Profile never rendered').toBeDefined()
    // The refresh is DELAY_MS late, so this content can only come from the snapshot.
    expect(firstFrame!.ready).toContain('profile')
    expect(firstFrame!.texts).toContain(SHELL_PROFILE_NAME)
    expect(Math.abs(firstFrame!.scrollY - targetScroll)).toBeLessThanOrEqual(1)
    expect(sightings(snapshot.frames, ['screen-placeholder'], returnedAt)).toEqual({})
    expectWithinBudget(snapshot, returnedAt, 'community > profile return')
    expect(router.calls('profile')).toBeGreaterThan(profileReads)
    expectUnknownReadsNone(router)
  })

  test('[P1] 7.7-E2E-013 Community return keeps a non-default filter and the scroll anchor, also after the refresh', async ({
    page,
    interceptNetworkCall,
  }) => {
    test.setTimeout(90_000)
    // Codex P2-5 (paging across pages is the builder's component case).
    const { router, setScreen } = await openShell(page, interceptNetworkCall, {
      mode: 'populated',
      screen: 'community',
      signedIn: true,
    })
    await page.goto('/community')
    await settleTransition(page, {
      screen: 'community',
      fromMs: 0,
      inflight: router.inflight,
    })
    const filter = page.getByTestId('community-climate-filter')
    await selectCommunityClimate(page, 'all')
    await expect(filter).toHaveAccessibleName('All climates')
    const filteredAt = await meterNow(page)
    await settleTransition(page, {
      screen: 'community',
      fromMs: filteredAt,
      inflight: router.inflight,
    })
    const anchor = await selectLatestCommunityPost(page, 'shell-look-2')
    await anchor.scrollIntoViewIfNeeded()
    const anchorTop = await anchor.evaluate((node) => node.getBoundingClientRect().top)

    setScreen('profile')
    const leftAt = await meterNow(page)
    await page.getByTestId(TABS.profile.nav).click()
    await settleTransition(page, {
      screen: 'profile',
      fromMs: leftAt,
      inflight: router.inflight,
    })

    setScreen('community')
    const returnedAt = await meterNow(page)
    await page.getByTestId(TABS.community.nav).click()
    const snapshot = await settleTransition(page, {
      screen: 'community',
      fromMs: returnedAt,
      inflight: router.inflight,
    })

    const firstFrame = snapshot.frames.find(
      (frame) => frame.present.includes('community') && !frame.present.includes('profile')
    )
    expect(firstFrame?.ready ?? []).toContain('community')
    expect(sightings(snapshot.frames, ['screen-placeholder'], returnedAt)).toEqual({})
    // After the refresh settled: same filter, and the anchored card where the member left it.
    await expect(filter).toHaveAccessibleName('All climates')
    const anchorTopAfter = await anchor.evaluate(
      (node) => node.getBoundingClientRect().top
    )
    expect(Math.abs(anchorTopAfter - anchorTop)).toBeLessThanOrEqual(1)
    expectWithinBudget(snapshot, returnedAt, 'profile > community return')
    expectUnknownReadsNone(router)
  })
})
