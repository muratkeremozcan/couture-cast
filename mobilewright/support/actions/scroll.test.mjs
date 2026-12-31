// Learning path Step 134: Permissions, location, photos and links on a real phone screen.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-134-permissions-location-photos-and-links-on-a-real-phone-screen
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { Screen } from '@mobilewright/core'
import { scrollAboveKeyboard, scrollWhole } from './scroll.ts'

const WIDTH = 1080
const KEYBOARD_TOP = 1517
const HEADER = 275
const SAVE = { top: 1525, height: 126 }
const FIELD = { top: 1290, height: 126 }

/** Polls like the library, on a short leash. */
async function recurse(command, predicate, { error }) {
  for (let turn = 0; turn < 8; turn++) {
    const value = await command()
    if (predicate(value)) return value
  }
  throw new Error(error)
}

/**
 * The form in Places as Android reports it: a part outside the form is cut off, and an element
 * wholly outside is missing. `end` is where the form ends, and `room` how far it scrolls.
 */
function places({ end, room, closesOnSwipe = false, stuck = false }) {
  const state = { scrolled: 0, swipes: [], taps: 0, returns: 0, keyboard: KEYBOARD_TOP }
  const node = (identifier, y, height, children = []) => ({
    type: 'View',
    identifier,
    isVisible: true,
    isEnabled: true,
    bounds: { x: 0, y, width: WIDTH, height },
    children,
  })
  const driver = {
    getViewHierarchy() {
      const top = SAVE.top - state.scrolled
      const height = Math.min(end, top + SAVE.height) - top
      const save = height > 0 ? [node('save', top, height)] : []
      const field = node('field', FIELD.top - state.scrolled, FIELD.height)
      // The form fills the screen while the keyboard is closed.
      const formEnd = state.keyboard ? end : 2400
      return Promise.resolve([node('form', HEADER, formEnd - HEADER, [field, ...save])])
    },
    getScreenSize: () => Promise.resolve({ width: WIDTH, height: 2400 }),
    swipe(direction, { startX = WIDTH / 2, startY, distance }) {
      assert.equal(direction, 'up')
      assert.ok(
        startX >= 0 && startX < WIDTH && startY >= HEADER && startY < end,
        `swipe starts outside the form at (${startX}, ${startY})`
      )
      state.swipes.push(startY)
      state.scrolled = Math.min(room, state.scrolled + distance)
      if (closesOnSwipe && state.swipes.length === 1) state.keyboard = undefined
      return Promise.resolve()
    },
    tap(_x, y) {
      const field = FIELD.top - state.scrolled
      assert.ok(y >= field && y < field + FIELD.height, `tap outside the field at ${y}`)
      state.taps += 1
      // Android drops every tap once the keyboard app has not drawn the keyboard it was asked for.
      if (!stuck || state.returns) state.keyboard = KEYBOARD_TOP
      return Promise.resolve()
    },
  }
  const screen = new Screen(driver, { timeout: 100 })
  const keyboardTop = () => Promise.resolve(state.keyboard)
  const returnToApp = () => {
    state.returns += 1
    state.keyboard = KEYBOARD_TOP
    return Promise.resolve()
  }
  const scroll = (platform = 'android', ...focused) =>
    scrollAboveKeyboard(
      { screen, recurse, platform, phone: { keyboardTop, returnToApp } },
      screen.getByTestId('form'),
      screen.getByTestId('save'),
      ...focused.map((name) => screen.getByTestId(name))
    )
  return { scroll, state }
}

