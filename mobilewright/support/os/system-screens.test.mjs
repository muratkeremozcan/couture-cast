// Learning path Step 134: Permissions, location, photos and links on a real phone screen.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-134-permissions-location-photos-and-links-on-a-real-phone-screen
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { Screen } from '@mobilewright/core'
import { answerPermission, openLink, pickPhoto } from './system-screens.ts'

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

/** A phone that shows `first`, and one of `next` after a tap on its key. Lists the taps. */
function phone(first, next = {}) {
  const taps = []
  let nodes = first
  const flatten = (list) => list.flatMap((entry) => [entry, ...flatten(entry.children)])
  const driver = {
    getViewHierarchy: () => Promise.resolve(nodes),
    getScreenSize: () => Promise.resolve({ width: 400, height: 100_000 }),
    tap: (x, y) => {
      const hit = flatten(nodes).findLast(
        ({ bounds }) => y >= bounds.y && y <= bounds.y + bounds.height
      )
      taps.push(hit?.label)
      nodes = next[hit?.label] ?? nodes
      return Promise.resolve()
    },
  }
  return { screen: new Screen(driver, { timeout: 500 }), taps }
}
const done = () => Promise.resolve()

describe('picking a photo', () => {
  for (const [name, question, allow] of [
    ['iOS', iosQuestion(), 'Allow Full Access'],
    ['Android 12', androidQuestion(), 'Allow'],
  ])
    test(`allows the library when ${name} asks`, async () => {
      const { screen, taps } = phone(question, { [allow]: picker() })
      await pickPhoto(screen, /^Photo B$/, done)
      assert.deepEqual(taps, [allow, 'Photo B'])
    })

  test('goes straight on when the phone has its answer already', async () => {
    const { screen, taps } = phone(picker())
    await pickPhoto(screen, /^Photo B$/, done)
    assert.deepEqual(taps, ['Photo B'])
  })
})

describe('answering a permission', () => {
  test('refuses with the button that refuses', async () => {
    const { screen, taps } = phone(iosQuestion())
    await answerPermission(screen, /photo library/, 'deny', done)
    assert.deepEqual(taps, ['Don’t Allow'])
  })

  test('fails on a question about something else, and touches nothing', async () => {
    const { screen, taps } = phone(androidQuestion())
    await assert.rejects(answerPermission(screen, /location/i, 'allow', done), /location/)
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
  await openLink(asked.screen, device, 'app://x', asked.screen.getByTestId('alert'))
  assert.deepEqual(asked.taps, ['Open'])
  const used = phone(alert)
  await openLink(used.screen, device, 'app://x', used.screen.getByTestId('alert'))
  assert.deepEqual(used.taps, [])
})
