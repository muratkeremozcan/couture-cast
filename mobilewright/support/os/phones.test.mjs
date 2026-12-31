// Learning path Step 134: Permissions, location, photos and links on a real phone screen.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-134-permissions-location-photos-and-links-on-a-real-phone-screen
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { describe, test } from 'node:test'
import { attemptAll } from '../attempts.mjs'
import { androidPhone, iosPhone, uniqueMinute } from './phones.mjs'

const CHICAGO = { latitude: 41.871234, longitude: -87.641234 }
const SPRINGFIELD = { latitude: 39.7817, longitude: -89.6501 }
const DAY_MS = 86_400_000
const NOW_MS = Date.UTC(2027, 0, 2)

/** Enough of an Android phone to see what a test leaves on it. `fail` makes one command fail. */
function fakeAndroid(
  fail = () => false,
  { clearAfterReads = 0, warnings = 'none', warnedAt = 0, startsAfter = 0 } = {}
) {
  const state = {
    mockAllowed: false,
    providers: {},
    remembered: null,
    locationOn: true,
    clearingReads: 0,
    reEnabledEarly: false,
    warning: 'none',
    files: new Map(),
    library: new Map(),
    switches: null,
    debugApp: null,
  }
  /** How often the state of Google's location service was read. */
  let serviceReads = 0
  /** Play services decides on its warning a moment after location goes off, and only then. */
  const play = { warnedAt, readsUntilWarning: Number.POSITIVE_INFINITY }
  const warningDue = () => warnings !== 'none' && play.warnedAt + DAY_MS <= NOW_MS
  const handlers = [
    [
      /^appops set \S+ android:mock_location (\w+)/,
      (to) => (state.mockAllowed = to === 'allow'),
    ],
    [
      /^cmd location providers (\S+) (\w+)(?: --location (\S+))?/,
      (command, name, position) => {
        if (!state.mockAllowed) throw new Error('not allowed to perform MOCK_LOCATION')
        if (command === 'remove-test-provider') delete state.providers[name]
        if (command === 'add-test-provider') state.providers[name] = null
        if (position) {
          state.providers[name] = position
          if (serviceReads < startsAfter) state.missed = true
          // Play services keeps the first position it gets until location goes off.
          state.remembered ??= position
        }
      },
    ],
    [
      /^cmd location set-location-enabled (\w+)/,
      (on) => {
        state.locationOn = on === 'true'
        play.readsUntilWarning = warningDue() && !state.locationOn ? 2 : Infinity
        if (!state.locationOn) {
          if (clearAfterReads === 0) state.remembered = null
          else state.clearingReads = clearAfterReads
        } else if (state.remembered) {
          state.reEnabledEarly = true
        }
      },
    ],
    [/^date \+%s$/, () => NOW_MS / 1000],
    [
      /^dumpsys activity service com\.google\.android\.gms\//,
      () => {
        serviceReads += 1
        if (warnings === 'none' || serviceReads <= startsAfter) return 'No services match'
        const backoff = warnings === 'not ready' ? 0 : DAY_MS
        return `enabled providers=[fused, gps, passive] (cached)\n lowd displayed time ms: ${play.warnedAt}\n lowd backoff duration ms: ${backoff}`
      },
    ],
    [
      /^pm list packages com\.google\.android\.gms$/,
      () => (warnings === 'none' ? '' : 'package:com.google.android.gms'),
    ],
    [
      /^dumpsys window$/,
      () => {
        if (warnings !== 'silent' && --play.readsUntilWarning === 0) {
          state.warning = 'open'
          play.warnedAt = NOW_MS
        }
        const front = state.warning === 'open' ? 'gms/.LocationOffWarning' : 'app/.Main'
        return `mCurrentFocus=Window{1 u0 com.${front}Activity}`
      },
    ],
    [
      /^input keyevent BACK$/,
      () => {
        assert.equal(state.warning, 'open', 'BACK goes to the warning')
        if (warnings !== 'stuck') state.warning = 'closed'
      },
    ],
    [
      /^dumpsys location/,
      () => {
        if (!state.locationOn && state.clearingReads > 0) {
          state.clearingReads -= 1
          if (state.clearingReads === 0) state.remembered = null
        }
        return state.remembered
          ? `last location=Location[${state.remembered} mock]`
          : 'last location=null'
      },
    ],
    [/^rm -f \/sdcard\/Pictures\/(\S+)/, (name) => state.files.delete(name)],
    [/^touch -d @(\d+) \S+\/(\S+)/, (at, name) => state.files.set(name, Number(at))],
    [/^content call/, () => (state.library = new Map(state.files))],
    [
      /^content query .*_display_name='([^']+)'/,
      (name) => (state.library.has(name) ? 'Row: 0 _id=1' : 'No result'),
    ],
    [/^date -r/, () => 'Dec 3, 2026|2:44|AM'],
    [/^echo '(.*)' > /, (switches) => (state.switches = switches)],
    [/^rm -f \/data\/local\/tmp/, () => (state.switches = null)],
    [/^am set-debug-app --persistent (\S+)/, (app) => (state.debugApp = app)],
    [/^am clear-debug-app/, () => (state.debugApp = null)],
    [/^am force-stop/, () => ''],
  ]
  /** The command that runs now. A step that does not wait for its command meets the next one here. */
  let running
  const adb = async (first, ...rest) => {
    const command = first === 'shell' ? rest[0] : [first, ...rest].join(' ')
    assert.equal(running, undefined, `"${command}" starts before the last command ends`)
    running = command
    await new Promise(setImmediate)
    running = undefined
    if (fail(command)) throw new Error(`planted: ${command}`)
    if (first === 'push') return state.files.set(rest[1].split('/').at(-1), 0) && ''
    const [pattern, run] = handlers.find(([known]) => known.test(command)) ?? []
    if (!pattern) throw new Error(`unknown command: ${command}`)
    return String(run(...pattern.exec(command).slice(1)) ?? '')
  }
  return { adb, state }
}