describe('scrolling a form while the keyboard is open', () => {
  test('finds a button that is past the end of the form', async () => {
    const { scroll, state } = places({ end: KEYBOARD_TOP, room: 260 })
    await scroll()
    assert.equal(state.scrolled, 260)
    assert.ok(state.swipes.every((y) => y < KEYBOARD_TOP))
  })

  test('leaves a button alone that is clear already', async () => {
    const { scroll, state } = places({ end: KEYBOARD_TOP, room: 260 })
    state.scrolled = 260
    await scroll()
    assert.deepEqual(state.swipes, [])
  })

  test('fails on a form that runs on behind the keyboard, and does not touch it', async () => {
    const { scroll, state } = places({ end: 2400, room: 0 })
    await assert.rejects(scroll(), /does not end above an open keyboard/)
    assert.deepEqual(state.swipes, [])
  })

  test('fails while a part of the button stays past the end', async () => {
    const { scroll } = places({ end: KEYBOARD_TOP, room: 60 })
    await assert.rejects(scroll(), /did not reach the element/)
  })

  test('fails when the swipe closes the keyboard', async () => {
    const { scroll } = places({ end: KEYBOARD_TOP, room: 260, closesOnSwipe: true })
    await assert.rejects(scroll(), /above the open keyboard/)
  })

  test('opens the keyboard again when a swipe closes it and the field is known', async () => {
    const { scroll, state } = places({
      end: KEYBOARD_TOP,
      room: 260,
      closesOnSwipe: true,
    })
    await scroll('android', 'field')
    assert.equal(state.taps, 1)
    assert.equal(state.keyboard, KEYBOARD_TOP)
    assert.equal(state.scrolled, 260)
  })

  test('opens a keyboard that is closed before the scroll, when the field is known', async () => {
    const { scroll, state } = places({ end: KEYBOARD_TOP, room: 260 })
    state.keyboard = undefined
    await scroll('android', 'field')
    assert.equal(state.taps, 1)
    assert.equal(state.scrolled, 260)
  })

  test('leaves the app and comes back when taps on the field open no keyboard', async () => {
    const { scroll, state } = places({ end: KEYBOARD_TOP, room: 260, stuck: true })
    state.keyboard = undefined
    await scroll('android', 'field')
    assert.equal(state.returns, 1)
    assert.equal(state.taps, 5)
    assert.equal(state.scrolled, 260)
  })

  test('fails on a closed keyboard when no field is known', async () => {
    const { scroll, state } = places({ end: KEYBOARD_TOP, room: 260 })
    state.keyboard = undefined
    await assert.rejects(scroll(), /does not end above an open keyboard/)
    assert.equal(state.taps, 0)
  })

  test('on iOS, with no keyboard on the screen, needs the button inside the form', async () => {
    const { scroll, state } = places({ end: 2400, room: 0 })
    state.keyboard = undefined
    await scroll('ios')
    assert.deepEqual(state.swipes, [])
  })
})

/** A page from 275 to 2400 with one button, as Android reports it: what is outside is cut off. */
function page({ scrolled, room = 1000, top = 60 }) {
  const [start, end, height] = [HEADER, 2400, 126]
  const state = { scrolled, swipes: [] }
  const node = (identifier, y, tall, children = []) => ({
    type: 'View',
    identifier,
    isVisible: true,
    isEnabled: true,
    bounds: { x: 0, y, width: WIDTH, height: tall },
    children,
  })
  const driver = {
    getViewHierarchy() {
      const y = start + top - state.scrolled
      const [from, to] = [Math.max(start, y), Math.min(end, y + height)]
      const button = to > from ? [node('button', from, to - from)] : []
      return Promise.resolve([node('page', start, end - start, button)])
    },
    getScreenSize: () => Promise.resolve({ width: WIDTH, height: end }),
    swipe(direction, { distance }) {
      state.swipes.push(direction)
      const moved = state.scrolled + (direction === 'up' ? distance : -distance)
      state.scrolled = Math.min(room, Math.max(0, moved))
      return Promise.resolve()
    },
  }
  const screen = new Screen(driver, { timeout: 100 })
  const scroll = () =>
    scrollWhole(
      { screen, recurse },
      screen.getByTestId('page'),
      screen.getByTestId('button')
    )
  return { scroll, state }
}

describe('scrolling a page to a whole element', () => {
  test('goes on when one line of the element is left at the top', async () => {
    const { scroll, state } = page({ scrolled: 185 })
    await scroll()
    assert.deepEqual(state, { scrolled: 0, swipes: ['down'] })
  })

  test('looks above for an element that is not in the tree', async () => {
    const { scroll, state } = page({ scrolled: 1000 })
    await scroll()
    assert.deepEqual(new Set(state.swipes), new Set(['down']))
    assert.equal(state.scrolled, 0)
  })

  test('scrolls on when the end of the page cuts the element off', async () => {
    const { scroll, state } = page({ scrolled: 0, top: 2060 })
    await scroll()
    assert.deepEqual(state.swipes, ['up'])
  })

  test('leaves a whole element alone', async () => {
    const { scroll, state } = page({ scrolled: 0 })
    await scroll()
    assert.deepEqual(state.swipes, [])
  })

  test('fails when the element never comes', async () => {
    const { scroll } = page({ scrolled: 0, top: 9000 })
    await assert.rejects(scroll(), /did not reach the whole element/)
  })
})
