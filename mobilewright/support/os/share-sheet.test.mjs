// Learning path Step 136: Debug client, share sheet and image export.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-136-debug-client-share-sheet-and-image-export
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  cancelAndroidShareSheet,
  chooseAndroidShareReceiver,
  findShareSheetTarget,
  isAndroidChooserForeground,
  isAndroidChooserTree,
} from './share-sheet.mjs'

describe('mobilewright/support/os/share-sheet', () => {
  test('recognizes Android chooser packages and view tree identifiers', () => {
    assert.equal(
      isAndroidChooserForeground({ bundleId: 'com.android.intentresolver' }),
      true
    )
    assert.equal(isAndroidChooserForeground({ bundleId: 'android' }), true)
    assert.equal(
      isAndroidChooserForeground({ bundleId: 'com.couturecast.story68' }),
      false
    )
    assert.equal(
      isAndroidChooserTree([
        {
          identifier: 'root',
          children: [{ identifier: 'com.android.intentresolver:id/chooser_header' }],
        },
      ]),
      true
    )
    assert.equal(
      isAndroidChooserTree([{ identifier: 'share-card-title', children: [] }]),
      false
    )
    assert.deepEqual(
      findShareSheetTarget(
        [{ identifier: 'a', children: [{ identifier: 'b', text: 'CC69 Receiver' }] }],
        'CC69 Receiver'
      ),
      { identifier: 'b', text: 'CC69 Receiver' }
    )
  })

  test('opens chooser, cancels with Back, and waits for app foreground return', async () => {
    const events = []
    let foreground = 'com.couturecast.story68'
    const device = {
      async getForegroundApp() {
        return { bundleId: foreground }
      },
    }
    const screen = {
      getByTestId(id) {
        return {
          async scrollIntoViewIfNeeded() {
            events.push(['scroll', id])
          },
          async tap() {
            events.push(['tap', id])
            foreground = 'com.android.intentresolver'
          },
        }
      },
      async goBack() {
        events.push(['goBack'])
        foreground = 'com.couturecast.story68'
      },
      async viewTree() {
        return foreground === 'com.android.intentresolver'
          ? [{ identifier: 'com.android.intentresolver:id/chooser_list', children: [] }]
          : [{ identifier: 'share-card-title', children: [] }]
      },
    }
    await cancelAndroidShareSheet({
      device,
      screen,
      bundleId: 'com.couturecast.story68',
      timeout: 2000,
    })
    assert.deepEqual(events, [
      ['scroll', 'share-card-share'],
      ['tap', 'share-card-share'],
      ['goBack'],
    ])
  })

  test('swipes until the receiver app is visible, taps it, and waits for app return', async () => {
    const events = []
    let foreground = 'com.couturecast.story68'
    let swipes = 0
    const device = {
      async getForegroundApp() {
        return { bundleId: foreground }
      },
    }
    const screen = {
      getByTestId(id) {
        return {
          async scrollIntoViewIfNeeded() {
            events.push(['scroll', id])
          },
          async tap() {
            events.push(['tap', id])
            foreground = 'com.android.intentresolver'
          },
        }
      },
      getByText(label) {
        return {
          async isVisible() {
            return swipes >= 1
          },
          async tap() {
            events.push(['tapText', label])
            foreground = 'com.couturecast.story68'
          },
        }
      },
      async swipe(direction) {
        swipes++
        events.push(['swipe', direction])
      },
      async viewTree() {
        return foreground === 'com.android.intentresolver'
          ? [{ identifier: 'com.android.intentresolver:id/resolver_list', children: [] }]
          : [{ identifier: 'share-card-title', children: [] }]
      },
    }
    await chooseAndroidShareReceiver({
      device,
      screen,
      bundleId: 'com.couturecast.story68',
      receiverLabel: 'CC69 Receiver',
      timeout: 2000,
    })
    assert.deepEqual(events, [
      ['scroll', 'share-card-share'],
      ['tap', 'share-card-share'],
      ['swipe', 'up'],
      ['tapText', 'CC69 Receiver'],
    ])
  })
})
