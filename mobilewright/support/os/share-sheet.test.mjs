// Learning path Step 136: Debug client, share sheet and image export.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-136-debug-client-share-sheet-and-image-export
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { chooseInShareSheet, closeShareSheet, openShareSheet } from './share-sheet.mjs'

const bundleId = 'com.couturecast.story68'
const SHEET = 'com.android.intentresolver'

/** An app with `front` in front. Each entry of `later` is read once before that one stays. */
function phone(front, later = []) {
  const state = { front, later, done: [] }
  return {
    state,
    app: {
      bundleId,
      phone: {
        waitForTouch: async () => state.done.push(`${state.front} takes touches`),
      },
      device: {
        async getForegroundApp() {
          const next = state.later.shift()
          if (next instanceof Error) throw next
          return { bundleId: next ?? state.front }
        },
      },
      screen: {
        async goBack() {
          state.done.push('back')
          state.front = bundleId
        },
        getByText: (name, { exact }) => ({
          scrollIntoViewIfNeeded: async () => state.done.push(`scroll to ${name}`),
          async tap() {
            state.done.push(`tap ${name}, exact ${exact}`)
            state.front = bundleId
          },
        }),
      },
    },
  }
}

describe('the share sheet', () => {
  for (const sheet of [SHEET, 'android'])
    test(`is open once ${sheet} is in front`, async () => {
      const { app, state } = phone(bundleId)
      await openShareSheet(app, async () => {
        state.front = sheet
        // The app stays in front for a moment, and one read fails while the sheet is drawn.
        state.later = [bundleId, new Error('no window')]
      })
      assert.equal(state.later.length, 0)
      // Android lists the sheet before it is drawn, and a touch then goes to the app below.
      assert.deepEqual(state.done, [`${sheet} takes touches`])
    })

  test('is not looked for when another app is in front already', async () => {
    const { app } = phone(SHEET)
    await assert.rejects(
      openShareSheet(app, () => assert.fail('no tap expected')),
      /share_sheet_app_not_in_front: com\.android\.intentresolver/
    )
  })

  test('is closed with Back, once the app is in front again', async () => {
    const { app, state } = phone(SHEET, [SHEET, new Error('no window')])
    await closeShareSheet(app)
    assert.deepEqual(state.done, ['back'])
    assert.equal(state.later.length, 0)
  })

  test('hands over to the app with exactly this name', async () => {
    const { app, state } = phone(SHEET, [SHEET, 'the.receiver'])
    await chooseInShareSheet(app, 'CC69 Receiver')
    assert.deepEqual(state.done, [
      'scroll to CC69 Receiver',
      'tap CC69 Receiver, exact true',
    ])
    assert.equal(state.later.length, 0)
  })
})
