// Learning path Step 131: Shared Mobilewright test kit.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-131-shared-mobilewright-test-kit
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { Screen } from '@mobilewright/core'
import { test as runningTest } from '@playwright/test'
import { MobilecliDriver } from '@mobilewright/driver-mobilecli'
import { Driver, foreignNotRespondingDialog, shownScreen } from './driver.mjs'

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

describe('a screen that changes from one window to another', () => {
  const BOUNDS = { x: 0, y: 300, width: 400, height: 100 }
  const view = (identifier) => ({
    ...{ type: 'View', identifier, bounds: BOUNDS, children: [] },
    ...{ isVisible: true, isEnabled: true },
  })
  const sheet = [view('sheet')]
  const page = [view('shoes')]
  /** What Android lists for a moment while no window has the focus. */
  const statusBar = [
    {
      ...view('com.android.systemui:id/status_bar_container'),
      children: [view('com.android.systemui:id/status_bar'), view('')],
    },
  ]

  /** The driver on a phone that shows these trees one after another, and the last one from then on. */
  function phone(t, ...trees) {
    const swipes = []
    t.mock.method(MobilecliDriver.prototype, 'getViewHierarchy', async () =>
      trees.length > 1 ? trees.shift() : trees[0]
    )
    t.mock.method(MobilecliDriver.prototype, 'getScreenSize', async () => ({
      width: 400,
      height: 800,
    }))
    t.mock.method(MobilecliDriver.prototype, 'swipe', async (direction) => {
      swipes.push(direction)
    })
    const driver = new Driver({ port: 1, appLabel: 'CoutureCast' })
    return { screen: new Screen(driver, { timeout: 500 }), swipes }
  }

  test('is scrolled only once the next window is there', async (t) => {
    const { screen, swipes } = phone(t, sheet, [], statusBar, page)
    assert.equal((await screen.viewTree())[0].identifier, 'sheet')
    await screen.getByTestId('shoes').scrollIntoViewIfNeeded()
    assert.deepEqual(swipes, [])
  })

  for (const [name, tree] of [
    ['an empty tree', []],
    ['the status bar alone', statusBar],
  ])
    test(`${name} does not count as a screen without the element`, async (t) => {
      const { screen } = phone(t, tree, page)
      assert.equal(await screen.getByTestId('shoes').isVisible(), true)
    })

  for (const [name, tree] of [
    ['of another app', [view('')]],
    ["of Android's own", [view('com.android.systemui:id/notification_panel')]],
    ['without names next to the status bar', [...statusBar, view('')]],
  ])
    test(`a window ${name} counts`, async () => {
      let clock = 0
      const pause = async (ms) => void (clock += ms)
      assert.equal(await shownScreen(async () => tree, { pause, now: () => clock }), tree)
    })

  test("is waited for after another app's dialog too", async (t) => {
    const waiting = dialog("System UI isn't responding")
    const { screen } = phone(t, waiting, statusBar, [], page)
    const annotations = []
    t.mock.method(runningTest, 'info', () => ({ annotations }))
    const taps = t.mock.method(MobilecliDriver.prototype, 'tap', async () => undefined)
    assert.equal((await screen.viewTree())[0].identifier, 'shoes')
    assert.deepEqual(taps.mock.calls[0].arguments, [540, 1395])
    assert.equal(taps.mock.callCount(), 1)
    assert.equal(annotations.length, 1)
  })

  test('fails when no window comes', async () => {
    let clock = 0
    const pause = async (ms) => void (clock += ms)
    await assert.rejects(
      shownScreen(async () => [], { pause, now: () => clock }),
      /no_window_on_screen/
    )
    assert.equal(clock, 30_000)
  })
})