const untouched = {
  mockAllowed: false,
  providers: {},
  remembered: null,
  locationOn: true,
  clearingReads: 0,
  reEnabledEarly: false,
  warning: 'none',
  files: new Map(),
  library: new Map(),
  switches: null,
  debugApp: null,
}

/** Runs the steps on a phone, then puts it back. `fail` can tell the two apart. */
async function use(steps, fail, options = {}) {
  let ending = false
  let clock = 0
  const { adb, state } = fakeAndroid(
    (command) => fail?.(command, ending) ?? false,
    options
  )
  const undo = []
  const phone = androidPhone(adb, undo, {
    now: () => clock,
    pause: (ms) => {
      clock += ms
      return Promise.resolve()
    },
  })
  let error
  try {
    await steps(phone, state)
  } catch (cause) {
    error = cause
  }
  ending = true
  const errors = await attemptAll(undo.toReversed())
  return { state, error, errors, waited: clock }
}

const everything = async (phone) => {
  await phone.setLocation(CHICAGO)
  await phone.addPhoto('/host/a.png', 'a.png', new Date(0))
  await phone.readyBrowser()
}

describe('what a test changes on an Android phone', () => {
  test('is all undone', async () => {
    const { state, error, errors } = await use(async (phone, seen) => {
      await everything(phone)
      assert.equal(seen.remembered, '41.871234,-87.641234')
      assert.ok(seen.library.has('a.png') && seen.switches && seen.debugApp)
    })
    assert.equal(error, undefined)
    assert.deepEqual(errors, [])
    assert.deepEqual(state, untouched)
  })

  test('is undone when setting the position stops half way', async () => {
    const { state, error, errors } = await use(
      (phone) => phone.setLocation(CHICAGO),
      (command, ending) => !ending && command.includes('add-test-provider network')
    )
    assert.match(error.message, /planted/)
    assert.deepEqual(errors, [])
    assert.deepEqual(state, untouched)
  })

  for (const [broken, left] of [
    ['remove-test-provider gps', { providers: { gps: '41.871234,-87.641234' } }],
    ['am clear-debug-app', { debugApp: 'com.android.chrome' }],
    ['am force-stop', {}],
  ])
    test(`is undone but for one step when "${broken}" fails`, async () => {
      const { state, errors } = await use(
        everything,
        (command, ending) => ending && command.includes(broken)
      )
      assert.equal(errors.length, 1)
      assert.deepEqual(state, { ...untouched, ...left })
    })

  test('names a photo and a position that stay behind', async () => {
    const { errors } = await use(
      everything,
      (command, ending) =>
        ending && /^rm -f \/sdcard|set-location-enabled false/.test(command)
    )
    const messages = errors.map((error) => error.message)
    assert.ok(messages.includes('photo_not_removed'))
    assert.ok(messages.includes('position_not_removed'))
  })

  test('a second position in one test replaces the first', async () => {
    const { state, errors } = await use(async (phone, seen) => {
      await phone.setLocation(CHICAGO)
      await phone.setLocation(SPRINGFIELD)
      assert.equal(seen.remembered, '39.7817,-89.6501')
    })
    assert.deepEqual(errors, [])
    assert.deepEqual(state, untouched)
  })

  test('sets no position before Google Play services can hear it', async () => {
    const starting = { warnings: 'daily', warnedAt: NOW_MS, startsAfter: 30 }
    const { state, error, errors } = await use(
      (phone) => phone.setLocation(CHICAGO),
      undefined,
      starting
    )
    assert.equal(error, undefined)
    assert.deepEqual(errors, [])
    assert.equal(state.missed, undefined)
  })

  test('fails when Google Play services never starts, and changes nothing', async () => {
    const { state, error, errors } = await use(
      (phone) => phone.setLocation(CHICAGO),
      undefined,
      { warnings: 'daily', startsAfter: Number.POSITIVE_INFINITY }
    )
    assert.match(String(error), /google_location_not_ready/)
    assert.deepEqual(errors, [])
    assert.deepEqual(state, untouched)
  })

  test('reports the last position again, and none before there is one', async () => {
    const { state } = await use(async (phone, state) => {
      await phone.reportLocation()
      assert.deepEqual(state.providers, {})
    })
    assert.deepEqual(state, untouched)
    const { error, errors } = await use(async (phone, state) => {
      await phone.setLocation(CHICAGO)
      await phone.setLocation(SPRINGFIELD)
      // Google Play services has restarted and heard neither of them.
      state.remembered = null
      await phone.reportLocation()
      assert.equal(state.remembered, '39.7817,-89.6501')
    })
    assert.equal(error, undefined)
    assert.deepEqual(errors, [])
  })

  test('waits for Android to clear a mock position before turning location back on', async () => {
    const { state, errors } = await use(
      async (phone, seen) => {
        await phone.setLocation(CHICAGO)
        await phone.setLocation(SPRINGFIELD)
        assert.equal(seen.remembered, '39.7817,-89.6501')
      },
      undefined,
      { clearAfterReads: 3 }
    )
    assert.deepEqual(errors, [])
    assert.equal(state.reEnabledEarly, false)
    assert.deepEqual(state, untouched)
  })

  test("closes Google's daily warning that location is off before it turns it back on", async () => {
    const { state, errors } = await use(
      (phone) => phone.setLocation(CHICAGO),
      undefined,
      {
        warnings: 'daily',
      }
    )
    assert.deepEqual(errors, [])
    assert.deepEqual(state, { ...untouched, warning: 'closed' })
  })

  for (const [when, options] of [
    ['it came less than a day ago', { warnings: 'daily', warnedAt: NOW_MS - DAY_MS + 1 }],
    ['Google Play services is not ready to warn', { warnings: 'not ready' }],
  ])
    test(`waits for no warning when ${when}`, async () => {
      const { waited, errors } = await use(
        (phone) => phone.setLocation(CHICAGO),
        undefined,
        options
      )
      assert.deepEqual(errors, [])
      assert.equal(waited, 0)
    })

  test('fails when BACK leaves the warning open', async () => {
    const { errors } = await use((phone) => phone.setLocation(CHICAGO), undefined, {
      warnings: 'stuck',
    })
    assert.match(errors.join(), /location_warning_not_closed/)
  })

  test('goes on when a warning that is due does not open', async () => {
    const { state, waited, errors } = await use(
      (phone) => phone.setLocation(CHICAGO),
      undefined,
      { warnings: 'silent' }
    )
    assert.deepEqual(errors, [])
    assert.deepEqual(state, untouched)
    assert.equal(waited, 5_000)
  })

  test('still restores location and fails when a mock position never clears', async () => {
    const { state, errors } = await use(
      (phone) => phone.setLocation(CHICAGO),
      undefined,
      { clearAfterReads: Number.POSITIVE_INFINITY }
    )
    assert.equal(state.locationOn, true)
    assert.deepEqual(
      errors.map((error) => error.message),
      ['position_not_removed']
    )
  })
})

