// Learning path Step 99: Make weekly Plan easier to use.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-99-make-weekly-plan-easier-to-use
// Learning path Step 97: Choose which times of day Plan shows.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-97-choose-which-times-of-day-plan-shows
// Learning path Step 92: Looks per day.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-92-looks-per-day
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-95-see-an-outfit-on-a-figure
// Learning path Step 69: Looks tab for saved looks, ideas and plans.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-69-looks-tab-for-saved-looks-ideas-and-plans
// Story CC-7.12 test owner (TEA): Looks > Plan at 390 x 664. A free member and a visitor see the
// sample week with one line and one Upgrade inside the fold, an entitled member sees the week,
// no screen shows a Planner lock, Today's Plan your week opens Plan in one click, the old Plan
// addresses redirect on the server, and a guardian-pending teen opens every segment, the detail
// and the capsule manager (7.12-E2E-030..035, 060, 061). Reads come from looks-fixtures.ts.
// Test design: _bmad-output/test-artifacts/test-design-7-12-looks-tab-saved-looks-ideas-plans.md.
// CC-7.17 copy acceptance: _bmad-output/project-knowledge/learning-path-step-by-step.md#step-74-teen-voice-and-copy
import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { plannerResponseSchema } from '@couture/api-client/contracts/http'
import { screenBudget } from '@couture/utils'
import deDE from '../../apps/web/src/i18n/locales/de-DE.json'
import { expect, test } from '../support/fixtures/merged-fixtures'
import { SCHEMES, waitForShellSettled } from '../support/helpers/app-shell'
import { expectInFold, FOLD_VIEWPORT, foldBand } from '../support/helpers/five-tab'
import { expectReadable } from '../support/helpers/readable-text'
import {
  openLooksFixture,
  type CapsuleSeed,
  type LookSeed,
} from '../support/helpers/looks-fixtures'
import { bodies, type ShellScreen } from '../support/helpers/shell-fixtures'
import {
  expectMeasureFloors,
  expectWithinBudget,
  measureWebScreen,
} from '../support/helpers/screen-budget'

// The fixture shell seeds its own bearer; the stored auth session would sign in a real member.
test.use({ authSessionEnabled: false, viewport: FOLD_VIEWPORT })

const LOOKS: LookSeed[] = [
  { id: 'look-a', created: 10, title: 'Rainy commute' },
  { id: 'look-c', created: 30, title: 'Gallery Sunday', source: 'style_piece' },
]
const CAPSULES: CapsuleSeed[] = [{ id: 'capsule-b', created: 20, name: 'Work week' }]
const FREE_LINE = 'With Premium, you can plan what to wear all week.'
const PLAN_DATE = '2026-11-20'
const SCENARIOS = ['morning', 'midday', 'evening'] as const

async function expectChooserLabelInName(page: Page) {
  const result = await new AxeBuilder({ page })
    .include('[data-testid="planner-time-of-day"]')
    .withRules(['label-content-name-mismatch'])
    .analyze()
  expect(result.violations).toEqual([])
  expect(result.passes.map(({ id }) => id)).toContain('label-content-name-mismatch')
}

function plannerFixture(variant: 'ready' | 'narrow' | 'sparse' = 'ready') {
  const top = { id: 'shell-garment-1', category: 'top', imageAccess: null }
  const garments = {
    ready: [top],
    narrow: [
      top,
      { id: 'trousers', category: 'bottom', imageAccess: null },
      { id: 'light-jacket', category: 'outerwear', imageAccess: null },
      { id: 'rain-boots', category: 'shoes', imageAccess: null },
    ],
    sparse: [],
  }[variant]
  const days = Array.from({ length: 7 }, (_, index) => {
    const planDate = `2026-11-${20 + index}`
    if (variant !== 'ready' && index === 1) {
      return {
        status: 'error',
        planDate,
        errorCode: 'generation_failed',
        retryable: true,
      }
    }
    const unavailable = variant === 'narrow' && index === 0
    return {
      status: 'ready',
      planDate,
      version: 1,
      weather: unavailable
        ? {
            confidence: 'unavailable',
            freshness: null,
            condition: null,
            temperatureLow: null,
            temperatureHigh: null,
          }
        : {
            confidence: 'hourly',
            freshness: 'fresh',
            condition: 'clear',
            temperatureLow: 12,
            temperatureHigh: 20,
          },
      isStarterWardrobe: variant === 'sparse' || unavailable,
      outfits: [...SCENARIOS].reverse().map((scenario) => {
        const sampleShoes = unavailable && scenario === 'evening'
        const displayGarments = sampleShoes
          ? garments.filter(({ category }) => category !== 'shoes')
          : garments
        const garmentIds =
          variant === 'sparse' ? ['starter-top'] : displayGarments.map(({ id }) => id)
        if (sampleShoes) garmentIds.push('default-shoes')
        return {
          id: `${index}-${scenario}`,
          scenario,
          garmentIds,
          reasoningBadges: [],
          comfortNotes: unavailable
            ? 'Wir haben ein Outfit für jeden Tag ausgesucht. Die Vorhersage fehlt.'
            : variant === 'narrow'
              ? 'Morgens ist es kühl. Eine leichte Jacke passt zu den wärmeren Stunden am Nachmittag.'
              : `${scenario} fit ${index + 1}`,
          capsuleId: null,
          capsuleName: null,
          autoFilledGarmentIds: [],
          displayGarments,
          shopThisLook: null,
        }
      }),
    }
  })
  return plannerResponseSchema.parse({
    data: {
      locationId: 'shell-home',
      timezone: 'America/Chicago',
      anchorDate: PLAN_DATE,
      daysReady: days.filter(({ status }) => status === 'ready').length,
      days,
    },
  })
}

