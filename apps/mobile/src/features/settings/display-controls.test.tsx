// Story CC-6.15b: the iOS live font-scale proof of Settings failed on the display controls.
// Each radio group repeated its visible heading as its own accessibilityLabel. VoiceOver never
// reads that label (the group is no accessibility element), but XCUITest lists the group as a
// labelled element with no drawn text, so the text layout probe has nothing to pair it with
// (ios-native run 46815842473: unmatchedNodes ["","Appearance"] and ["","Temperature"]).
import { render, screen } from '@testing-library/react'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import i18n, { initI18n } from '@/src/lib/i18n'
import { NativeDisplayControls } from './display-controls'

vi.mock('expo-localization', () => ({
  getLocales: () => [{ languageTag: 'en-US', languageCode: 'en', regionCode: 'US' }],
}))

describe('NativeDisplayControls', () => {
  beforeAll(async () => {
    await initI18n()
    await i18n.changeLanguage('en-US')
  })

  it('names each radio group by its visible heading and gives it no label of its own', () => {
    render(<NativeDisplayControls />)

    for (const [name, options] of [
      ['Appearance', ['System', 'Light', 'Dark']],
      ['Temperature', ['Automatic (language)', 'Celsius (°C)', 'Fahrenheit (°F)']],
    ] as const) {
      const heading = screen.getByRole('heading', { name })
      const group = screen.getByRole('radiogroup', { name })
      expect(group).not.toHaveAttribute('aria-label')
      expect(heading.id).not.toBe('')
      expect(group).toHaveAttribute('aria-labelledby', heading.id)
      expect(
        Array.from(group.querySelectorAll('[role="radio"]'), (radio) => radio.textContent)
      ).toEqual(options)
    }
  })
})
