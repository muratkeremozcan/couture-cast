// Learning path Step 136: Debug client, share sheet and image export.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-136-debug-client-share-sheet-and-image-export
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { describe, test } from 'node:test'
import { Screen } from '@mobilewright/core'
import { STEPS, stepsOn } from './steps.mjs'

const root = path.resolve(import.meta.dirname, '../..')
const bundleId = 'com.couturecast.story68'
const ROW = 100

/**
 * The composer of the app behind Mobilewright's own screen. Its elements are rows, and a tap finds
 * its row by position. `faults` names what the app gets wrong.
 */
function composer({ faults = [], digests = true } = {}) {
  const has = (fault) => faults.includes(fault)
  const state = { marked: true, message: '', error: '', front: bundleId, open: true }
  const log = []
  const cardOf = () =>
    ((state.marked || has('mark ignored')) && !state.markLost ? 'a' : 'b').repeat(64)
  const settle = (message) => {
    state.message = message
    if (has('an error')) state.error = 'Try again'
    if (has('another card')) state.marked = false
  }
  const rows = () =>
    state.front === bundleId
      ? [
          { id: 'tab-home' },
          ...(state.open
            ? [
                { id: 'share-card-title' },
                {
                  id: `share-card-preview-loaded${digests ? `-${cardOf()}` : ''}`,
                },
                {
                  id: 'share-card-watermark',
                  checked: state.marked,
                  tap() {
                    if (!state.marked) state.markLost = has('mark lost')
                    state.marked = !state.marked
                  },
                },
                { id: 'share-card-save', tap: () => settle('Saved to photos') },
                { id: 'share-card-share', tap: () => (state.front = 'android') },
                {
                  id: 'share-card-cancel',
                  tap: () => (state.open = has('stays open')),
                },
                ...(state.message
                  ? [{ id: 'share-card-feedback', text: state.message }]
                  : []),
                ...(state.error ? [{ id: 'share-card-error', text: state.error }] : []),
              ]
            : []),
        ]
      : [
          {
            text: 'CC69 Receiver',
            tap: () => {
              state.front = bundleId
              settle('Sent to the app you chose.')
            },
          },
        ]
  const driver = {
    getScreenSize: async () => ({ width: 1080, height: 2400 }),
    getViewHierarchy: async () =>
      rows().map(({ id, text, checked }, index) => ({
        type: 'View',
        identifier: id,
        text,
        isVisible: true,
        isEnabled: true,
        isChecked: checked,
        bounds: { x: 0, y: index * ROW, width: 1080, height: ROW },
        children: [],
      })),
    async tap(_x, y) {
      const row = rows()[Math.floor(y / ROW)]
      log.push(row.id ?? row.text)
      row.tap?.()
    },
    screenshot: async () => Buffer.from(cardOf()),
    async pressButton(button) {
      log.push(button)
      state.front = bundleId
      settle('Share closed. Your card is still here.')
    },
  }
  const timing = { timeout: 300, expectTimeout: 300, pollInterval: 5, stabilityDelay: 5 }
  return {
    log,
    state,
    app: {
      bundleId,
      platform: 'android',
      screen: new Screen(driver, timing),
      device: { getForegroundApp: async () => ({ bundleId: state.front }) },
    },
  }
}

describe('the native steps', () => {
  test('each take the place of a flow that exists', () => {
    for (const flow of Object.keys(STEPS))
      assert.ok(fs.existsSync(path.join(root, flow)), flow)
  })

  test('refuse a flow that has none yet', async () => {
    const step = stepsOn(composer().app)
    await assert.rejects(
      step('maestro/story68/denied.yaml'),
      /native_step_unknown: maestro\/story68\/denied\.yaml/
    )
    await assert.rejects(step('toString'), /native_step_unknown/)
  })

  for (const digests of [true, false])
    test(`run one after the other on one app, ${digests ? 'debug' : 'Release'}`, async () => {
      const { app, log, state } = composer({ digests })
      const step = stepsOn(app)
      await step('maestro/story68/watermark.yaml')
      log.push('adb')
      await step('maestro/story68/save.yaml')
      log.push('adb')
      await step('maestro/story68/share-sheet.yaml')
      await step('maestro/story68/share-chosen.yaml')
      await step('maestro/story68/cancel.yaml')
      assert.deepEqual(log, [
        'share-card-watermark',
        'share-card-watermark',
        'adb',
        'share-card-save',
        'adb',
        'share-card-share',
        'BACK',
        'share-card-share',
        'CC69 Receiver',
        'share-card-cancel',
      ])
      assert.equal(state.open, false)
    })

  for (const [flow, before] of [
    ['save', 'Saved to photos'],
    ['share-sheet', 'Share closed. Your card is still here.'],
    ['share-chosen', 'Sent to the app you chose.'],
  ]) {
    const step = `maestro/story68/${flow}.yaml`
    test(`${flow} fails on an error and on another card`, async () => {
      await assert.rejects(
        stepsOn(composer({ faults: ['an error'] }).app)(step),
        /NOT be visible/
      )
      await assert.rejects(
        stepsOn(composer({ faults: ['another card'] }).app)(step),
        /share_card_changed/
      )
    })

    test(`${flow} does not take a message from before as its own`, async () => {
      const { app, state, log } = composer()
      state.message = before
      await assert.rejects(stepsOn(app)(step), /NOT be visible/)
      assert.deepEqual(log, [])
    })
  }

  for (const [name, faults] of [
    ['the card stays the same without its watermark', ['mark ignored']],
    ['the first card does not come back', ['mark lost']],
  ])
    test(`watermark fails when ${name}`, async () => {
      await assert.rejects(
        stepsOn(composer({ faults }).app)('maestro/story68/watermark.yaml', {
          timeout: 300,
        }),
        /share_card_not_shown/
      )
    })

  test('closing the card fails when the composer stays open', async () => {
    const { app } = composer({ faults: ['stays open'] })
    await assert.rejects(stepsOn(app)('maestro/story68/cancel.yaml'), /NOT be visible/)
  })
})