function servePlannerFixture(
  interceptNetworkCall: Parameters<typeof openLooksFixture>[1],
  reply: ReturnType<typeof plannerFixture>
) {
  void interceptNetworkCall({
    url: '**/api/v1/commerce/premium/planner',
    method: 'GET',
    handler: (route) => route.fulfill({ json: reply }),
  })
}

test.describe('CC-7.17 German Plan at 320 px @local-lane', () => {
  test.use({ locale: 'de-DE', viewport: { width: 320, height: 640 } })

  for (const colorScheme of SCHEMES) {
    test.describe(colorScheme, () => {
      test.use({ colorScheme })

      test('[7.17-LAYOUT-001] the localized Plan preview wraps and its upgrade stays reachable', async ({
        page,
      }) => {
        await page.goto('/looks?segment=plan')
        await page.addStyleTag({ content: 'html { font-size: 200% !important; }' })
        await expect(page.locator('html')).toHaveAttribute('lang', 'de-DE')
        const preview = page.getByTestId('plan-free-preview')
        await expectReadable(
          preview.getByText(
            'Mit Premium kannst du deine Outfits für die ganze Woche planen.',
            { exact: true }
          )
        )
        const upgrade = preview.getByTestId('plan-upgrade')
        await expectReadable(upgrade)
        await upgrade.click({ trial: true })
      })
    })
  }
})

test.describe('entitled dark Plan at 320 px and 200% text @local-lane', () => {
  test.use({
    locale: 'de-DE',
    colorScheme: 'dark',
    viewport: { width: 320, height: 640 },
  })

  test('German Times of day, weather fallback, sample badge and Plan controls reflow at 200% text', async ({
    page,
    interceptNetworkCall,
  }, testInfo) => {
    const fixture = await openLooksFixture(page, interceptNetworkCall)
    servePlannerFixture(interceptNetworkCall, plannerFixture('narrow'))
    await page.goto('/looks?segment=plan')
    await page.addStyleTag({ content: 'html { font-size: 200% !important; }' })
    await waitForShellSettled(page, fixture.router)
    await expect(page.locator('html')).toHaveAttribute('lang', 'de-DE')
    for (const id of ['saved', 'ideas', 'plan'] as const) {
      const tab = page.getByRole('tab', { name: deDE.looks.segments[id], exact: true })
      await expectReadable(tab)
    }

    const strings = deDE.commerce.premium.planner
    const choice = page.getByTestId('planner-time-of-day')
    const options = page.getByTestId('planner-time-of-day-options')
    const morning = options.getByRole('checkbox', { name: strings.scenario.morning })
    const evening = options.getByRole('checkbox', { name: strings.scenario.evening })
    await expect(choice).toHaveAccessibleName(
      `${strings.timesOfDay}, ${strings.scenario.morning}`
    )
    const day = page.getByTestId(`planner-day-${PLAN_DATE}`)
    const action = day.getByRole('button', { name: strings.reshuffle.action })
    await expectReadable(choice)
    const weather = day.getByTestId('planner-weather-unavailable')
    const sample = day.getByTestId(`planner-starter-${PLAN_DATE}`)
    await expect(weather).toHaveText(strings.weatherUnavailable)
    await expect(sample).toHaveText(strings.starterWardrobe)
    await expectReadable(weather)
    await expectReadable(sample)
    await testInfo.attach('plan-de-dark-320-weather-and-sample', {
      body: await page.screenshot(),
      contentType: 'image/png',
    })
    await expect(day.getByTestId('planner-outfit-morning')).toContainText(
      strings.scenario.morning
    )
    await expect(day.locator('[data-testid^="planner-garment-"]')).toHaveCount(4)
    await expect(page.getByTestId('planner-retry-2026-11-21')).toBeVisible()

    await segment(page, 'plan').focus()
    await page.keyboard.press('Tab')
    await expect(choice).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(options).toBeVisible()
    for (const scenario of SCENARIOS) {
      const checkbox = options.getByRole('checkbox', { name: strings.scenario[scenario] })
      await page.keyboard.press('Tab')
      await expect(checkbox).toBeFocused()
      await expectReadable(options.getByText(strings.scenario[scenario], { exact: true }))
      const target = await checkbox.locator('..').boundingBox()
      expect(target!.width).toBeGreaterThanOrEqual(44)
      expect(target!.height).toBeGreaterThanOrEqual(44)
    }
    await page.keyboard.press('Space')
    await expect(evening).toBeChecked()
    await expect(evening).toBeFocused()
    await expect(morning).toBeChecked()
    await expectChooserLabelInName(page)
    await expect(day.getByTestId('planner-outfit-evening')).toContainText(
      strings.scenario.evening
    )
    await page.keyboard.press('Space')
    await expect(evening).not.toBeChecked()
    await page.keyboard.press('Escape')
    await expect(choice).toBeFocused()
    await expect(choice).toHaveAttribute('aria-expanded', 'false')
    await expect(options).toHaveCount(0)
    await page.keyboard.press('Tab')
    const trips = page.getByRole('link', { name: deDE.trips.title, exact: true })
    await expect(trips).toBeFocused()
    await expectReadable(trips)
    await page.keyboard.press('Tab')
    await expect(action).toBeFocused()
    // At 200% text, measure after keyboard focus scrolls the action into view.
    const band = await foldBand(page)
    const box = await action.boundingBox()
    expect(box).not.toBeNull()
    expect(box!.y).toBeGreaterThanOrEqual(band.top - 1)
    expect(box!.y + box!.height).toBeLessThanOrEqual(band.bottom + 1)
    await expectReadable(action)
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    )
    expect(overflow, 'horizontal document overflow at 200% text').toBeLessThanOrEqual(1)
  })
})

