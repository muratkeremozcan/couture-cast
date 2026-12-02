// Learning path Step 117: Epic 8 closeout.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-117-epic-8-closeout
import { describe, expect, it } from 'vitest'
import { motionSources } from './motion-budget-sources.mjs'

/**
 * React Native 0.83 (Expo SDK 55) defines a global `HTMLElement`, and native host nodes pass
 * `instanceof HTMLElement` without having the DOM methods. A web-only DOM call guarded only by
 * that check crashed the Community tab on Android (PR 347, Expo Go "Render Error:
 * node.setAttribute is not a function"). Every `instanceof HTMLElement` in app code must be
 * reached only through a `Platform.OS` check: on its own line, or on the line of the enclosing
 * `if` within the three lines above it.
 */
// The app sources (tests excluded) as Vite inlines them for the browser run; the module is an
// ES module because tsc reads app .ts files as CommonJS, where import.meta is TS1470.
const appCode = Object.entries(motionSources as Record<string, string>)

describe('web-only DOM access', () => {
  it('reads app sources', () => {
    expect(appCode.length).toBeGreaterThan(100)
    expect(appCode.some(([file]) => file.endsWith('community-screen.tsx'))).toBe(true)
  })

  it('checks Platform.OS before every instanceof HTMLElement in app code', () => {
    const unguarded = appCode.flatMap(([file, source]) => {
      const lines = source.split('\n')
      return lines
        .map((line, index) => ({ line, index }))
        .filter(({ line }) => /instanceof HTMLElement/.test(line))
        .filter(
          ({ index }) =>
            !lines
              .slice(Math.max(0, index - 3), index + 1)
              .some((l) => /Platform\.OS/.test(l))
        )
        .map(({ index }) => `${file}:${index + 1}`)
    })

    expect(unguarded).toEqual([])
  })
})
