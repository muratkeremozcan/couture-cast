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
 * A phone behind Mobilewright's own screen. Its elements are rows, a tap finds its row by position,
 * and typed text goes to the row that has the focus.
 * @param {() => { id?: string, text?: string, label?: string, type?: string, checked?: boolean,
 *   off?: boolean, focused?: boolean, tap?: () => void, type?: (text: string) => void }[]} rows
 */
function phoneWith(rows, more = {}) {
  const log = []
  const driver = {
    getScreenSize: async () => ({ width: 1080, height: 2400 }),
    getViewHierarchy: async () =>
      rows().map(({ id, text, label, type = 'View', checked, off, focused }, index) => ({
        type,
        identifier: id,
        text,
        label,
        isVisible: true,
        isEnabled: !off,
        isChecked: checked,
        isFocused: focused,
        bounds: { x: 0, y: index * ROW, width: 1080, height: ROW },
        children: [],
      })),
    async tap(_x, y) {
      const row = rows()[Math.floor(y / ROW)]
      log.push(row.id ?? row.text ?? row.label)
      row.tap?.()
    },
    async fill(text) {
      rows()
        .find(({ focused }) => focused)
        .fill(text)
    },
    ...more,
  }
  const timing = { timeout: 300, expectTimeout: 300, pollInterval: 5, stabilityDelay: 5 }
  const screen = new Screen(driver, timing)
  const device = { screen, screenSize: driver.getScreenSize }
  return { log, app: { bundleId, platform: 'android', screen, device } }
}

/** The composer of the app. `faults` names what the app gets wrong. */
function composer({ faults = [], digests = true } = {}) {
  const has = (fault) => faults.includes(fault)
  const state = { marked: true, message: '', error: '', front: bundleId, open: true }
  const cardOf = () =>
    ((state.marked || has('mark ignored')) && !state.markLost ? 'a' : 'b').repeat(64)
  /** The name of the card, which should change with its picture. */
  const digestOf = () => (has('name kept') ? 'a'.repeat(64) : cardOf())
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
                  id: `share-card-preview-loaded${digests ? `-${digestOf()}` : ''}`,
                },
                {
                  id: 'share-card-watermark',
                  checked: state.marked,
                  tap() {
                    if (!state.marked) state.markLost = has('mark lost')
                    state.marked = !state.marked
                  },
                },
                {
                  id: 'share-card-save',
                  off: state.message && has('save stays off'),
                  tap: () => settle('Saved to photos'),
                },
                {
                  id: 'share-card-share',
                  off: state.message && has('share stays off'),
                  tap: () => (state.front = 'android'),
                },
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
  const { log, app } = phoneWith(rows, {
    screenshot: async () => Buffer.from(cardOf()),
    async pressButton(button) {
      log.push(button)
      state.front = bundleId
      settle('Share closed. Your card is still here.')
    },
  })
  app.device.getForegroundApp = async () => ({ bundleId: state.front })
  app.phone = { waitForTouch: async () => log.push('sheet takes touches') }
  return { log, state, app }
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
        'sheet takes touches',
        'BACK',
        'share-card-share',
        'sheet takes touches',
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
    const failsOn = async (error, ...composers) => {
      for (const given of composers)
        await assert.rejects(stepsOn(composer(given).app)(step, { timeout: 300 }), error)
    }
    test(`${flow} fails on an error and on a button that stays off`, async () => {
      await failsOn(/NOT be visible/, { faults: ['an error'] })
      await failsOn(
        /to be enabled/,
        { faults: ['save stays off'] },
        { faults: ['share stays off'] }
      )
    })

    test(`${flow} fails on another card, debug and Release`, async () => {
      const faults = ['another card']
      await failsOn(/share_card_changed/, { faults }, { faults, digests: false })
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

  test('watermark fails when another picture keeps the name of the first card', async () => {
    await assert.rejects(
      stepsOn(composer({ faults: ['name kept'] }).app)('maestro/story68/watermark.yaml'),
      /watermark_kept_the_card/
    )
  })

  test('closing the card fails when the composer stays open', async () => {
    const { app } = composer({ faults: ['stays open'] })
    await assert.rejects(stepsOn(app)('maestro/story68/cancel.yaml'), /NOT be visible/)
  })
})

describe('the way to the tabs', () => {
  const open = 'maestro/story65/open-app.yaml'
  const HOME = { id: 'tab-home' }

  /** An app that starts under these screens. A tap on the last row of one closes it. */
  function under(...screens) {
    const left = [...screens]
    return phoneWith(() => {
      const rows = left[0] ?? [HOME]
      return rows.map((row, at) =>
        left.length && at === rows.length - 1 ? { ...row, tap: () => left.shift() } : row
      )
    })
  }

  test('leads through the developer menu of a first start', async () => {
    const { app, log } = under(
      [{ text: 'This is the developer menu. It gives you tools.' }, { text: 'Continue' }],
      [{ label: 'Performance monitor' }, { label: 'Close' }]
    )
    await stepsOn(app)(open)
    assert.deepEqual(log, ['Continue', 'Close'])
  })

  test('leads back from a screen over the tabs, also when Home is in the tree below', async () => {
    const { app, log } = under(
      [HOME, { id: 'comments-close' }],
      [HOME, { id: 'app-top-bar-back' }]
    )
    await stepsOn(app)(open)
    assert.deepEqual(log, ['comments-close', 'app-top-bar-back'])
  })

  test('fails when the tabs never come', async () => {
    const { app } = phoneWith(() => [{ text: 'Loading' }])
    await assert.rejects(stepsOn(app)(open, { timeout: 300 }), /tabs_not_reached/)
  })
})

