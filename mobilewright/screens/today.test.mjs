// Learning path Step 139: Navigation, Today and localization specs.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-139-navigation-today-and-localization-specs
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { describe, test } from 'node:test'
import { Screen } from '@mobilewright/core'

// The screens import each other without an extension, as the specs' compiler allows.
registerHooks({
  resolve(specifier, context, next) {
    const local =
      context.parentURL?.endsWith('.ts') &&
      specifier.startsWith('.') &&
      !specifier.endsWith('.mjs')
    return next(local ? `${specifier}.ts` : specifier, context)
  },
})
const { openOutfitDetails } = await import('./today.ts')

const HEIGHT = 2400
const TOP = 275
const END = 2190
/** A swipe with no duration is a fling, which runs on well past one screen. */
const FLING = 1900

/**
 * Today with Outfit details near the bottom of the page, and far more below the comfort notes. The
 * notes are drawn `delay` reads after the press. Android leaves what is outside the page out of the
 * tree.
 */
function today({ delay }) {
  const state = { pressed: false, reads: 0, scrolled: 0 }
  const node = (identifier, top, height, children = []) => {
    const y = Math.max(TOP, top - state.scrolled)
    const tall = Math.min(END, top - state.scrolled + height) - y
    return tall > 0
      ? [
          {
            type: 'View',
            identifier,
            isVisible: true,
            isEnabled: true,
            bounds: { x: 0, y, width: 1080, height: tall },
            children,
          },
        ]
      : []
  }
  const driver = {
    getViewHierarchy() {
      const drawn = state.pressed && state.reads++ >= delay
      return Promise.resolve([
        ...node('today-outfit-details', 1990, 150),
        ...(drawn ? node('outfit-comfort-notes', 2500, 220) : []),
      ])
    },
    getScreenSize: () => Promise.resolve({ width: 1080, height: HEIGHT }),
    swipe(direction, { distance, duration } = {}) {
      const moved = duration ? distance : FLING
      const next = state.scrolled + (direction === 'up' ? moved : -moved)
      state.scrolled = Math.min(6000, Math.max(0, next))
      return Promise.resolve()
    },
    tap() {
      state.pressed = true
      return Promise.resolve()
    },
  }
  const screen = new Screen(driver, { timeout: 100 })
  const device = { screen, screenSize: driver.getScreenSize }
  return { screen, device, state }
}

/** Polls like the library, on a short leash. */
async function recurse(command, predicate, { error }) {
  for (let turn = 0; turn < 20; turn++) {
    const value = await command()
    if (predicate(value)) return value
  }
  throw new Error(error)
}

describe('opening the outfit details', () => {
  for (const delay of [0, 1, 3])
    test(`reaches notes drawn ${delay} reads after the press`, async () => {
      const { screen, device } = today({ delay })
      await openOutfitDetails({ screen, device, recurse })
      assert.equal(await screen.getByTestId('outfit-comfort-notes').isVisible(), true)
    })
})