const OLD_LOCK_IDS = [
  'planner-rail-locked',
  'planner-rail-get-premium',
  'planner-locked',
  'planner-locked-cta',
]
/** The one refusal a free member's Plan answers with. */
const PLANNER_REFUSAL = /^GET 403 \/api\/v1\/commerce\/premium\/planner$/
/** Purchase and entitlement calls a visitor's Upgrade must never make (P5). */
const PURCHASE_OR_ENTITLEMENT =
  /\/api\/v1\/commerce\/(subscription|checkout|purchase|entitlement|premium\/(access|planner))|stripe|revenuecat/i

const segment = (page: Page, id: 'saved' | 'ideas' | 'plan') =>
  page.getByTestId(`looks-segment-${id}`)

/**
 * Tests that expect a refusal opt out of the library monitor; this keeps every other 4xx or 5xx
 * failing the test. Entries read `METHOD STATUS /path`.
 */
function watchHttpErrors(page: Page, expected: RegExp[]) {
  const unexpected: string[] = []
  page.on('response', (response) => {
    if (response.status() < 400) return
    const entry = `${response.request().method()} ${response.status()} ${new URL(response.url()).pathname}`
    if (!expected.some((pattern) => pattern.test(entry))) unexpected.push(entry)
  })
  return () => [...unexpected]
}

/**
 * A free account everywhere, not only on Plan: Profile's Premium reads answer as the shell's
 * empty member does (no subscription, no access, no theme). Registered after the fixture, so
 * these answer first.
 */
async function serveFreeAccount(page: Page, memberId: string) {
  const { json } = bodies(memberId, false)
  const reads: [string, string][] = [
    ['commerce/premium/access', 'premium-access'],
    ['commerce/premium/theme', 'premium-theme'],
    ['commerce/subscription', 'subscription'],
  ]
  for (const [path, key] of reads) {
    await page.route(
      (url) => url.pathname.endsWith(`/api/v1/${path}`),
      (route) =>
        route.request().method() === 'GET'
          ? route.fulfill({ json: json[key] })
          : route.fallback()
    )
  }
}

/** A free member: Plan answers Premium required and the account reads say free. */
async function openFreeMember(
  page: Page,
  interceptNetworkCall: Parameters<typeof openLooksFixture>[1]
) {
  const fixture = await openLooksFixture(page, interceptNetworkCall, {
    looks: LOOKS,
    capsules: CAPSULES,
    planner: 'free',
  })
  await serveFreeAccount(page, fixture.memberId)
  return fixture
}

/** Every planner read the page sends, so a test can prove the free state was asked for. */
function countPlannerReads(page: Page) {
  let count = 0
  page.on('request', (request) => {
    if (/\/api\/v1\/commerce\/premium\/planner/.test(request.url())) count += 1
  })
  return () => count
}

/** The free preview: seven sample days, the one line and exactly one Upgrade, in the fold. */
async function expectFreePreview(page: Page, upgradeHref: string) {
  const preview = page.getByTestId('plan-free-preview')
  await expect(preview).toBeVisible()
  await expect(page.getByTestId(/^planner-preview-outfit-/)).toHaveCount(0)
  await expect(page.getByTestId('outfit-figure')).toHaveCount(0)
  await expect(preview.locator('[data-testid^="plan-free-day-"]')).toHaveCount(7)
  for (let day = 0; day < 7; day += 1)
    await expect(preview.getByTestId(`plan-free-day-${day}`)).toBeVisible()
  await expect(page.getByText(FREE_LINE, { exact: true })).toHaveCount(1)
  await expect(preview.getByText(FREE_LINE, { exact: true })).toBeVisible()

  const upgrade = page.getByTestId('plan-upgrade')
  await expect(upgrade).toHaveCount(1)
  await expect(upgrade).toHaveText('Upgrade')
  await expect(upgrade).toHaveAttribute('href', upgradeHref)
  for (const id of OLD_LOCK_IDS) await expect(page.getByTestId(id), id).toHaveCount(0)

  // P4: a member who never scrolls reads what Premium adds and reaches Upgrade.
  const band = await foldBand(page)
  const upgradeBox = (await upgrade.boundingBox())!
  expect(upgradeBox, 'Upgrade has a box').not.toBeNull()
  expect(upgradeBox.y, 'Upgrade starts below the top bar').toBeGreaterThanOrEqual(
    band.top - 1
  )
  expect(
    upgradeBox.y + upgradeBox.height,
    'Upgrade bottom inside the fold'
  ).toBeLessThanOrEqual(band.bottom + 1)
  const firstDay = (await preview.getByTestId('plan-free-day-0').boundingBox())!
  expect(upgradeBox.y, 'Upgrade sits above the sample week').toBeLessThan(firstDay.y)
}

/**
 * Planner lock findings on the page: an element whose test id names a planner lock, or the old
 * lock copy. Other Premium features (the palette advisor) keep their own locked states.
 */
function plannerLockFindings(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const ids = Array.from(document.querySelectorAll<HTMLElement>('[data-testid]'))
      .map((node) => node.dataset['testid'] ?? '')
      .filter(
        (id) =>
          (/locked/i.test(id) && /plan/i.test(id)) || /planner-rail-get-premium/i.test(id)
      )
    const text = document.body.innerText
    const copy = [
      /planner is a premium feature/i,
      /\bplanner\b[^\n]{0,60}\block/i,
      /\block[^\n]{0,60}\bplanner\b/i,
    ]
      .filter((pattern) => pattern.test(text))
      .map((pattern) => `text ${String(pattern)}`)
    return [...ids, ...copy]
  })
}

