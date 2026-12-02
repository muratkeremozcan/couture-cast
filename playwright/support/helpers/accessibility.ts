// Story 3.8 Task 5 step 3 owner: implement reusable AxeBuilder accessibility scanning helper in playwright/support/helpers/accessibility.ts
import { expect, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { contrastRatioRgb } from '@couture/utils'

export interface CheckA11yOptions {
  includeTags?: string[]
  includedImpacts?: ('critical' | 'serious' | 'moderate' | 'minor')[]
  disableRules?: string[]
  excludeSelectors?: string[]
}

export async function waitForAccessibilityReady(page: Page): Promise<void> {
  // Deliberately a DOM presence check, not a role query: `AccessibleModal` sets
  // `aria-hidden="true"` and `inert` on the app shell (and therefore this <main>)
  // while a modal is open, by design -- see accessible-modal.tsx. `checkA11y` calls
  // this readiness gate for pages that scan a page WITH an open modal covering it
  // (e.g. wardrobe-garment-capture.spec.ts), where `getByRole('main')` correctly
  // finds nothing, but the underlying element is still there and still what the
  // caller needs to wait for. `#main-content` is a load-bearing, stable id (the
  // skip-link target on every page, per settings/page.tsx's docblock), not a
  // fragile accident.
  await page.locator('main#main-content').waitFor({ state: 'visible' })
  await page.evaluate(async () => {
    await document.fonts?.ready
    // An entry animation (e.g. the planner rail's 280 ms opacity fade) blends text
    // into its background, so axe would measure colors no user sees once it ends.
    // Infinite animations (loading pulses) never finish and are left running.
    await Promise.all(
      document
        .getAnimations()
        .filter((animation) => animation.effect?.getComputedTiming().endTime !== Infinity)
        .map((animation) => animation.finished.catch(() => undefined))
    )
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
    })
  })
}

/**
 * Performs automated WCAG 2.1 A and AA accessibility scans on the active page.
 */
export async function checkA11y(page: Page, options?: CheckA11yOptions): Promise<void> {
  await waitForAccessibilityReady(page)
  const builder = new AxeBuilder({ page }).withTags(
    options?.includeTags ?? ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']
  )

  if (options?.disableRules) {
    builder.disableRules(options.disableRules)
  }

  if (options?.excludeSelectors) {
    for (const selector of options.excludeSelectors) {
      builder.exclude(selector)
    }
  }

  const results = await builder.analyze()

  const includedImpacts = options?.includedImpacts
  const violations = includedImpacts
    ? results.violations.filter((violation) => {
        const impact = violation.impact
        return (
          impact !== null &&
          impact !== undefined &&
          includedImpacts.includes(impact) === true
        )
      })
    : results.violations

  expect(
    violations,
    `Accessibility violations found:\n${JSON.stringify(violations, null, 2)}`
  ).toEqual([])
}

function parseRgb(value: string): [number, number, number] {
  const channels = value
    .match(/[\d.]+/g)
    ?.slice(0, 3)
    .map(Number)
  if (!channels || channels.length !== 3) {
    throw new Error(`Expected an RGB color, received ${value}`)
  }
  return channels as [number, number, number]
}

/**
 * WCAG relative-contrast ratio between two computed `rgb()` colors.
 *
 * Focus indicators are a non-text contrast requirement, which axe does not
 * evaluate, so a focus ring can vanish against its surface with a clean axe
 * report. Specs that care assert the ratio directly.
 *
 * Story 5.3 Decision 3 made `@couture/utils` the one canonical WCAG luminance
 * implementation in the repo. This function is an adapter over it: `parseRgb`
 * does the `rgb()`-string parsing its callers need (`getComputedStyle` returns
 * that shape, not hex, and `commerce-affiliate-preferences.spec.ts` depends on
 * this exact signature), and Story CC-8.7 hands the parsed channels straight to
 * `contrastRatioRgb`. The earlier hex round trip rounded fractional channels to
 * a byte, which can move a ratio across the 3:1 or 4.5:1 line.
 * `accessibility-hardening.spec.ts` imports this adapter; `accessibility.spec.ts`
 * beside this file pins it against the unrounded formula and the hex entry point.
 */
export function contrastRatio(left: string, right: string): number {
  return contrastRatioRgb(parseRgb(left), parseRgb(right))
}
