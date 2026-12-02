// Learning path Step 99: Make weekly Plan easier to use.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-99-make-weekly-plan-easier-to-use
// Learning path Step 97: Choose which times of day Plan shows.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-97-choose-which-times-of-day-plan-shows
// Learning path Step 92: Looks per day.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-92-looks-per-day
// Learning path Step 66: One app shell and visual system.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-66-one-app-shell-and-visual-system
// Story CC-7.9 test owner (TEA): 7.9-E2E-008, premium palettes follow the system scheme (spec D5,
// risk R3). Split from app-shell-visual-system.spec.ts so the burn-in shards spread the
// full-page contrast scans. Test design:
// _bmad-output/test-artifacts/test-design-7-9-one-app-shell-visual-system.md.
// Story CC-7.12 (Step 69): Plan week opens the Looks Plan segment (/looks?segment=plan).
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-72-calm-community-with-an-empty-state
import enUS from '../../apps/web/src/i18n/locales/en-US.json'
import { expect, test } from '../support/fixtures/merged-fixtures'
import {
  measureThroughOverlays,
  openFixtureShell,
  rgbOf,
  SCHEMES,
  SHELL_TABS,
  tokenTriples,
  waitForShellSettled,
} from '../support/helpers/app-shell'
import type { Locator } from '@playwright/test'
import {
  enterCommunitySpotlight,
  selectLatestCommunityPost,
} from '../support/helpers/community-ui'
import {
  paintedPixelsAt,
  surfacePixel,
  textContrastFailures,
} from '../support/helpers/painted-contrast'
import { contrastRatio } from '../support/helpers/accessibility'
import { plannerResponseSchema } from '@couture/api-client/contracts/http'
import {
  CARD_BACKGROUND_ANGLE_DEG,
  cardBackgroundSolid,
  hexToChannels,
  PREMIUM_PALETTE_KEYS,
  premiumPalettes,
} from '@couture/utils'

test.use({
  authSessionEnabled: false,
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
})

/*
 * 7.9-E2E-008 (spec D5, risk R3): a premium palette is the member's choice and also follows the
 * system setting, so under each scheme the palette's own variant for that scheme paints Community's
 * cards and the planner, and its text stays readable there. The palette reaches the page the way a
 * member's does: Premium's theme read names it, the app writes it on <html>, and the member moves
 * to Community and Home inside the same document. Only the theme and planner reads are answered
 * here; every other read comes from the CC-7.7 shell fixtures, and nothing is written.
 */
const PLANNER_IMAGE =
  'data:image/svg+xml,%3Csvg%20xmlns=%22http://www.w3.org/2000/svg%22%20viewBox=%220%200%201%201%22%3E%3Cpath%20d=%22M0%200h1v1H0z%22%20fill=%22blue%22/%3E%3C/svg%3E'

/** A ready seven-day week, checked against the published planner contract before it is served. */
function fixturePlannerWeek() {
  const anchor = Date.UTC(2026, 10, 20)
  const days = Array.from({ length: 7 }, (_, index) => ({
    status: 'ready' as const,
    planDate: new Date(anchor + index * 86_400_000).toISOString().slice(0, 10),
    version: 1,
    weather: {
      confidence: 'daily' as const,
      freshness: 'fresh' as const,
      condition: 'clear' as const,
      temperatureLow: 8,
      temperatureHigh: 16,
    },
    isStarterWardrobe: false,
    outfits: (['morning', 'midday', 'evening'] as const).map((scenario) => ({
      id: `shell-planner-${index}-${scenario}`,
      scenario,
      garmentIds: ['shell-garment-1'],
      // An image, so the scan reads the planner's words, not the placeholder garment emoji.
      displayGarments: [
        {
          id: 'shell-garment-1',
          category: 'top' as const,
          imageAccess: { url: PLANNER_IMAGE, expiresAt: '2099-12-31T00:00:00.000Z' },
        },
      ],
      reasoningBadges: [],
      comfortNotes: `Synthetic ${scenario} comfort note`,
      shopThisLook: null,
    })),
  }))
  return plannerResponseSchema.parse({
    data: {
      locationId: 'shell-home',
      timezone: 'America/Chicago',
      anchorDate: days[0]!.planDate,
      daysReady: 7,
      days,
    },
  })
}