test.describe('CC-7.12 Plan for free and entitled members @local-lane', () => {
  test(
    '[P0] [7.12-E2E-030] free member: sample week, the one line and one Upgrade inside the fold, no lock',
    { annotation: [{ type: 'skipNetworkMonitoring' }] },
    async ({ page, interceptNetworkCall }) => {
      const unexpectedErrors = watchHttpErrors(page, [PLANNER_REFUSAL])
      const plannerReads = countPlannerReads(page)
      const fixture = await openFreeMember(page, interceptNetworkCall)
      await page.goto('/looks?segment=plan')
      await waitForShellSettled(page, fixture.router)
      await expect(segment(page, 'plan')).toHaveAttribute('aria-selected', 'true')

      await expectFreePreview(page, '/settings/premium')
      // The preview answers the planner's own refusal, not a guess before the read.
      expect(plannerReads()).toBeGreaterThan(0)
      await expect(page.getByTestId('planner-days')).toHaveCount(0)

      fixture.setScreen('profile')
      await page.getByTestId('plan-upgrade').click()
      await expect(page).toHaveURL(/\/settings\/premium$/)
      await expect(page.getByTestId('premium-subscription-section')).toBeVisible()
      expect(unexpectedErrors()).toEqual([])
    }
  )

  test('[P0] [7.12-E2E-031] entitled member: the week renders with no preview and no Upgrade', async ({
    page,
    interceptNetworkCall,
  }) => {
    // The shell default answers the planner with a week (the failing control for E2E-030).
    const fixture = await openLooksFixture(page, interceptNetworkCall, {
      looks: LOOKS,
      capsules: CAPSULES,
    })
    await page.goto('/looks?segment=plan')
    await waitForShellSettled(page, fixture.router)
    await expect(segment(page, 'plan')).toHaveAttribute('aria-selected', 'true')

    await expect(page.getByTestId('planner-days')).toBeVisible()
    await expect(page.getByTestId('planner-time-of-day')).toHaveCount(0)
    await expect(page.getByTestId('planner-retry-2026-11-20')).toBeVisible()
    await expect(page.getByTestId('plan-free-preview')).toHaveCount(0)
    await expect(page.getByTestId('plan-upgrade')).toHaveCount(0)
    await expect(page.getByText(FREE_LINE, { exact: true })).toHaveCount(0)
    for (const id of OLD_LOCK_IDS) await expect(page.getByTestId(id), id).toHaveCount(0)
  })

  test('all seven selections preserve the phone fold and the member preference', async ({
    page,
    interceptNetworkCall,
  }, testInfo) => {
    const fixture = await openLooksFixture(page, interceptNetworkCall, {
      looks: LOOKS,
      capsules: CAPSULES,
      storedSession: true,
    })
    const labels = ['Morning', 'Midday', 'Evening']
    servePlannerFixture(interceptNetworkCall, plannerFixture())
    const plannerReads = countPlannerReads(page)
    const savedLookWrites: string[] = []
    page.on('request', (request) => {
      const path = new URL(request.url()).pathname
      if (path.includes('/wardrobe/saved-looks') && request.method() !== 'GET') {
        savedLookWrites.push(`${request.method()} ${path}`)
      }
    })

    await page.goto('/looks?segment=plan')
    await waitForShellSettled(page, fixture.router)
    const choice = page.getByTestId('planner-time-of-day')
    const options = page.getByTestId('planner-time-of-day-options')
    const day = page.getByTestId(`planner-day-${PLAN_DATE}`)
    const outfits = day.locator('[data-testid^="planner-outfit-"]')
    const expectSlots = async (slots: (typeof SCENARIOS)[number][]) => {
      const selectedLabels = slots.map((slot) => labels[SCENARIOS.indexOf(slot)]!)
      if (slots.length === 3) {
        await expect(choice).toHaveAccessibleName('Times of day, All three')
        await expect(choice).toHaveAccessibleDescription('Morning, Midday, and Evening')
      } else {
        await expect(choice).toHaveAccessibleName(
          new RegExp(`^Times of day, ${selectedLabels.join('.*')}$`)
        )
      }
      await expect(outfits).toHaveCount(slots.length)
      for (const [index, scenario] of slots.entries()) {
        const outfit = outfits.nth(index)
        await expect(outfit).toHaveAttribute('data-testid', `planner-outfit-${scenario}`)
        await expect(
          outfit.getByText(selectedLabels[index]!, { exact: true })
        ).toBeVisible()
        await expect(outfit).toContainText(`${scenario} fit 1`)
      }
    }

    await expectSlots(['morning'])
    await expect(choice).toHaveAttribute('aria-expanded', 'false')
    await expect(options).toHaveCount(0)
    const action = day.getByTestId(`planner-reshuffle-${PLAN_DATE}`)
    await expectInFold(page, outfits.first(), 'first Plan outfit')
    await expectInFold(page, action, 'Plan daily action')
    const compactViewport = { width: 360, height: 640 }
    await page.setViewportSize(compactViewport)
    await expectInFold(page, outfits.first(), 'first Plan outfit at 360 × 640')
    await expectInFold(page, action, 'Plan daily action at 360 × 640')
    const tripsEntry = page.getByTestId('planner-trips-entry')
    await expectInFold(page, tripsEntry, 'Trips entry at 360 × 640')
    const band = await foldBand(page)
    const dailyAction = (await action.boundingBox())!
    expect(dailyAction.y + dailyAction.height).toBeLessThanOrEqual(band.bottom + 1)
    await testInfo.attach('plan-360x640-first-fold', {
      body: JSON.stringify({
        viewport: compactViewport,
        band,
        outfit: await outfits.first().boundingBox(),
        dailyAction,
        tripsEntry: await tripsEntry.boundingBox(),
      }),
      contentType: 'application/json',
    })
    await page.setViewportSize(screenBudget.measure.viewport)
    const measurement = await measureWebScreen(page, 'looks')
    expectMeasureFloors(measurement, 'looks')
    expect(measurement.targetsAboveFold.map(({ key }) => key)).toContain(
      'planner-time-of-day'
    )
    await expectWithinBudget(testInfo, 'looks', 'populated', measurement, {
      label: '-plan',
    })
    expect(measurement.targetsAboveFold.map(({ key }) => key)).toEqual([
      'looks-segment-saved',
      'looks-segment-ideas',
      'looks-segment-plan',
      'planner-time-of-day',
      'planner-trips-entry',
      'planner-reshuffle-2026-11-20',
      'planner-reshuffle-2026-11-21',
    ])
    await page.setViewportSize(FOLD_VIEWPORT)

    const initialReads = plannerReads()
    expect(initialReads).toBeGreaterThan(0)
    await expectChooserLabelInName(page)
    await choice.click()
    for (const [label, checked, slots] of [
      ['Midday', true, ['morning', 'midday']],
      ['Morning', false, ['midday']],
      ['Evening', true, ['midday', 'evening']],
      ['Morning', true, ['morning', 'midday', 'evening']],
      ['Midday', false, ['morning', 'evening']],
      ['Morning', false, ['evening']],
    ] as const) {
      const checkbox = options.getByRole('checkbox', { name: label })
      await checkbox.press('Space')
      await expect(checkbox).toBeFocused()
      await expect(checkbox).toBeChecked({ checked })
      await expectSlots([...slots])
      if (slots.length === 3) {
        await expect(choice).toHaveText(/All three/)
        await choice.click()
        await expect(choice).toBeFocused()
        await expect(options).toHaveCount(0)
        await expectChooserLabelInName(page)
        await choice.click()
      }
    }
    const evening = options.getByRole('checkbox', { name: 'Evening' })
    await evening.press('Space')
    await expect(evening).toBeFocused()
    await expect(evening).toBeChecked()
    await expect(page.getByTestId('planner-time-of-day-announcement')).toHaveText(
      'Choose at least one time of day.'
    )
    await expectSlots(['evening'])
    await testInfo.attach('plan-times-of-day-open', {
      body: await page.screenshot({ animations: 'disabled' }),
      contentType: 'image/png',
    })
    await choice.click()
    await expect(choice).toBeFocused()
    await expect(options).toHaveCount(0)
    expect(plannerReads()).toBe(initialReads)

    await page.reload()
    await expectSlots(['evening'])

    await segment(page, 'saved').click()
    await expect(page.locator('[data-testid^="saved-look-card-"]')).toHaveCount(2)
    await expect(page.getByTestId('saved-look-card-look-a')).toContainText(
      'Rainy commute'
    )
    await page.getByTestId('saved-look-card-look-c').click()
    await expect(page).toHaveURL(/\/looks\/saved\/look-c(\?|$)/)
    await expect(page.getByTestId('app-top-bar-title')).toHaveText('Gallery Sunday')
    await page.getByTestId('app-top-bar-back').click()
    await expect(page).toHaveURL(/\/looks\?segment=saved/)
    await segment(page, 'plan').click()
    await expect(page).toHaveURL('/looks?segment=plan')
    await expectSlots(['evening'])
    expect(fixture.savedIds()).toEqual(['look-c', 'look-a'])
    expect(savedLookWrites).toEqual([])
  })

  test('measures ready starter looks and a failed day against the phone budget', async ({
    page,
    interceptNetworkCall,
  }, testInfo) => {
    await page.setViewportSize(screenBudget.measure.viewport)
    const fixture = await openLooksFixture(page, interceptNetworkCall)
    servePlannerFixture(interceptNetworkCall, plannerFixture('sparse'))
    await page.goto('/looks?segment=plan')
    await waitForShellSettled(page, fixture.router)
    await expect(page.getByTestId('planner-outfit-morning')).toHaveCount(6)
    await expect(page.getByTestId('planner-retry-2026-11-21')).toBeVisible()
    await expect(page.getByTestId('planner-trips-entry')).toBeVisible()
    const laterAction = page.getByTestId('planner-reshuffle-2026-11-22')
    const band = await foldBand(page)
    const offFold = (await laterAction.boundingBox())!
    expect(offFold.y).toBeGreaterThanOrEqual(band.bottom)
    expect(offFold.y).toBeLessThan(screenBudget.measure.viewport.height)
    const measurement = await measureWebScreen(page, 'looks')
    expectMeasureFloors(measurement, 'looks')
    await expectWithinBudget(testInfo, 'looks', 'populated', measurement, {
      label: '-plan-sparse',
    })
    expect(measurement.targetsAboveFold.map(({ key }) => key)).toEqual([
      'looks-segment-saved',
      'looks-segment-ideas',
      'looks-segment-plan',
      'planner-time-of-day',
      'planner-trips-entry',
      'planner-reshuffle-2026-11-20',
      'planner-retry-2026-11-21',
    ])
    await testInfo.attach('sparse-plan-action-behind-tab-bar', {
      body: JSON.stringify({ band, offFold }),
      contentType: 'application/json',
    })
    await laterAction.evaluate((target) => target.scrollIntoView({ block: 'center' }))
    await expectInFold(
      page,
      laterAction,
      'later Reshuffle after scrolling past the tab bar'
    )
    await laterAction.click({ trial: true })
  })

  test('announces a day with none of the selected periods and keeps its daily action', async ({
    page,
    interceptNetworkCall,
  }) => {
    const fixture = await openLooksFixture(page, interceptNetworkCall)
    const week = plannerFixture()
    const missingDate = '2026-11-22'
    const partialDay = week.data.days.find((day) => day.planDate === missingDate)
    if (partialDay?.status !== 'ready') throw new Error('Expected a ready fixture day')
    partialDay.outfits = partialDay.outfits.filter(
      ({ scenario }) => scenario === 'morning'
    )
    servePlannerFixture(interceptNetworkCall, week)
    await page.goto('/looks?segment=plan')
    await waitForShellSettled(page, fixture.router)
    const missing = page.getByTestId(`planner-day-${missingDate}`)
    const morningOutfit = missing.getByTestId('planner-outfit-morning')
    const unavailable = missing.getByTestId(`planner-times-unavailable-${missingDate}`)
    const status = page.getByTestId('planner-times-unavailable-announcement')
    const unavailableCopy = 'No looks available for the selected times.'
    await expect(morningOutfit).toBeVisible()
    await expect(status).toHaveAttribute('role', 'status')
    await expect(status).toBeEmpty()
    const liveRegion = await status.elementHandle()

    const chooser = page.getByTestId('planner-time-of-day')
    await chooser.click()
    await page.getByRole('checkbox', { name: 'Evening' }).press('Space')
    const morning = page.getByRole('checkbox', { name: 'Morning' })
    await morning.press('Space')
    await expect(morning).toBeFocused()
    await expect(unavailable).toHaveText(unavailableCopy)
    await expect(status).toContainText('Sun, Nov 22')
    await expect(status).toContainText(unavailableCopy)
    await expect(missing.getByTestId(`planner-reshuffle-${missingDate}`)).toBeEnabled()
    await expect(missing.getByTestId(/^planner-outfit-/)).toHaveCount(0)

    await morning.press('Space')
    await expect(morning).toBeFocused()
    await expect(morningOutfit).toBeVisible()
    await expect(unavailable).toHaveCount(0)
    await expect(status).toBeEmpty()
    expect(
      await status.evaluate((current, previous) => current === previous, liveRegion)
    ).toBe(true)
    await chooser.click()
    await expect(chooser).toBeFocused()
  })

  test('keeps keyboard focus on the initiating Reshuffle until the request settles', async ({
    page,
    interceptNetworkCall,
    recurse,
  }) => {
    const fixture = await openLooksFixture(page, interceptNetworkCall)
    const week = plannerFixture('sparse')
    servePlannerFixture(interceptNetworkCall, week)
    const day = week.data.days[0]
    expect(day?.status).toBe('ready')
    const requestedDates: string[] = []
    let release!: () => void
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    void interceptNetworkCall({
      url: '**/api/v1/commerce/premium/planner/*/reshuffle',
      method: 'POST',
      handler: async (route, request) => {
        const date = new URL(request.url()).pathname.split('/').at(-2) ?? ''
        requestedDates.push(date)
        await held
        await route.fulfill({ json: { data: { day, unchanged: true } } })
      },
    })

    await page.goto('/looks?segment=plan')
    await waitForShellSettled(page, fixture.router)
    const action = page.getByTestId(`planner-reshuffle-${PLAN_DATE}`)
    const preview = page.getByTestId(`planner-preview-outfit-${PLAN_DATE}`)
    const other = page.getByTestId('planner-reshuffle-2026-11-22')
    const retry = page.getByTestId('planner-retry-2026-11-21')
    await expect(page.getByTestId(/^planner-preview-outfit-/)).toHaveCount(1)
    await expect(action).toBeEnabled()
    await action.focus()
    await expect(action).toBeFocused()

    try {
      await page.keyboard.press('Enter')
      await recurse(
        () => Promise.resolve(requestedDates.length),
        (count) => count > 0
      )
      expect(requestedDates).toEqual([PLAN_DATE])
      await expect(action).toHaveAttribute('aria-busy', 'true')
      await expect(action).toHaveAttribute('aria-disabled', 'true')
      await expect(action).toBeFocused()
      await expect(other).toBeDisabled()
      await expect(preview).toBeEnabled()
      await expect(retry).toBeEnabled()
      // Use the current keyboard focus. Locator.press would focus the button again.
      await page.keyboard.press('Space')
      await page.keyboard.press('Enter')
      await expect(action).toBeFocused()
      await page.keyboard.press('Tab')
      await expect(retry).toBeFocused()
      await page.keyboard.press('Shift+Tab')
      await expect(action).toBeFocused()
    } finally {
      release()
    }

    await expect(page.getByTestId('planner-reshuffle-announcement')).toHaveText(
      'No new combination available for this day.'
    )
    await expect(action).toBeEnabled()
    await expect(action).not.toHaveAttribute('aria-busy', 'true')
    await expect(action).toBeFocused()
    await expect(other).toBeEnabled()
    expect(requestedDates).toEqual([PLAN_DATE])
  })

  test('[P0] [7.12-E2E-033] signed out: Plan shows the preview, Upgrade opens sign-in with no return path and no purchase call', async ({
    page,
  }) => {
    const commerce: string[] = []
    page.on('request', (request) => {
      if (PURCHASE_OR_ENTITLEMENT.test(request.url())) commerce.push(request.url())
    })
    await page.goto('/looks?segment=plan')
    await expect(segment(page, 'plan')).toHaveAttribute('aria-selected', 'true')
    await expectFreePreview(page, '/signin')
    await expect(page.getByTestId('planner-trips-entry')).toHaveCount(0)

    await page.getByTestId('plan-upgrade').click()
    // P5 as countered: sign-in gains no return address.
    await expect(page).toHaveURL(/\/signin$/)
    expect(commerce).toEqual([])
  })
})

