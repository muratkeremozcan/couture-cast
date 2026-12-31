import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { Screen } from '@mobilewright/core'
import { fillFocused, fillPrivately } from './text.ts'

/**
 * Two text fields. A tap moves the focus after `delay` more reads of the screen, as on a slow
 * phone, and text goes to the field that has the focus at that moment.
 */
function twoFields({ delay, focused = 'search' }) {
  const state = { search: '', label: 'Chicago', focused }
  let next
  let reads = 0
  const fields = { search: 900, label: 1200 }
  const driver = {
    getViewHierarchy() {
      if (next && reads++ >= delay) state.focused = next
      return Promise.resolve(
        Object.entries(fields).map(([identifier, y]) => ({
          type: 'android.widget.EditText',
          identifier,
          text: state[identifier],
          isVisible: true,
          isEnabled: true,
          isFocused: state.focused === identifier,
          bounds: { x: 0, y, width: 1000, height: 100 },
          children: [],
        }))
      )
    },
    tap(_x, y) {
      const [tapped] = Object.entries(fields).find(([, top]) => y > top && y < top + 100)
      if (tapped !== next) reads = 0
      next = tapped
      return Promise.resolve()
    },
    fill(text) {
      if (!state.focused) return Promise.reject(new Error('no text field has focus'))
      state[state.focused] = text
      return Promise.resolve()
    },
  }
  return { screen: new Screen(driver, { timeout: 2_000 }), state }
}

describe('filling a field while another one has the focus', () => {
  test('waits until the focus has moved, so the text lands in the right field', async () => {
    const { screen, state } = twoFields({ delay: 3 })
    await fillFocused(screen.getByTestId('label'), 'Home')
    assert.deepEqual(state, { search: '', label: 'Home', focused: 'label' })
  })

  test('types nothing when the focus never moves', async () => {
    const { screen, state } = twoFields({ delay: Infinity })
    await assert.rejects(
      fillFocused(screen.getByTestId('label'), 'Home', { timeout: 300 })
    )
    assert.deepEqual(state, { search: '', label: 'Chicago', focused: 'search' })
  })
})

test('a private value waits for the focus too', async () => {
  const { screen, state } = twoFields({ delay: 3, focused: '' })
  const recurse = async (command, predicate) => assert.ok(predicate(await command()))
  const masks = []
  const find = screen.getByTestId.bind(screen)
  screen.getByTestId = (id) => {
    const field = find(id)
    const fill = field.fill.bind(field)
    field.fill = (value, options) => (masks.push(options?.mask), fill(value, options))
    return field
  }
  await fillPrivately({ screen, recurse, platform: 'android' }, 'label', '123456')
  assert.deepEqual(state, { search: '', label: '123456', focused: 'label' })
  // The step title in the report shows the value of a fill that is not masked.
  assert.deepEqual(masks, [true])
})
