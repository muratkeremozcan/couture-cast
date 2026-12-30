// Learning path Step 131: Shared Mobilewright test kit.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-131-shared-mobilewright-test-kit
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { foreignNotRespondingDialog } from './driver.mjs'

const node = (id, text, bounds = { x: 0, y: 0, width: 0, height: 0 }) => ({
  identifier: `android:id/${id}`,
  text,
  bounds,
  children: [],
})
const dialog = (title) => [
  {
    children: [
      node('alertTitle', title),
      node('aerr_close', 'Close app', { x: 90, y: 1200, width: 900, height: 130 }),
      node('aerr_wait', 'Wait', { x: 90, y: 1330, width: 900, height: 130 }),
    ],
  },
]

describe('a "not responding" dialog that appears during a test', () => {
  test('is answered with Wait when it is about another app', () => {
    assert.deepEqual(
      foreignNotRespondingDialog(dialog("System UI isn't responding"), 'CoutureCast'),
      { title: "System UI isn't responding", x: 540, y: 1395 }
    )
  })

  test('stays on screen when it is about the app under test', () => {
    assert.equal(
      foreignNotRespondingDialog(
        dialog("CoutureCast Story68 isn't responding"),
        'CoutureCast'
      ),
      undefined
    )
  })

  test('stays on screen when the app cannot be named', () => {
    assert.equal(foreignNotRespondingDialog(dialog(''), 'CoutureCast'), undefined)
  })

  test('leaves screens without the dialog alone', () => {
    const confirm = [{ children: [node('alertTitle', 'Delete?'), node('button1', 'OK')] }]
    assert.equal(foreignNotRespondingDialog(confirm, 'CoutureCast'), undefined)
  })
})