test.describe('CC-7.12 no Planner lock outside Plan @local-lane', () => {
  test(
    '[P0] [7.12-E2E-032] control: on Plan the free preview shows and the probe finds no lock, and it does find a planted one',
    { annotation: [{ type: 'skipNetworkMonitoring' }] },
    async ({ page, interceptNetworkCall }) => {
      const unexpectedErrors = watchHttpErrors(page, [PLANNER_REFUSAL])
      const fixture = await openFreeMember(page, interceptNetworkCall)
      await page.goto('/looks?segment=plan')
      await waitForShellSettled(page, fixture.router)
      // The free state is on screen, so a surviving lock would render here first.
      await expect(page.getByTestId('plan-free-preview')).toBeVisible()
      expect(await plannerLockFindings(page)).toEqual([])

      // The probe sees a lock when one is there.
      await page.evaluate(() => {
        const node = document.createElement('div')
        node.dataset['testid'] = 'planner-rail-locked'
        node.id = 'planted-planner-lock'
        node.textContent = 'The 7-Day Planner is a Premium feature'
        document.querySelector('main')?.append(node)
      })
      expect(await plannerLockFindings(page)).toEqual([
        'planner-rail-locked',
        'text /planner is a premium feature/i',
      ])
      await page.evaluate(() => document.getElementById('planted-planner-lock')?.remove())
      expect(unexpectedErrors()).toEqual([])
    }
  )

  /** Every tab, the Looks segments and the CC-7.11 sub-screens at their CC-7.12 addresses. */
  const WALK: {
    path: string
    screen: ShellScreen
    gate: boolean
    cookieProfile?: boolean
  }[] = [
    { path: '/', screen: 'home', gate: true },
    { path: '/wardrobe', screen: 'closet', gate: true },
    { path: '/looks?segment=saved', screen: 'looks', gate: true },
    { path: '/looks?segment=ideas', screen: 'looks', gate: true },
    { path: '/community', screen: 'community', gate: true },
    { path: '/settings', screen: 'profile', gate: true },
    { path: '/wardrobe?garment=shell-garment-1', screen: 'closet', gate: true },
    { path: '/wardrobe/onboarding', screen: 'closet', gate: false },
    { path: '/wardrobe/silhouette', screen: 'closet', gate: false },
    { path: '/looks/capsules', screen: 'looks', gate: false },
    { path: '/looks/saved/look-a', screen: 'looks', gate: false },
    { path: '/settings/style', screen: 'profile', gate: false },
    { path: '/palette', screen: 'profile', gate: false },
    { path: '/notification-settings', screen: 'profile', gate: false },
    { path: '/guardian/dashboard', screen: 'profile', gate: false, cookieProfile: true },
    { path: '/teen/dashboard', screen: 'profile', gate: false, cookieProfile: true },
  ]
  for (const stop of WALK) {
    test(
      `[P0] [7.12-E2E-032] free member on ${stop.path}: no Planner lock`,
      { annotation: [{ type: 'skipNetworkMonitoring' }] },
      async ({ page, interceptNetworkCall }) => {
        const unexpectedErrors = watchHttpErrors(page, [PLANNER_REFUSAL])
        // Sub-screens read more than the shell serves: an empty page for the rest, registered
        // first so every fixture read answers before it (as sub-screen-back.spec.ts does).
        await page.route('**/api/v1/**', (route) =>
          route.request().method() === 'GET'
            ? route.fulfill({ json: { data: [], total: 0, limit: 20, offset: 0 } })
            : route.fallback()
        )
        const fixture = await openFreeMember(page, interceptNetworkCall)
        if (stop.cookieProfile) {
          // The dashboards read the profile with the cookie session, which the router refuses.
          const { json } = bodies(fixture.memberId, true)
          await page.route('**/api/v1/user/profile', (route) =>
            route.request().method() === 'GET'
              ? route.fulfill({ json: json.profile })
              : route.fallback()
          )
        }
        fixture.setScreen(stop.screen)
        await page.goto(stop.path)
        if (stop.gate) await waitForShellSettled(page, fixture.router)
        await expect(page.getByTestId('app-top-bar-title')).toBeVisible()
        await expect
          .poll(() => fixture.router.inflight(), { message: 'fixture reads in flight' })
          .toBe(0)

        expect(await plannerLockFindings(page)).toEqual([])
        for (const id of OLD_LOCK_IDS)
          await expect(page.getByTestId(id), id).toHaveCount(0)
        expect(unexpectedErrors()).toEqual([])
      }
    )
  }
})