describe('where the Android keyboard starts', () => {
  const source = (frame, visible) =>
    `  InsetsSource id=3 type=ime frame=${frame} visibleFrame=${frame} visible=${visible} flags= sideHint=BOTTOM`
  const top = (dump) => androidPhone(async () => dump, []).keyboardTop()
  const bar =
    '  InsetsSource id=1 type=navigationBars frame=[0,2337][1080,2400] visible=true'

  test('is the top of its own frame while it is open', async () => {
    assert.equal(await top(`${bar}\n${source('[0,1517][1080,2400]', true)}`), 1517)
  })

  test('is unknown while it is closed', async () => {
    assert.equal(await top(`${source('[0,1517][1080,2400]', false)}\n${bar}`), undefined)
    assert.equal(await top(bar), undefined)
  })
})

describe('a screen that opens over the app', () => {
  const APP = 'com.example.app'
  const QUESTION = 'com.android.permissioncontroller/.GrantPermissionsActivity'
  /** What `dumpsys input` says: the window with the focus, then the windows from top to bottom. */
  const input = (focused, windows) =>
    [
      '  FocusedWindows:',
      focused ? `    displayId=0, name='1 ${focused}'` : '    <none>',
      '    Windows:',
      ...Object.entries(windows).map(
        ([name, region], at) =>
          `      ${at}: name=1 ${name}, id=${at}, inputConfig=0x0, frame=[0,0][9,9], touchableRegion=${region}, ownerPid=1`
      ),
    ].join('\n')
  const app = { [`${APP}/.MainActivity`]: '[0,0][1080,2400]' }
  /** Waits on a phone that gives these answers one after another, and the last one from then on. */
  async function wait(...answers) {
    let clock = 0
    const phone = androidPhone(
      async () => (answers.length > 1 ? answers.shift() : answers[0]),
      [],
      { app: APP, now: () => clock, pause: async (ms) => void (clock += ms) }
    )
    await phone.waitForTouch()
    return answers.length
  }

  test('is ready once its own window takes touches', async () => {
    const left = await wait(
      // Its elements are in the tree already, and a touch still goes to the app below.
      input(`${APP}/.MainActivity`, { [QUESTION]: '<empty>', ...app }),
      input(undefined, { [QUESTION]: '<empty>', ...app }),
      input(QUESTION, { [QUESTION]: '<empty>', ...app }),
      input(QUESTION, { [QUESTION]: '[0,0][1080,2400]', ...app })
    )
    assert.equal(left, 1)
  })

  test('waits for the keyboard to go, because the screen moves then', async () => {
    const keyboard = { InputMethod: '[0,1517][1080,2400]' }
    const question = { [QUESTION]: '[0,0][1080,2400]' }
    const open = input(QUESTION, { ...keyboard, ...question, ...app })
    const hidden = open.replace(
      /(InputMethod, .*inputConfig=)0x0/,
      '$1NOT_VISIBLE | NOT_FOCUSABLE'
    )
    assert.equal(await wait(open, open, hidden, input(undefined, app)), 1)
    await assert.rejects(wait(open), /takes_no_touches/)
  })

  test('fails when its window never takes touches', async () => {
    const never = input(QUESTION, { [QUESTION]: '<empty>', ...app })
    await assert.rejects(wait(never), /takes_no_touches/)
  })

  test('fails when only the app is there', async () => {
    await assert.rejects(wait(input(`${APP}/.MainActivity`, app)), /takes_no_touches/)
  })

  test('keeps waiting while the input dump has nothing to show', async () => {
    let clock = 0
    // The command runs in a real shell, as on the phone, over a dump with no matching line.
    const phone = androidPhone(
      async (_shell, command) =>
        execFileSync('sh', ['-c', `dumpsys() { :; }\n${command}`], { encoding: 'utf8' }),
      [],
      { app: APP, now: () => clock, pause: async (ms) => void (clock += ms) }
    )
    await assert.rejects(phone.waitForTouch(), /takes_no_touches/)
  })
})

