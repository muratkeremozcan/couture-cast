/**
 * Story 5.3 Decision 3 owner: `5.3-UTIL-007`, the "both entry points agree" test.
 *
 * `packages/utils/src/contrast.spec.ts` reserves this id but cannot host the test
 * itself: `packages/utils` is an isolated npm workspace package (its
 * `tsconfig.typecheck.json` pins `rootDir` to the package directory), and reaching
 * out to `playwright/support/helpers/accessibility.ts` would both violate that
 * rootDir and pull `@playwright/test` types into a package that has no reason to
 * depend on Playwright. `playwright/` is not an npm workspace at all, so this file
 * runs under the root `vitest` binary directly rather than through the Playwright
 * test runner, which only discovers files under `playwright/tests`
 * (`playwright/config/base.config.ts`'s `testDir`) and expects `@playwright/test`'s
 * `test`/`expect`, not vitest's. Wired into `npm run test:playwright-unit`, which
 * `prepare:playwright` runs before every local Playwright entrypoint and the
 * playwright-unit job of pr-checks.yml runs in CI, so nobody has to remember to
 * run it by hand.
 *
 * The proof itself: `accessibility.ts`'s `contrastRatio` takes CSS `rgb()` strings
 * and is now a thin adapter that converts to hex and delegates to
 * `@couture/utils`'s `contrastRatio`. This asserts the two entry points return the
 * same number for the same color, so the adapter rewrite is provably a pure
 * delegation and not a second implementation with its own rounding drift.
 */
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { contrastRatioRgb, contrastRatio as hexContrastRatio } from '@couture/utils'
import { contrastRatio as rgbContrastRatio } from './accessibility'

describe('accessibility.ts contrastRatio adapter (5.3-UTIL-007)', () => {
  it('returns the same ratio as the @couture/utils hex entry point for the same color', () => {
    // Sapphire on Pearl, the 5.3-UTIL-001 fixture pinned in
    // packages/utils/src/contrast.spec.ts, reused here so both suites are proving
    // the same real-world pairing rather than an arbitrary throwaway color.
    const foregroundHex = '#1F4E79'
    const backgroundHex = '#F4F6FB'

    const viaHex = hexContrastRatio(foregroundHex, backgroundHex)
    const viaRgb = rgbContrastRatio('rgb(31, 78, 121)', 'rgb(244, 246, 251)')

    expect(viaRgb).toBeCloseTo(viaHex, 10)
    expect(viaRgb).toBeCloseTo(8.01, 2)
  })

  it('agrees for the focus-ring pairing commerce-affiliate-preferences.spec.ts asserts', () => {
    // The gold focus ring (`#C9A14A`, the box-shadow color that spec checks
    // separately) against the dark settings surface it actually renders on.
    const ringHex = '#C9A14A'
    const darkSurfaceHex = '#0A0A0A'

    const viaHex = hexContrastRatio(ringHex, darkSurfaceHex)
    const viaRgb = rgbContrastRatio('rgb(201, 161, 74)', 'rgb(10, 10, 10)')

    expect(viaRgb).toBeCloseTo(viaHex, 10)
  })
})

// Learning path Step 110: contract and integration test reliability (one contrast implementation).
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-110-contract-and-integration-test-reliability
describe('contrastRatio without a hex round trip (8.7-UNIT-008)', () => {
  /*
   * CC-8.7 deleted the inline copy in `accessibility-hardening.spec.ts` (deferred-work.md L238)
   * and pointed that spec at this adapter. The adapter used to round each `rgb()` channel to a
   * byte for the hex entry point; computed styles can carry fractional channels, and rounding
   * moved a ratio by up to 0.03, enough to flip a pairing that sits on the 3:1 or 4.5:1 line.
   * The expected values below are the deleted inline formula's output, unrounded.
   */
  it.each([
    ['rgb(201.4, 161.6, 74.2)', 'rgb(10.3, 10.3, 10.3)', 8.2200462371],
    ['rgb(127.5, 127.5, 127.5)', 'rgb(255, 255, 255)', 3.9766530249],
    ['rgb(118.49 118.49 118.49)', 'rgb(255 255 255)', 4.5106552927],
    ['rgba(47, 51, 61, 0.8)', 'rgb(247, 251, 255)', 12.1542401811],
  ])('scores %s on %s at the unrounded ratio', (left, right, expected) => {
    expect(rgbContrastRatio(left, right)).toBeCloseTo(expected, 9)
    expect(rgbContrastRatio(right, left)).toBeCloseTo(expected, 9)
  })

  it('matches the channel entry point in @couture/utils for whole channels', () => {
    expect(contrastRatioRgb([31, 78, 121], [244, 246, 251])).toBeCloseTo(
      hexContrastRatio('#1F4E79', '#F4F6FB'),
      12
    )
    expect(contrastRatioRgb([127.5, 127.5, 127.5], [255, 255, 255])).toBeCloseTo(
      3.9766530249,
      9
    )
  })

  it('still refuses a value that is not an rgb() color', () => {
    expect(() => rgbContrastRatio('transparent', 'rgb(255, 255, 255)')).toThrow(
      /Expected an RGB color/
    )
  })
})

describe('one contrast maths body (8.7-UNIT-009)', () => {
  /*
   * Code that runs inside `page.evaluate` executes in the browser and cannot import a Node
   * module, so it keeps its own luminance maths. Every other copy imports `@couture/utils`.
   */
  const BROWSER_SIDE = new Set([
    'playwright/support/helpers/app-shell.ts',
    'playwright/support/helpers/painted-contrast.ts',
  ])
  const CANONICAL = 'packages/utils/src/contrast.ts'

  it('keeps the WCAG luminance weights in the canonical file and browser-side code only', () => {
    const repoRoot = path.resolve(__dirname, '../../..')
    const listed = execFileSync(
      'git',
      [
        'grep',
        '-l',
        '-E',
        '0\\.2126([^0-9]|$)',
        '--',
        '*.ts',
        '*.tsx',
        '*.mts',
        '*.mjs',
        '*.js',
      ],
      { cwd: repoRoot, encoding: 'utf8' }
    )
      .split('\n')
      .filter(Boolean)

    expect(listed).toContain(CANONICAL)
    const extra = listed.filter((file) => file !== CANONICAL && !BROWSER_SIDE.has(file))
    expect(extra, 'import contrastRatio or contrastRatioRgb from @couture/utils').toEqual(
      []
    )
  })
})