test.describe('CC-7.12 one click to Plan and the old addresses @local-lane', () => {
  const members = ['free', 'premium'] as const
  for (const member of members) {
    test(
      `[P0] [7.12-E2E-034] ${member}: Today's Plan your week opens Looks on Plan in one click`,
      { annotation: member === 'free' ? [{ type: 'skipNetworkMonitoring' }] : [] },
      async ({ page, interceptNetworkCall }) => {
        const unexpectedErrors = watchHttpErrors(page, [PLANNER_REFUSAL])
        const visited: string[] = []
        page.on('framenavigated', (frame) => {
          if (frame === page.mainFrame()) visited.push(new URL(frame.url()).pathname)
        })
        const fixture =
          member === 'free'
            ? await openFreeMember(page, interceptNetworkCall)
            : await openLooksFixture(page, interceptNetworkCall, { looks: LOOKS })
        fixture.setScreen('home')
        await page.goto('/')
        await waitForShellSettled(page, fixture.router)

        const control = page.getByTestId('home-plan-week')
        await expect(control).toHaveAttribute('href', '/looks?segment=plan')
        fixture.setScreen('looks')
        await control.click()
        await expect(page).toHaveURL(/\/looks\?segment=plan$/)
        await expect(segment(page, 'plan')).toHaveAttribute('aria-selected', 'true')
        if (member === 'premium')
          await expect(page.getByTestId('planner-days')).toBeVisible()
        else await expect(page.getByTestId('plan-free-preview')).toBeVisible()
        // One click, no hop: the old Plan route never loads on the way.
        expect(visited.filter((path) => path === '/looks/plan')).toEqual([])
        expect(unexpectedErrors()).toEqual([])
      }
    )
  }

  test('[P0] [7.12-E2E-035] /looks/plan and /?planner=1 answer a server redirect to Looks on Plan', async ({
    page,
  }) => {
    for (const from of ['/looks/plan', '/?planner=1']) {
      const response = await page.request.get(from, { maxRedirects: 0 })
      expect([307, 308], `${from} status`).toContain(response.status())
      const location = new URL(response.headers()['location']!, 'http://localhost')
      expect(location.pathname, from).toBe('/looks')
      expect(location.searchParams.get('segment'), from).toBe('plan')
      // Next carries the source query along; only the legacy key may ride with it.
      for (const key of location.searchParams.keys())
        expect(['segment', 'planner'], `${from} query ${key}`).toContain(key)
    }
    // Control: Today without the legacy key is no redirect.
    const today = await page.request.get('/', { maxRedirects: 0 })
    expect(today.status()).toBe(200)

    // In the browser the legacy key is dropped and Plan opens.
    await page.goto('/?planner=1')
    await expect(page).toHaveURL(/\/looks\?segment=plan$/)
    await expect(segment(page, 'plan')).toHaveAttribute('aria-selected', 'true')
    await page.goto('/looks/plan')
    await expect(page).toHaveURL(/\/looks\?segment=plan$/)
    await expect(page.getByTestId('plan-free-preview')).toBeVisible()
  })
})