describe('the sign-in', () => {
  const request = 'maestro/story65/signin-request.yaml'
  const verify = 'maestro/story65/signin-verify.yaml'

  /** Profile, notification settings and the sign-in screen. `faults` names what goes wrong. */
  function signedOut({ faults = [], at = 'home' } = {}) {
    const has = (fault) => faults.includes(fault)
    const state = { at, focus: '', email: '', code: '', asked: at === 'code' }
    const go = (next) => () => (state.at = next)
    const field = (id, name) => ({
      id,
      text: state[name],
      focused: state.focus === name,
      tap: () => (state.focus = name),
      fill: (text) => (state[name] = has('text cut') ? text.slice(1) : text),
    })
    const screens = {
      home: () => [{ id: 'tab-settings', tap: go('profile') }],
      profile: () => [
        { id: 'settings-screen' },
        { id: 'profile-notifications-row', tap: go('signed out') },
      ],
      'signed out': () => [
        { id: 'notification-settings-screen' },
        // The sentence above the button holds the same words.
        { text: 'Sign in to choose notifications', type: 'android.widget.TextView' },
        { text: 'Sign in', type: 'android.widget.TextView', tap: go('email') },
      ],
      email: () => [
        field('signin-email-input', 'email'),
        {
          id: 'signin-submit',
          text: 'Send sign-in code',
          tap: () => !has('no code sent') && go('code')(),
        },
      ],
      code: () => [
        { id: 'signin-status', text: 'Check your email for the sign-in code.' },
        field('signin-code-input', 'code'),
        {
          id: 'signin-submit',
          text: 'Verify code',
          tap: () => !has('code refused') && go('signed in')(),
        },
      ],
      'signed in': () => [
        { id: 'notification-settings-screen' },
        { label: 'Engagement notifications', type: 'Switch' },
        ...(has('settings failed') ? [{ id: 'notification-settings-retry' }] : []),
      ],
    }
    return { state, ...phoneWith(() => screens[state.at]()) }
  }

  test('asks for a code with the address, and enters the code', async () => {
    const { app, state } = signedOut()
    await stepsOn(app)(request, { email: 'member@example.test' })
    assert.deepEqual([state.at, state.email], ['code', 'member@example.test'])
    await stepsOn(app)(verify, { code: '123456' })
    assert.deepEqual([state.at, state.code], ['signed in', '123456'])
  })

  test('fails when no code was sent', async () => {
    const { app } = signedOut({ faults: ['no code sent'] })
    await assert.rejects(
      stepsOn(app)(request, { email: 'member@example.test' }),
      /Check your email for the sign-in code/
    )
  })

  for (const [name, fault, error] of [
    ['the code is refused', 'code refused', /to be visible/],
    ['the settings of the member do not load', 'settings failed', /NOT be visible/],
  ])
    test(`fails when ${name}`, async () => {
      const { app } = signedOut({ at: 'code', faults: [fault] })
      await assert.rejects(stepsOn(app)(verify, { code: '123456', timeout: 300 }), error)
    })
})

describe('the card of today', () => {
  const open = 'maestro/story68/open-outfit.yaml'

  /** Home with its outfit, whose details hold the button that opens the card. */
  function home({ details, openers = 1, opens = true }) {
    const state = { details, card: false }
    return {
      state,
      ...phoneWith(
        () =>
          state.card
            ? [{ id: 'share-card-title' }, { id: 'share-card-preview-loaded' }]
            : [
                { id: 'tab-home' },
                {
                  id: 'today-outfit-details',
                  tap: () => (state.details = !state.details),
                },
                ...(state.details
                  ? Array.from({ length: openers }, () => ({
                      id: 'outfit-share-card-open',
                      tap: () => (state.card = opens),
                    }))
                  : []),
              ],
        { screenshot: async () => Buffer.from('card') }
      ),
    }
  }

  test('opens the details first when they are closed', async () => {
    const { app, log } = home({ details: false })
    await stepsOn(app)(open)
    assert.deepEqual(log, ['tab-home', 'today-outfit-details', 'outfit-share-card-open'])
  })

  test('leaves the details open when they are', async () => {
    const { app, log } = home({ details: true })
    await stepsOn(app)(open)
    assert.deepEqual(log, ['tab-home', 'outfit-share-card-open'])
  })

  test('fails on a second button, and on one that opens nothing', async () => {
    await assert.rejects(
      stepsOn(home({ details: true, openers: 2 }).app)(open),
      /count to be 1/
    )
    await assert.rejects(
      stepsOn(home({ details: true, opens: false }).app)(open),
      /to be visible/
    )
  })
})
