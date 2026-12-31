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
const { expectInCloset } = await import('./closet.ts')
const { openShoes } = await import('./garment-detail.ts')

const HEIGHT = 852

/**
 * The closet as it comes up on a slow phone: the screen and its tabs are there, and the pieces arrive
 * after `delay` more reads. A tap on the shoes opens their detail. A swipe moves the page.
 */
function closet({ delay, top = 219 }) {
  const state = { detail: false, reads: 0, scrolled: 0, swipes: [] }
  const node = (identifier, y, { text, height = 40 } = {}) => ({
    type: 'View',
    identifier,
    text,
    isVisible: true,
    isEnabled: true,
    bounds: { x: 0, y, width: 393, height },
    children: [],
  })
  const piece = () => top - state.scrolled
  const detail = [
    node('garment-detail', 120),
    node('app-top-bar-back', 60),
    node('garment-detail-photo', 180),
    node('garment-detail-category', 500, { text: 'Shoes' }),
    node('garment-detail-material', 560, { text: 'Cotton' }),
    node('style-piece-open', 620),
  ]
  const driver = {
    getViewHierarchy() {
      if (state.detail) return Promise.resolve(detail)
      const loaded = state.reads++ >= delay
      return Promise.resolve([
        node('wardrobe-screen', 115),
        node('tab-wardrobe', 762),
        ...(loaded
          ? [
              node('garment-open-shoes', piece(), { text: 'Blue shoes' }),
              node('garment-card-shoes', piece()),
            ]
          : []),
      ])
    },
    getScreenSize: () => Promise.resolve({ width: 393, height: HEIGHT }),
    swipe(direction) {
      state.swipes.push(direction)
      state.scrolled += direction === 'up' ? HEIGHT / 2 : -HEIGHT / 2
      return Promise.resolve()
    },
    tap(_x, y) {
      if (state.reads > delay && y >= piece() && y < piece() + 40) state.detail = true
      return Promise.resolve()
    },
  }
  return { screen: new Screen(driver, { timeout: 2000 }), state }
}

describe('reaching a piece in a closet that is still loading', () => {
  test('opens the shoes without a swipe', async () => {
    const { screen, state } = closet({ delay: 6 })
    await openShoes(screen, 'shoes', 'cotton')
    assert.deepEqual(state.swipes, [])
  })

  test('finds the card of a new piece without a swipe', async () => {
    const { screen, state } = closet({ delay: 6 })
    await expectInCloset(screen, 'shoes')
    assert.deepEqual(state.swipes, [])
  })

  test('still scrolls to a piece that is below the screen', async () => {
    const { screen, state } = closet({ delay: 0, top: HEIGHT + 100 })
    await openShoes(screen, 'shoes', 'cotton')
    assert.deepEqual(state.swipes, ['up'])
  })
})