test.describe('CC-7.9 premium palette follows the system scheme (7.9-E2E-008) @local-lane', () => {
  for (const scheme of SCHEMES) {
    for (const palette of ['default', ...PREMIUM_PALETTE_KEYS] as const) {
      test(`[P1] [7.9-E2E-008] ${palette} in ${scheme}: Community cards and the planner paint the palette's ${scheme} variant and stay readable`, async ({
        page,
        interceptNetworkCall,
      }) => {
        // D5: the variant for this scheme, from the one token source (D1); the other scheme's
        // variant is what a palette that ignored the system setting would paint.
        const other = scheme === 'dark' ? 'light' : 'dark'
        const expectedTriple = hexToChannels(
          cardBackgroundSolid(premiumPalettes[palette][scheme].cardBg)
        )
        const expectedSurface = rgbOf(expectedTriple)
        const otherSurface = rgbOf(
          hexToChannels(cardBackgroundSolid(premiumPalettes[palette][other].cardBg))
        )
        // Story CC-8.5 AC5: a multi-stop `cardBg` (Winter Metallic light) layers its 135deg
        // gradient over the solid last stop; every one-stop entry layers nothing.
        const stops = premiumPalettes[palette][scheme].cardBg
        const expectedImage =
          stops.length > 1
            ? `linear-gradient(${CARD_BACKGROUND_ANGLE_DEG}deg, ${stops
                .map((stop) => rgbOf(hexToChannels(stop)))
                .join(', ')})`
            : 'none'
        /** A painted pixel on the card: the solid fill, or a colour between the gradient's stops. */
        const expectPaintedSurface = (pixel: string, label: string) => {
          if (stops.length === 1) {
            expect(pixel, label).toBe(expectedSurface)
            return
          }
          expect(pixel, `${label} is not the ${other} variant`).not.toBe(otherSurface)
          const channels = (pixel.match(/\d+/g) ?? []).map(Number)
          const stopChannels = stops.map((stop) =>
            hexToChannels(stop).split(' ').map(Number)
          )
          expect(channels, label).toHaveLength(3)
          channels.forEach((value, index) => {
            const ends = stopChannels.map((stop) => stop[index]!)
            expect(
              value,
              `${label} channel ${index} between the stops`
            ).toBeGreaterThanOrEqual(Math.min(...ends))
            expect(
              value,
              `${label} channel ${index} between the stops`
            ).toBeLessThanOrEqual(Math.max(...ends))
          })
        }
        /**
         * Review follow-up: the computed image alone passes for a gradient that paints nothing
         * (`background-size: 0 0` over the solid Ice fallback, 8.5-PROBE-005). For a multi-stop
         * card, two unobstructed samples on the left padding, one high and one low, must both lie
         * between the stops and the upper (Glacier side) must be measurably lighter.
         */
        const expectGradientPainted = async (
          surface: Locator,
          upperY: number,
          label: string
        ) => {
          if (stops.length === 1) return
          const box = (await surface.boundingBox())!
          const samples = await paintedPixelsAt(surface, [
            [10, upperY],
            [10, box.height - 14],
          ])
          const [upper, lower] = samples.map((pixel) => `rgb(${pixel.join(', ')})`)
          expectPaintedSurface(upper!, `${label} upper sample`)
          expectPaintedSurface(lower!, `${label} lower sample`)
          const sum = (pixel: number[]) =>
            pixel.reduce((total, value) => total + value, 0)
          expect(
            sum(samples[0]!) - sum(samples[1]!),
            `${label}: the Glacier side paints lighter than the Ice side`
          ).toBeGreaterThanOrEqual(3)
        }
        const normal = (triple: string | undefined) =>
          (triple ?? '').trim().split(/\s+/).join(' ')

        await page.emulateMedia({ colorScheme: scheme })
        const { router, setScreen } = await openFixtureShell(page, interceptNetworkCall, {
          mode: 'populated',
          screen: 'profile',
        })
        // Registered after the shell router, so these two answers take precedence over it.
        const themeRead = interceptNetworkCall({
          method: 'GET',
          url: '**/api/v1/commerce/premium/theme',
          fulfillResponse: {
            status: 200,
            body: {
              data: {
                theme: palette === 'default' ? null : palette,
                isEntitled: true,
                themesEnabled: true,
              },
            },
          },
        })
        const plannerRead = interceptNetworkCall({
          method: 'GET',
          url: '**/api/v1/commerce/premium/planner*',
          fulfillResponse: { status: 200, body: fixturePlannerWeek() },
        })

        await page.goto(SHELL_TABS.profile.path)
        await page.getByTestId('profile-premium-row').click()
        await expect(page).toHaveURL('/settings/premium')
        await expect(page.getByTestId(`premium-theme-option-${palette}`)).toHaveAttribute(
          'aria-pressed',
          'true'
        )
        expect((await themeRead).status).toBe(200)
        await waitForShellSettled(page, router)
        const html = page.locator('html')
        await expect(html).toHaveAttribute(
          'data-theme',
          palette === 'default' ? '' : palette
        )
        expect(
          normal((await tokenTriples(page))['--cc-theme-card-bg']),
          'palette card token on the root'
        ).toBe(normal(expectedTriple))

        // Community, reached inside the same document: the palette stays applied.
        setScreen('community')
        await page.getByTestId(SHELL_TABS.community.nav).click()
        await expect(page).toHaveURL(/\/community$/)
        await waitForShellSettled(page, router)
        await expect(html).toHaveAttribute(
          'data-theme',
          palette === 'default' ? '' : palette
        )
        const community = page.getByTestId('community-page')
        const assertCardPalette = async (card: Locator) => {
          const name = (await card.getAttribute('data-testid')) ?? 'card'
          const computed = await card.evaluate(
            (el) => getComputedStyle(el).backgroundColor
          )
          expect(computed, `${name} computed surface`).toBe(expectedSurface)
          expect(computed, `${name} is not the ${other} variant`).not.toBe(otherSurface)
          expect(
            await card.evaluate((el) => getComputedStyle(el).backgroundImage),
            `${name} computed gradient`
          ).toBe(expectedImage)
          // Read painted card fill at the edge of the transparent title button.
          const title = card.getByRole('heading').getByRole('button')
          // Center the sample above the fixed bottom nav, which can cover a title in the viewport.
          await title.evaluate((button) =>
            button.scrollIntoView({ block: 'center', behavior: 'instant' })
          )
          expectPaintedSurface(await surfacePixel(title, 2), `${name} painted surface`)
          const titleBox = (await title.boundingBox())!
          const cardBox = (await card.boundingBox())!
          await expectGradientPainted(card, titleBox.y - cardBox.y + 2, name)
          await measureThroughOverlays(page)
          const report = card.getByRole('button', { name: enUS.community.card.report })
          await expect(report).toBeHidden()
          expect(await textContrastFailures(card), `${name} text`).toEqual([])
        }
        for (const id of ['shell-look-1', 'shell-look-2']) {
          await assertCardPalette(await selectLatestCommunityPost(page, id))
        }
        await enterCommunitySpotlight(page)
        const ranked = community.getByTestId('spotlight-lookbook-card-shell-spot-1')
        await assertCardPalette(ranked)
        const actions = ranked.getByTestId('community-card-actions')
        const report = ranked.getByRole('button', { name: enUS.community.card.report })
        await actions.click()
        await expect(report).toBeVisible()
        expect(await textContrastFailures(report), 'open Report action').toEqual([])
        await actions.press('Escape')
        await expect(report).toBeHidden()

        // The planner, reached from Home in the same document. Story CC-7.12 D11: Plan week links
        // to the Looks Plan segment, which keeps the palette through the client navigation.
        setScreen('home')
        await page.getByTestId(SHELL_TABS.home.nav).click()
        await expect(page).toHaveURL(/\/$/)
        await waitForShellSettled(page, router)
        await expect(html).toHaveAttribute(
          'data-theme',
          palette === 'default' ? '' : palette
        )
        await page.getByTestId('home-plan-week').click()
        await expect(page).toHaveURL('/looks?segment=plan')
        await expect(html).toHaveAttribute(
          'data-theme',
          palette === 'default' ? '' : palette
        )
        expect((await plannerRead).status).toBe(200)
        const rail = page.getByRole('complementary', {
          name: enUS.commerce.premium.planner.railLabel,
        })
        await expect(rail).toBeVisible()
        await expect(rail.getByTestId('planner-days')).toBeVisible()
        await expect(rail.locator('[data-testid^="planner-outfit-"]')).toHaveCount(7)
        await expect(rail.getByTestId('planner-outfit-morning')).toHaveCount(7)
        const railSurface = await rail.evaluate(
          (el) => getComputedStyle(el).backgroundColor
        )
        expect(railSurface, 'planner computed surface').toBe(expectedSurface)
        expect(railSurface, `planner is not the ${other} variant`).not.toBe(otherSurface)
        expect(
          await rail.evaluate((el) => getComputedStyle(el).backgroundImage),
          'planner computed gradient'
        ).toBe(expectedImage)
        expectPaintedSurface(await surfacePixel(rail), 'planner painted surface')
        await expectGradientPainted(rail, 10, 'planner')
        const strings = enUS.commerce.premium.planner
        const choice = rail.getByRole('button', {
          name: `${strings.timesOfDay}, ${strings.scenario.morning}`,
        })
        await expect(choice).toHaveAttribute('aria-expanded', 'false')
        const trips = rail.getByRole('link', { name: enUS.trips.title, exact: true })
        await expect(trips).toBeVisible()
        await choice.focus()
        await page.keyboard.press('Tab')
        await expect(trips).toBeFocused()
        await page.keyboard.press('Tab')
        await expect(rail.getByTestId('planner-reshuffle-2026-11-20')).toBeFocused()
        await page.keyboard.press('Shift+Tab')
        await expect(trips).toBeFocused()
        await page.keyboard.press('Shift+Tab')
        await expect(choice).toBeFocused()
        const control = await choice.evaluate((el) => {
          const style = getComputedStyle(el)
          return {
            border: style.borderTopColor,
            fill: style.backgroundColor,
            indicator: style.outlineColor,
            outlineStyle: style.outlineStyle,
            outlineWidth: Number.parseFloat(style.outlineWidth),
          }
        })
        expect(
          contrastRatio(control.border, control.fill),
          'chooser boundary'
        ).toBeGreaterThanOrEqual(3)
        expect(control.outlineStyle).toBe('solid')
        expect(control.outlineWidth).toBeGreaterThanOrEqual(2)
        expect(
          contrastRatio(control.indicator, railSurface),
          'chooser focus indicator'
        ).toBeGreaterThanOrEqual(3)
        await page.keyboard.press('Enter')
        const options = rail.getByTestId('planner-time-of-day-options')
        const morning = options.getByRole('checkbox', { name: strings.scenario.morning })
        await page.keyboard.press('Tab')
        await expect(morning).toBeFocused()
        await expect(morning).toBeChecked()
        const checkboxStyle = await morning.locator('..').evaluate((el) => {
          const style = getComputedStyle(el)
          return {
            border: style.borderTopColor,
            fill: style.backgroundColor,
            outline: style.outlineColor,
            outlineWidth: Number.parseFloat(style.outlineWidth),
            outlineStyle: style.outlineStyle,
          }
        })
        expect(
          contrastRatio(checkboxStyle.border, checkboxStyle.fill)
        ).toBeGreaterThanOrEqual(3)
        expect(contrastRatio(checkboxStyle.outline, railSurface)).toBeGreaterThanOrEqual(
          3
        )
        expect(checkboxStyle.outlineWidth).toBeGreaterThanOrEqual(2)
        expect(checkboxStyle.outlineStyle).toBe('solid')
        await expect(options.getByRole('checkbox')).toHaveCount(3)
        await measureThroughOverlays(page)
        expect(await textContrastFailures(rail), 'planner text').toEqual([])
      })
    }
  }
})
