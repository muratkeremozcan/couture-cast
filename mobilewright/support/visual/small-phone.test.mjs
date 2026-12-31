// Learning path Step 137: Pictures of the smallest phone.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-137-pictures-of-the-smallest-phone
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { attemptAll } from '../attempts.mjs'
import { holderOf, smallPhone } from './small-phone.mjs'

const SERIAL = 'emulator-5574'
const BUNDLE = 'com.example.app'
const API_PORT = 24120
const NORMAL = {
  night: 'no',
  size: '720x1280',
  fontScale: '1.0',
  demo: false,
  api: String(API_PORT),
  appData: false,
}

/** A phone as an interrupted run leaves it. `fail` names a command that throws. */
function fakePhone({ fail, print = {} } = {}) {
  const state = {
    ...{ night: 'yes', size: '640x1280', fontScale: '2.0', demo: false },
    ...{ api: String(API_PORT), appData: true },
  }
  const handlers = [
    [/^shell cmd uimode night (yes|no)$/, (mode) => void (state.night = mode)],
    [/^shell cmd uimode night$/, () => `Night mode: ${state.night}\n`],
    [/^shell wm size (\S+)$/, (size) => void (state.size = size)],
    [/^shell wm size$/, () => `Physical size: 720x1280\nOverride size: ${state.size}\n`],
    [
      /^shell settings put system font_scale (\S+)$/,
      (scale) => void (state.fontScale = scale),
    ],
    [/^shell settings get system font_scale$/, () => `${state.fontScale}\n`],
    [/^shell settings put global sysui_demo_allowed 1$/, () => undefined],
    [
      /^shell am broadcast -a com\.android\.systemui\.demo -e command (\w+)/,
      (command) => {
        if (command === 'enter') state.demo = true
        if (command === 'exit') state.demo = false
      },
    ],
    [/^reverse tcp:4088 tcp:(\d+)$/, (port) => void (state.api = port)],
    [
      /^reverse --list$/,
      () => `${SERIAL} tcp:23068 tcp:24320\n${SERIAL} tcp:4088 tcp:${state.api}\n`,
    ],
    [
      /^shell pm clear com\.example\.app$/,
      () => {
        state.appData = false
        return 'Success\n'
      },
    ],
  ]
  /** The command that runs now. A step that does not wait for its command meets the next one here. */
  let running
  const adb = async ([flag, serial, ...args]) => {
    assert.deepEqual([flag, serial], ['-s', SERIAL])
    const command = args.join(' ')
    assert.equal(running, undefined, `"${command}" starts before the last command ends`)
    running = command
    await new Promise(setImmediate)
    running = undefined
    if (fail?.test(command)) throw new Error(`failed: ${command}`)
    for (const [pattern, reply] of Object.entries(print))
      if (command.includes(pattern)) return reply
    for (const [pattern, run] of handlers) {
      const match = pattern.exec(command)
      if (match) return run(...match.slice(1)) ?? ''
    }
    throw new Error(`unknown command: ${command}`)
  }
  const undo = []
  return {
    state,
    undo,
    open: () =>
      smallPhone(adb, { serial: SERIAL, bundleId: BUNDLE, apiPort: API_PORT, undo }),
    close: async () =>
      (await attemptAll(undo.toReversed())).map((error) => error.message),
    /** Makes a command fail from now on. */
    breakCommand: (pattern) => (fail = pattern),
  }
}

/** Everything a test can change. */
async function changeAll(phone) {
  const look = await phone.open()
  await look.leadApiTo(5555)
  await look.setTheme('dark')
  await look.setEnlargedText(true)
}

describe('the start of a picture', () => {
  test('is light, standard text and a fixed status bar, whatever an earlier run left', async () => {
    const phone = fakePhone()
    await phone.open()
    assert.deepEqual(phone.state, { ...NORMAL, demo: true, appData: true })
  })

  test('each change reaches the phone', async () => {
    const phone = fakePhone()
    await changeAll(phone)
    assert.deepEqual(phone.state, {
      night: 'yes',
      size: '640x1280',
      fontScale: '2.0',
      demo: true,
      api: '5555',
      appData: true,
    })
  })

  test('a command that prints an error and exits with 0 fails', async () => {
    const phone = fakePhone({ print: { 'uimode night no': 'Error: no such mode' } })
    await assert.rejects(phone.open, /Error: no such mode/)
  })
})

describe('the way back', () => {
  test('undoes every change', async () => {
    const phone = fakePhone()
    await changeAll(phone)
    assert.deepEqual(await phone.close(), [])
    assert.deepEqual(phone.state, NORMAL)
  })

  test('is there when the start itself fails', async () => {
    const phone = fakePhone({ fail: /demo -e command clock/ })
    await assert.rejects(phone.open, /failed: .*clock/)
    assert.deepEqual(await phone.close(), [])
    assert.deepEqual(phone.state, NORMAL)
  })

  for (const { name, pattern, left, reported } of [
    {
      name: 'theme',
      pattern: /uimode night no/,
      left: { night: 'yes' },
      reported: /night is Night mode: yes/,
    },
    {
      name: 'width',
      pattern: /wm size 720x1280/,
      left: { size: '640x1280' },
      reported: /size is 640x1280$/m,
    },
    {
      name: 'text size',
      pattern: /font_scale 1\.0/,
      left: { fontScale: '2.0' },
      reported: /fontScale is 2\.0$/m,
    },
    {
      name: 'API address',
      pattern: /reverse tcp:4088/,
      left: { api: '5555' },
      reported: /api is 5555/,
    },
    {
      name: 'app data',
      pattern: /pm clear/,
      left: { appData: true },
      reported: /failed: shell pm clear/,
    },
  ])
    test(`goes on when the ${name} does not come back, and names it`, async () => {
      const phone = fakePhone()
      await changeAll(phone)
      phone.breakCommand(pattern)
      const errors = await phone.close()
      assert.deepEqual(phone.state, { ...NORMAL, ...left })
      assert.match(errors.join('\n'), reported)
    })
})

test('app data that Android refuses to clear fails the way back', async () => {
  // `pm clear` prints this and exits with 0.
  const phone = fakePhone({ print: { 'pm clear': 'Failed\n' } })
  await changeAll(phone)
  assert.deepEqual(await phone.close(), ['app_data_not_cleared'])
})

describe('the holder of a token', () => {
  const token = (payload) =>
    `Bearer head.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.signature`

  test('is the user the token names', () => {
    assert.equal(holderOf(token({ sub: 'user-ü1' })), 'user-ü1')
  })

  test('is nobody without a readable token', () => {
    for (const header of [undefined, '', 'Bearer', 'Bearer a.b.c', token({})])
      assert.equal(holderOf(header), undefined)
  })
})
