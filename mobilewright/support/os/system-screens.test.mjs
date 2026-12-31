// Learning path Step 134: Permissions, location, photos and links on a real phone screen.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-134-permissions-location-photos-and-links-on-a-real-phone-screen
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { Screen } from '@mobilewright/core'
import {
  answerPermission,
  closeBrowserAt,
  expectAfterPosition,
  openLink,
  pickPhoto,
} from './system-screens.ts'

let top = 0
const node = (type, text, identifier = '', children = []) => ({
  type,
  text,
  label: text,
  identifier,
  isVisible: true,
  isEnabled: true,
  bounds: { x: 0, y: (top += 50), width: 100, height: 40 },
  children,
})
/** The question as iOS 27 shows it, each button inside another with the same name. */
const iosQuestion = () => [
  node('Alert', 'Allow “CoutureCast” to access your photo library?', '', [
    node('StaticText', 'Allow “CoutureCast” to access your photo library?'),
    ...['Select Photos', 'Allow Full Access', 'Don’t Allow'].map((name) =>
      node('Button', name, '', [node('Button', name)])
    ),
  ]),
]
const androidQuestion = () => [
  node(
    'TextView',
    'Allow CoutureCast to access photos?',
    'com.android.permissioncontroller:id/permission_message'
  ),
  node('Button', 'Allow', 'com.android.permissioncontroller:id/permission_allow_button'),
  node(
    'Button',
    'Don’t allow',
    'com.android.permissioncontroller:id/permission_deny_button'
  ),
]
const picker = () => [node('Image', 'Photo A'), node('Image', 'Photo B')]

const done = () => Promise.resolve()

/** How far a question moves down when the keyboard under it is gone. */
const KEYBOARD_SHIFT = 45

/**
 * A phone that shows `first`, and one of `next` after a tap on its key. Lists the taps. As on Android,
 * an early tap goes to the app below, and a screen that opens over the keyboard moves once it is gone.
 */
function phone(first, next = {}) {
  const taps = []
  let nodes = first
  let ready = false
  const flatten = (list) => list.flatMap((entry) => [entry, ...flatten(entry.children)])
  const shifted = (list) =>
    list.map((entry) => ({
      ...entry,
      bounds: { ...entry.bounds, y: entry.bounds.y + (ready ? KEYBOARD_SHIFT : 0) },
      children: shifted(entry.children),
    }))
  const driver = {
    getViewHierarchy: () => Promise.resolve(shifted(nodes)),
    getScreenSize: () => Promise.resolve({ width: 400, height: 100_000 }),
    tap: (x, y) => {
      const hit = flatten(shifted(nodes)).findLast(
        ({ bounds }) => y >= bounds.y && y <= bounds.y + bounds.height
      )
      taps.push(ready ? hit?.label : 'the app below')
      if (ready && next[hit?.label]) {
        nodes = next[hit.label]
        ready = false
      }
      return Promise.resolve()
    },
  }
  const waitForTouch = () => {
    ready = true
    return Promise.resolve()
  }
  const screen = new Screen(driver, { timeout: 500 })
  const show = (next) => (nodes = next)
  return { screen, phone: { waitForTouch, reportLocation: done }, taps, show }
}

describe('picking a photo', () => {
  for (const [name, question, allow] of [
    ['iOS', iosQuestion(), 'Allow Full Access'],
    ['Android 12', androidQuestion(), 'Allow'],
  ])
    test(`allows the library when ${name} asks`, async () => {
      const { taps, ...context } = phone(question, { [allow]: picker() })
      await pickPhoto(context, /^Photo B$/, done)
      assert.deepEqual(taps, [allow, 'Photo B'])
    })

  test('goes straight on when the phone has its answer already', async () => {
    const { taps, ...context } = phone(picker())
    await pickPhoto(context, /^Photo B$/, done)
    assert.deepEqual(taps, ['Photo B'])
  })
})

describe('answering a permission', () => {
  test('refuses with the button that refuses', async () => {
    const { taps, ...context } = phone(iosQuestion(), { 'Don’t Allow': [] })
    await answerPermission(context, /photo library/, 'deny', done)
    assert.deepEqual(taps, ['Don’t Allow'])
  })

  test('fails when the question stays open, and answers it once', async () => {
    const { taps, ...context } = phone(androidQuestion())
    await assert.rejects(
      answerPermission(context, /photos/, 'allow', done, { timeout: 300 }),
      /the question closes/
    )
    assert.deepEqual(taps, ['Allow'])
  })

  test('fails on a question about something else, and touches nothing', async () => {
    const { taps, ...context } = phone(androidQuestion())
    await assert.rejects(
      answerPermission(context, /location/i, 'allow', done),
      /location/
    )
    assert.deepEqual(taps, [])
  })
})

test('opening a link answers the question of iOS once, and only when it is there', async () => {
  const alert = [node('StaticText', 'Storm', 'alert')]
  const device = { openUrl: done }
  const asked = phone(
    [node('StaticText', 'Open in “CoutureCast”?'), node('Button', 'Open')],
    { Open: alert }
  )
  await openLink(asked, device, 'app://x', asked.screen.getByTestId('alert'))
  assert.deepEqual(asked.taps, ['Open'])
  const used = phone(alert)
  await openLink(used, device, 'app://x', used.screen.getByTestId('alert'))
  assert.deepEqual(used.taps, [])
})

test('a position turns on Location Accuracy when Google asks for it', async () => {
  const place = [node('StaticText', 'Chicago', 'place')]
  const { taps, ...context } = phone(
    [
      node('TextView', 'Turn on Location Accuracy', 'com.google.android.gms:id/message'),
      node('Button', 'Turn on'),
    ],
    { 'Turn on': place }
  )
  await expectAfterPosition(context, context.screen.getByTestId('place'))
  assert.deepEqual(taps, ['Turn on'])
})

test('a position that Google missed is reported until the result comes', async () => {
  const { taps, ...context } = phone([])
  let reports = 0
  let reporting = false
  const reportLocation = async () => {
    assert.equal(reporting, false, 'one report ends before the next starts')
    reporting = true
    // Longer than the time between two looks at the screen.
    await new Promise((resolve) => setTimeout(resolve, 400))
    reporting = false
    if (++reports === 3) context.show([node('StaticText', 'Chicago', 'place')])
  }
  await expectAfterPosition(
    { ...context, phone: { ...context.phone, reportLocation } },
    context.screen.getByTestId('place')
  )
  assert.equal(reports, 3)
  assert.deepEqual(taps, [])
})

test('a report that fails ends the wait with its own error', async () => {
  const { screen, phone: working } = phone([])
  const reportLocation = () => Promise.reject(new Error('phone gone'))
  await assert.rejects(
    expectAfterPosition(
      { screen, phone: { ...working, reportLocation } },
      screen.getByTestId('place')
    ),
    /phone gone/
  )
})

test('the in-app browser is closed at the host it opened', async () => {
  const { taps, ...context } = phone(
    [
      node('EditText', 'shop.example', 'com.android.chrome:id/url_bar'),
      node('ImageButton', 'Close tab', 'com.android.chrome:id/close_button'),
    ],
    { 'Close tab': [] }
  )
  await closeBrowserAt(context, 'android', 'shop.example')
  assert.deepEqual(taps, ['Close tab'])
})