test.describe('CC-7.12 guardian-pending teen @local-lane', () => {
  test('[P0] [7.12-E2E-060] a guardian-pending teen opens every segment, the detail and the capsule manager with the same taps', async ({
    page,
    interceptNetworkCall,
  }) => {
    const fixture = await openLooksFixture(page, interceptNetworkCall, {
      mode: 'guardian-pending',
      looks: LOOKS,
      capsules: CAPSULES,
    })
    await page.goto('/looks')
    await waitForShellSettled(page, fixture.router)

    await expect(segment(page, 'saved')).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByTestId('saved-look-card-look-c')).toBeVisible()
    await segment(page, 'ideas').click()
    await expect(page).toHaveURL(/\/looks\?segment=ideas$/)
    await expect(page.getByTestId('member-lookbook')).toBeVisible()
    await segment(page, 'plan').click()
    await expect(page).toHaveURL(/\/looks\?segment=plan$/)
    await expect(page.getByTestId('member-lookbook')).toHaveCount(0)
    await expect(page.getByTestId('looks-first-content')).toBeVisible()
    await segment(page, 'saved').click()
    await expect(page).toHaveURL(/\/looks\?segment=saved$/)
    await expect(page.getByTestId('member-lookbook')).toHaveCount(0)

    await page.getByTestId('saved-look-card-look-c').click()
    await expect(page).toHaveURL(/\/looks\/saved\/look-c\?from=all$/)
    await expect(page.getByTestId('app-top-bar-title')).toHaveText('Gallery Sunday')
    await expect(page.getByTestId('saved-look-detail')).toBeVisible()
    await page.getByTestId('app-top-bar-back').click()
    await expect(page).toHaveURL(/\/looks\?segment=saved$/)

    await page.getByTestId('looks-filter-capsules').click()
    await expect(page).toHaveURL(/filter=capsules/)
    await page.getByTestId('looks-manage-capsules').click()
    await expect(page).toHaveURL(/\/looks\/capsules$/)
    await expect(page.getByTestId('app-top-bar-title')).toHaveText('Outfit capsules')
  })

  test(
    '[P0] [7.12-E2E-061] a guardian-pending teen on Plan sees the preview with Upgrade to Profile Premium',
    { annotation: [{ type: 'skipNetworkMonitoring' }] },
    async ({ page, interceptNetworkCall }) => {
      const unexpectedErrors = watchHttpErrors(page, [PLANNER_REFUSAL])
      const fixture = await openLooksFixture(page, interceptNetworkCall, {
        mode: 'guardian-pending',
        looks: LOOKS,
        planner: 'free',
      })
      await page.goto('/looks?segment=plan')
      await waitForShellSettled(page, fixture.router)
      await expectFreePreview(page, '/settings/premium')

      // The existing teen purchase rules live in Profile's Premium section; Upgrade lands there.
      fixture.setScreen('profile')
      await page.getByTestId('plan-upgrade').click()
      await expect(page).toHaveURL(/\/settings\/premium$/)
      await expect(page.getByTestId('premium-subscription-section')).toBeVisible()
      expect(unexpectedErrors()).toEqual([])
    }
  )
})