describe('the name of a photo in the system picker', () => {
  test('on Android, with and without the comma and the seconds', async () => {
    const name = await androidPhone(fakeAndroid().adb, []).addPhoto(
      '/a.png',
      'a.png',
      new Date(0)
    )
    assert.match('Photo taken on Dec 3, 2026 2:44\u202fAM', name)
    assert.match('Photo taken on Dec 3, 2026, 2:44:13 AM', name)
    assert.doesNotMatch('Photo taken on Dec 3, 2026 2:45 AM', name)
  })

  const ios = (taken) =>
    iosPhone(async () => '', { id: 'sim' }, []).addPhoto('/a.png', 'a', taken)

  test('on iOS, with a one-digit day and with or without the year', async () => {
    const name = await ios(new Date(2027, 0, 2, 9, 5))
    for (const label of [
      'Photo, January 02, 9:05\u202fAM',
      'Photo, January 2, 9:05 AM',
      'Photo, January 02, 2027, 9:05\u202fAM',
    ])
      assert.match(label, name)
    assert.doesNotMatch('Photo, January 02, 2026, 9:05 AM', name)
    assert.doesNotMatch('Photo, January 12, 9:05 AM', name)
  })

  test('comes once the iOS simulator has the photo', async () => {
    let added = false
    const simctl = async () => {
      await new Promise(setImmediate)
      added = true
    }
    await iosPhone(simctl, { id: 'sim' }, []).addPhoto('/a.png', 'a', new Date(0))
    assert.ok(added)
  })

  test('is a minute of the past year that no other photo has', () => {
    const now = Date.UTC(2027, 0, 2, 9, 5, 30)
    assert.equal(uniqueMinute(now, 0).toISOString(), '2027-01-02T09:04:00.000Z')
    assert.equal(uniqueMinute(now, 0.999999999).toISOString(), '2026-01-02T09:05:00.000Z')
    assert.notEqual(+uniqueMinute(now, 0.5), +uniqueMinute(now, 0.50001))
  })
})

