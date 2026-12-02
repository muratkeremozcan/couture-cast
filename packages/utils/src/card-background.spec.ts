// Learning path Step 108: Premium state resilience.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-108-premium-state-resilience
/**
 * Story CC-8.5 AC5: Winter Metallic's card is the two-stop gradient
 * `linear-gradient(135deg,#F7FBFF,#E9EDF6)` (ux-color-themes.html:57), `cardBg` is a stop list on
 * every palette and scheme, and text contrast is audited at both stops. Before 8.5 the card
 * shipped the solid Ice end because neither carrier could hold a gradient (deferred-work.md
 * L224-236).
 *
 * Web carriers (spec Decision 6): `--cc-theme-card-bg` keeps the LAST stop as channels (the solid
 * fallback and the worst-case contrast stop) and `--cc-theme-card-bg-image` carries the gradient
 * or `none`. Native renders the same stops through `ThemeCardSurface`.
 */
import { describe, expect, it } from 'vitest'
import { contrastRatio } from './contrast'
import {
  buildDesignTokenCssRules,
  hexToChannels,
  PREMIUM_PALETTE_KEYS,
  premiumPalettes,
  type ColorScheme,
} from './design-tokens'

const SCHEMES: readonly ColorScheme[] = ['light', 'dark']
const ALL_KEYS = ['default', ...PREMIUM_PALETTE_KEYS] as const
const WINTER_GRADIENT = 'linear-gradient(135deg,#F7FBFF,#E9EDF6)'
const IMAGE = '--cc-theme-card-bg-image'
const SOLID = '--cc-theme-card-bg'
const DARK_MEDIA = '@media (prefers-color-scheme: dark)'

type Declarations = Record<string, string>

const rules = buildDesignTokenCssRules()
const darkRules = rules[DARK_MEDIA] as Record<string, Declarations>
const lightRule = (selector: string) => rules[selector] as Declarations
const paletteSelector = (key: string) => `[data-theme='${key}']`

describe('8.5-UNIT-CARD-01 cardBg is a stop list on every palette and scheme', () => {
  const cases = ALL_KEYS.flatMap((key) => SCHEMES.map((scheme) => ({ key, scheme })))

  it.each(cases)('$key $scheme is a non-empty list of hex stops', ({ key, scheme }) => {
    const stops = premiumPalettes[key][scheme].cardBg
    expect(Array.isArray(stops)).toBe(true)
    expect(stops.length).toBeGreaterThanOrEqual(1)
    for (const stop of stops) expect(stop).toMatch(/^#[0-9A-F]{6}$/)
  })

  it('Winter Metallic light is Glacier then Ice, in that order', () => {
    expect(premiumPalettes.winter_metallic.light.cardBg).toEqual(['#F7FBFF', '#E9EDF6'])
  })

  it('every other entry, Winter Metallic dark included, is one stop', () => {
    const multiStop = cases
      .filter(({ key, scheme }) => premiumPalettes[key][scheme].cardBg.length > 1)
      .map(({ key, scheme }) => `${key}:${scheme}`)
    expect(multiStop).toEqual(['winter_metallic:light'])
    expect(premiumPalettes.winter_metallic.dark.cardBg).toEqual(['#1E222A'])
  })
})

describe('8.5-UNIT-CARD-02 text contrast is audited at both Winter stops', () => {
  const { cardText, cardBg } = premiumPalettes.winter_metallic.light

  it('Gunmetal on Glacier pins 12.15:1 and on Ice 10.78:1', () => {
    expect(contrastRatio(cardText, cardBg[0])).toBeCloseTo(12.15, 2)
    expect(contrastRatio(cardText, cardBg[1]!)).toBeCloseTo(10.78, 2)
  })

  it('the last stop, which web paints as the solid fallback, is the worst-case stop', () => {
    const ratios = cardBg.map((stop) => contrastRatio(cardText, stop))
    expect(Math.min(...ratios)).toBe(ratios[ratios.length - 1])
  })
})

describe('8.5-UNIT-CARD-03 the web carriers', () => {
  it('Winter Metallic light emits the 135deg gradient and the Ice solid fallback', () => {
    const winter = lightRule(paletteSelector('winter_metallic'))
    expect(winter[IMAGE]).toBe(WINTER_GRADIENT)
    expect(winter[SOLID]).toBe(hexToChannels('#E9EDF6'))
  })

  it('Winter Metallic dark emits no gradient', () => {
    const winter = darkRules[paletteSelector('winter_metallic')]!
    expect(winter[IMAGE]).toBe('none')
    expect(winter[SOLID]).toBe(hexToChannels('#1E222A'))
  })

  it.each(ALL_KEYS.filter((key) => key !== 'winter_metallic'))(
    '%s emits none in both schemes',
    (key) => {
      expect(lightRule(paletteSelector(key))[IMAGE]).toBe('none')
      expect(darkRules[paletteSelector(key)]![IMAGE]).toBe('none')
    }
  )

  it(':root restates the Default palette with no gradient in both schemes', () => {
    expect(lightRule(':root')[IMAGE]).toBe('none')
    expect(darkRules[':root']![IMAGE]).toBe('none')
  })

  it('the explicit appearance overrides follow the scheme, so a dark override drops the gradient', () => {
    const lightOverride = Object.entries(rules).find(
      ([selector]) =>
        selector.startsWith(":root[data-appearance='light']") &&
        selector.includes(paletteSelector('winter_metallic'))
    )?.[1] as Declarations | undefined
    const darkOverride = Object.entries(rules).find(
      ([selector]) =>
        selector.startsWith(":root[data-appearance='dark']") &&
        selector.includes(paletteSelector('winter_metallic'))
    )?.[1] as Declarations | undefined
    expect(lightOverride?.[IMAGE]).toBe(WINTER_GRADIENT)
    expect(darkOverride?.[IMAGE]).toBe('none')
  })
})
