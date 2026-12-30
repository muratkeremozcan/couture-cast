// Learning path Step 136: Debug client, share sheet and image export.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-136-debug-client-share-sheet-and-image-export
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { MAESTRO_STEP_MAP, createStepRunner, runStep } from './steps.mjs'

function makeFakeLocator(state, key) {
  return {
    expectTimeout: 1000,
    async isVisible() {
      return state.visible.has(key)
    },
    async isEnabled() {
      return !state.disabled.has(key)
    },
    async isChecked() {
      return state.checked.has(key)
    },
    async _resolveState(kind) {
      if (!state.visible.has(key)) return null
      if (kind === 'visible') return true
      if (kind === 'enabled') return !state.disabled.has(key)
      if (kind === 'checked') return state.checked.has(key)
      return false
    },
    async count() {
      return state.visible.has(key) ? 1 : 0
    },
    async getText() {
      return state.text.get(key) ?? ''
    },
    async getValue() {
      return state.text.get(key) ?? ''
    },
    async scrollIntoViewIfNeeded() {
      state.events.push(['scroll', key])
    },
    async tap() {
      state.events.push(['tap', key])
      state.onTap?.(key)
    },
  }
}

describe('mobilewright/native/steps', () => {
  test('maps Story 6.5 and 6.8 Maestro flows one-for-one over one open connection', async () => {
    const expectedFlows = [
      'maestro/story65/open-app.yaml',
      'maestro/story65/set-locale.yaml',
      'maestro/story68/open-outfit.yaml',
      'maestro/story68/watermark.yaml',
      'maestro/story68/save.yaml',
      'maestro/story68/share-sheet.yaml',
      'maestro/story68/share-chosen.yaml',
      'maestro/story68/cancel.yaml',
    ]
    assert.deepEqual(Object.keys(MAESTRO_STEP_MAP), expectedFlows)

    const digestOn = 'a'.repeat(64)
    const digestOff = 'b'.repeat(64)
    const state = {
      events: [],
      visible: new Set([
        'This is the developer menu',
        'Continue',
        'tab-home',
        'today-outfit-details',
        'today-outfit-details-collapsed',
        'outfit-share-card-open',
      ]),
      disabled: new Set(),
      checked: new Set(['share-card-watermark']),
      text: new Map(),
      digest: digestOn,
      onTap(key) {
        if (key === 'Continue') {
          state.visible.delete('This is the developer menu')
          state.visible.delete('Continue')
        } else if (key === 'today-outfit-details') {
          state.visible.delete('today-outfit-details-collapsed')
          state.visible.add('today-outfit-details-expanded')
        } else if (key === 'outfit-share-card-open') {
          state.visible.add('share-card-title')
          state.visible.add('share-card-watermark')
          state.visible.add('share-card-save')
          state.visible.add('share-card-cancel')
        } else if (key === 'share-card-watermark') {
          if (state.checked.has(key)) {
            state.checked.delete(key)
            state.digest = digestOff
          } else {
            state.checked.add(key)
            state.digest = digestOn
          }
        } else if (key === 'share-card-cancel') {
          state.visible.delete('share-card-title')
        }
      },
    }
    const session = {
      bundleId: 'com.couturecast.story68',
      platform: 'android',
      device: {
        async getForegroundApp() {
          return { bundleId: 'com.couturecast.story68' }
        },
      },
      screen: {
        getByTestId: (id) => makeFakeLocator(state, id),
        getByText: (text) => makeFakeLocator(state, String(text)),
        getByLabel: (label) => makeFakeLocator(state, label),
        async viewTree() {
          return [
            {
              identifier: `share-card-preview-loaded-${state.digest}`,
              children: [],
            },
          ]
        },
      },
    }

    const step = createStepRunner(session, { timeout: 2000 })
    // Interleave external adb work between steps on the exact same session object.
    await step('maestro/story65/open-app.yaml')
    state.events.push(['adb', 'between-open-and-outfit'])
    const opened = await step('maestro/story68/open-outfit.yaml')
    assert.equal(opened.digest, digestOn)
    state.events.push(['adb', 'between-outfit-and-watermark'])
    const wm = await step('story68/watermark.yaml')
    assert.equal(wm.initialDigest, digestOn)
    assert.equal(wm.toggledDigest, digestOff)
    assert.equal(wm.restoredDigest, digestOn)
    await step('maestro/story68/cancel.yaml')
    assert.ok(
      state.events.some(
        ([kind, detail]) => kind === 'adb' && detail === 'between-open-and-outfit'
      )
    )
    assert.ok(
      state.events.some(
        ([kind, detail]) => kind === 'adb' && detail === 'between-outfit-and-watermark'
      )
    )
  })

  test('rejects an unmapped Maestro flow name', async () => {
    await assert.rejects(
      () => runStep({}, 'maestro/story68/does-not-exist.yaml'),
      /unknown_native_step:maestro\/story68\/does-not-exist\.yaml/
    )
  })
})