test('a location allowed in the iOS settings is reset after the test', async () => {
  const calls = []
  const undo = []
  const simctl = async (...args) => {
    await new Promise(setImmediate)
    calls.push(args.join(' '))
  }
  await iosPhone(simctl, { id: 'sim' }, undo).allowLocationInSettings('app')
  assert.deepEqual(calls, ['privacy sim grant location app'])
  assert.deepEqual(await attemptAll(undo), [])
  assert.deepEqual(calls, [
    'privacy sim grant location app',
    'privacy sim reset location app',
  ])
})

describe('whether the app holds a permission', () => {
  const held = (dump) => {
    const commands = []
    const phone = androidPhone(
      async (...args) => {
        commands.push(args.join(' '))
        return dump
      },
      [],
      { app: 'com.example.app' }
    )
    return { commands, has: () => phone.hasPermission('android.permission.CAMERA') }
  }

  test('reads the grant of this app', async () => {
    const { commands, has } = held(
      '    android.permission.CAMERA: granted=true, flags=[ USER_SET ]'
    )
    assert.equal(await has(), true)
    assert.deepEqual(commands, ['shell dumpsys package com.example.app'])
  })

  test('is false after a refusal, a request alone, or for another permission', async () => {
    for (const dump of [
      '    android.permission.CAMERA: granted=false, flags=[ USER_SET ]',
      '  requested permissions:\n    android.permission.CAMERA',
      '    android.permission.CAMERA_EXTRA: granted=true',
    ])
      assert.equal(await held(dump).has(), false)
  })
})

describe('leaving the app and coming back', () => {
  const home = '  mCurrentFocus=Window{1 u0 com.example.launcher/.Home}'
  const front = '  mCurrentFocus=Window{2 u0 com.example.app/com.example.app.Main}'
  const leaving = (answers) => {
    const commands = []
    const phone = androidPhone(
      async (_shell, line) => {
        commands.push(line)
        if (line !== 'dumpsys window') return ''
        return answers.length > 1 ? answers.shift() : answers[0]
      },
      [],
      { app: 'com.example.app', clearTimeoutMs: 20, clearIntervalMs: 1 }
    )
    return { commands, back: () => phone.returnToApp() }
  }

  test('goes Home, waits, and opens the app until it is in front', async () => {
    const { commands, back } = leaving([front, home, home, front])
    await back()
    assert.equal(commands[0], 'input keyevent KEYCODE_HOME')
    assert.deepEqual(
      commands.filter((line) => line.startsWith('monkey')),
      ['monkey -p com.example.app -c android.intent.category.LAUNCHER --pct-syskeys 0 1']
    )
    assert.equal(commands.at(-1), 'dumpsys window')
  })

  test('names a phone that stays in the app, or never brings it back', async () => {
    await assert.rejects(leaving([front]).back(), /app_not_left/)
    await assert.rejects(leaving([home]).back(), /app_not_back_in_front/)
  })
})
