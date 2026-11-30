// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-98-keep-weather-in-looks-ideas-without-the-full-ritual
import { recurse } from '@seontechnologies/playwright-utils/recurse'
import { expect, test } from '../support/fixtures/merged-fixtures'
import { openFixtureShell } from '../support/helpers/app-shell'
import {
  describeShifts,
  installMeter,
  readSettleDiagnostics,
  settleMemberLooks,
  SHELL_METER_CONFIG,
  shiftScore,
  sightings,
  trackInflight,
} from '../support/helpers/layout-shift-meter'
import {
  holdIdeasResponse,
  observeIdeasRequest,
} from '../support/helpers/looks-transport-witness'

const SIGNED_OUT_CONTENT = [
  'home-demo-outfit',
  'guest-preview-entry',
  'landing-sign-in',
  'landing-sign-up',
]

test.use({
  authSessionEnabled: false,
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 3,
  isMobile: true,
  hasTouch: true,
  trace: 'off',
  video: 'off',
  screenshot: 'off',
})

test.describe('Step 98 Ideas transport deadline @local-lane', () => {
  for (const hold of ['headers', 'body'] as const) {
    test(`[P0] 98-E2E-001 default Ideas cancels the upstream weather ${hold} hold`, async ({
      context,
      page,
      baseURL,
      interceptNetworkCall,
    }, testInfo) => {
      const path = '/api/v1/ritual/weather'
      const memberId = 'ideas-transport-member'
      const { router } = await openFixtureShell(page, interceptNetworkCall, {
        mode: 'empty',
        screen: 'looks',
        memberId,
        storedSession: true,
        readOnlyThrough: path,
      })
      await installMeter(page, SHELL_METER_CONFIG)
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
        await page.goto('/looks')
        await expect(page.locator('html')).toHaveAttribute('data-session', 'member')
        await expect(page.getByTestId('looks-segment-ideas')).toHaveAttribute(
          'aria-selected',
          'true'
        )
        await expect(page.getByTestId('looks-first-content')).toContainText(
          'Save a look to see it here'
        )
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
        await expect(page.locator('html')).toHaveAttribute('data-session', 'member')
        expect(router.calls('ritual')).toBe(0)
        expect(
          shiftScore(snapshot.shifts, 0),
          describeShifts(snapshot.shifts, 0).join('\n')
        ).toBeLessThanOrEqual(0.1)
        expect(sightings(snapshot.frames, SIGNED_OUT_CONTENT, 0)).toEqual({})
        expect(router.unknown().filter((request) => request.startsWith('GET '))).toEqual(
          []
        )
        expect(router.unauthenticated()).toEqual([])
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
