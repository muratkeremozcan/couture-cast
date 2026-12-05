import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  collectStartupEvidence,
  readStartupTabHome,
  startupCrashSignature,
} from './android-test-store-startup.mjs'

const appId = 'com.example.app'
const pid = 42
const privateDetail = 'fixture person@private.invalid token=private-secret'
const line = (message, owner = pid) =>
  `E/AndroidRuntime(${String(owner).padStart(4)}): ${message}`
const signature = {
  exceptionClass: 'java.lang.NoSuchMethodException',
  frame: 'androidx.work.impl.WorkDatabase_Impl.<init>',
}

test('crash signature retains only the exact app and PID and the deepest cause identifiers', () => {
  const crash = [
    line('FATAL EXCEPTION: main'),
    line(`Process: ${appId}, PID: 42`),
    line(`java.lang.RuntimeException: ${privateDetail}`),
    line('    at com.example.Main.onCreate(Main.java:3)'),
    line(`Caused by: java.lang.NoSuchMethodException: ${privateDetail}`),
    line('    at androidx.work.impl.WorkDatabase_Impl.<init>(Foo.java:12)'),
    line(`Process: ${appId}, PID: 43`, 43),
    line('Caused by: java.lang.IllegalArgumentException: unrelated', 43),
    line('FATAL EXCEPTION: next crash'),
    line('Process: com.example.other, PID: 42'),
    line('java.lang.AssertionError: another process'),
  ].join('\n')
  assert.deepEqual(startupCrashSignature(crash, appId, pid), signature)
  assert.equal(startupCrashSignature(crash, 'com.example', pid), null)
  assert.equal(startupCrashSignature(crash, appId, 420), null)
})

test('an absent or malformed process header cannot supply a signature', () => {
  for (const anchor of [
    line(`Process: ${appId}.other, PID: 42`),
    line(`Process: ${appId}, PID: 43`),
    line(`Process: ${appId}, PID: 42`, 43),
    `I/ReactNativeJS(  42): Process: ${appId}, PID: 42`,
    line(`Process: ${appId}, PID: 42 trailing fields`),
  ]) {
    assert.equal(
      startupCrashSignature(
        [anchor, line('java.lang.RuntimeException: private')].join('\n'),
        appId,
        pid
      ),
      null,
      anchor
    )
  }
})

function fakeStartup(observed, { commandFails = false } = {}) {
  let clock = 0
  const calls = []
  const read = () =>
    collectStartupEvidence({
      launch: () => {
        calls.push('launch')
        if (commandFails) throw new Error(privateDetail)
      },
      observe: () => {
        calls.push(['observe', clock])
        return observed(clock)
      },
      readCrash: (exitPid) => {
        calls.push(['crash', exitPid])
        return signature
      },
      now: () => clock,
      settleMs: 2500,
      sleep: (ms) => {
        calls.push(['sleep', ms])
        clock += ms
      },
    })
  return { read, calls }
}

const observation = (focusedActivity, appPid, exit = null) => ({
  startup: { launch: { status: 'ok' }, focusedActivity, exit },
  appPid,
})

test('launches once and accepts a clean final sample at the settle deadline', async () => {
  const { read, calls } = fakeStartup((clock) =>
    clock < 2500 ? observation('launcher', null) : observation('app', pid)
  )
  assert.deepEqual(await read(), {
    ...observation('app', pid),
    pass: true,
    signature: null,
  })
  assert.deepEqual(calls, [
    'launch',
    ['observe', 0],
    ['sleep', 1000],
    ['observe', 1000],
    ['sleep', 1000],
    ['observe', 2000],
    ['sleep', 500],
    ['observe', 2500],
  ])
})

test('records an app exit in the final poll interval without exporting crash text', async () => {
  const exit = { pid, reason: 4 }
  const { read, calls } = fakeStartup((clock) =>
    clock < 2500 ? observation('app', pid) : observation('launcher', null, exit)
  )
  assert.deepEqual(await read(), {
    ...observation('launcher', null, exit),
    signature,
    pass: false,
  })
  assert.deepEqual(calls.slice(-2), [
    ['observe', 2500],
    ['crash', pid],
  ])
})

test('launch failure, foreground loss, or missing PID cannot pass startup', async () => {
  const failed = fakeStartup(() => observation('app', pid), { commandFails: true })
  assert.deepEqual(await failed.read(), {
    ...observation('app', pid),
    signature: null,
    pass: false,
  })
  assert.deepEqual(failed.calls, ['launch', ['observe', 0]])
  for (const sample of [observation('launcher', pid), observation('app', null)]) {
    const { read, calls } = fakeStartup(() => sample)
    assert.deepEqual(await read(), { ...sample, signature: null, pass: false })
    assert.deepEqual(calls.at(-1), ['observe', 2500])
  }
})

const timeout = {
  ...observation('app', pid),
  startup: {
    ...observation('app', pid).startup,
    launch: { status: 'timeout', activity: 'expected' },
  },
  exitHistoryAvailable: true,
}

async function inspectAfterTimeout(before, after, readTabHome, launch = () => {}) {
  let observations = 0
  const result = await collectStartupEvidence({
    launch,
    observe: () => [before, after][observations++],
    readTabHome,
    readCrash: () => signature,
    settleMs: 0,
  })
  return { result, observations }
}

test('run 47454883470 rendered Home after a timeout and passes without rewriting the receipt', async () => {
  // Artifact 15904939746. A published "present" means both observations passed the same
  // focus, PID, and clear exit-history fence.
  const receiptSample = {
    startup: {
      launch: { status: 'timeout', state: null, activity: 'expected', totalMs: null },
      focusedActivity: 'app',
      exit: null,
    },
    appPid: 3668,
    exitHistoryAvailable: true,
  }
  let launches = 0
  let reads = 0
  const { result, observations } = await inspectAfterTimeout(
    receiptSample,
    receiptSample,
    () => {
      reads++
      return 'present'
    },
    () => launches++
  )

  assert.deepEqual(
    { launches, reads, observations },
    { launches: 1, reads: 1, observations: 2 }
  )
  assert.deepEqual(result, {
    startup: receiptSample.startup,
    appPid: 3668,
    tabHome: 'present',
    signature: null,
    pass: true,
  })
})

test('timeout fails unless the readiness reader reports the exact present value', async () => {
  const readings = [
    ['absent', 'absent'],
    ['unavailable', 'unavailable'],
    [undefined, 'unavailable'],
    [true, 'unavailable'],
    ['true', 'unavailable'],
    [{ result: 'present' }, 'unavailable'],
  ]
  for (const [reading, expected] of readings) {
    const { result, observations } = await inspectAfterTimeout(
      timeout,
      timeout,
      () => reading
    )
    assert.equal(observations, 2)
    assert.equal(result.tabHome, expected)
    assert.equal(result.pass, false)
    assert.equal(result.startup.launch.status, 'timeout')
  }
})

test('an actual launch error cannot use the timeout readiness path', async () => {
  const { result, observations } = await inspectAfterTimeout(
    timeout,
    timeout,
    () => assert.fail('readiness must not be checked after a launch error'),
    () => {
      throw new Error(privateDetail)
    }
  )
  assert.equal(observations, 1)
  assert.equal(result.tabHome, undefined)
  assert.equal(result.pass, false)
})

test('a thrown readiness read is unavailable and still takes the closing observation', async () => {
  const { result, observations } = await inspectAfterTimeout(timeout, timeout, () => {
    throw new Error(privateDetail)
  })
  assert.equal(observations, 2)
  assert.equal(result.tabHome, 'unavailable')
  assert.equal(result.pass, false)
  assert.doesNotMatch(JSON.stringify(result), /private-secret/)
})

test('discards the marker when the PID, focus, or exit history changes and retains a new exit', async () => {
  const exit = { pid, reason: 4 }
  for (const after of [
    { ...timeout, appPid: pid + 1 },
    { ...timeout, startup: { ...timeout.startup, focusedActivity: 'launcher' } },
    {
      ...timeout,
      startup: { ...timeout.startup, launch: { status: 'timeout', activity: 'other' } },
    },
    { ...timeout, exitHistoryAvailable: false },
    { ...timeout, startup: { ...timeout.startup, exit } },
  ]) {
    const { result, observations } = await inspectAfterTimeout(
      timeout,
      after,
      () => 'present'
    )
    assert.equal(observations, 2)
    assert.equal(result.tabHome, 'unavailable')
    assert.equal(result.pass, false)
    assert.deepEqual(result.startup.exit, after.startup.exit)
    assert.deepEqual(result.signature, after.startup.exit ? signature : null)
  }
})

test('skips the readiness read without a focused live app and a known clear exit history', async () => {
  for (const before of [
    { ...timeout, appPid: null },
    { ...timeout, startup: { ...timeout.startup, focusedActivity: 'other' } },
    { ...timeout, exitHistoryAvailable: false },
    { ...timeout, startup: { ...timeout.startup, exit: { pid, reason: 4 } } },
    { ...timeout, startup: { ...timeout.startup, launch: { status: 'ok' } } },
    {
      ...timeout,
      startup: { ...timeout.startup, launch: { status: 'timeout', activity: 'other' } },
    },
    {
      ...timeout,
      startup: {
        ...timeout.startup,
        launch: { status: 'command_failed', activity: 'expected' },
      },
    },
  ]) {
    const { result, observations } = await inspectAfterTimeout(before, before, () => {
      assert.fail('unexpected readiness check')
    })
    assert.equal(observations, 1)
    assert.equal(result.tabHome, undefined)
  }
})

test('reads one bounded active-window dump and recognizes only the exact app marker', () => {
  const dump = (content) =>
    `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="0"><node package="${appId}">${content}</node></hierarchy>UI hierchary dumped to: /dev/tty\n`
  const cases = [
    ['present', dump(`<node package="${appId}" resource-id="tab-home" />`)],
    ['present', dump(`<node resource-id="${appId}:id/tab-home" package="${appId}" />`)],
    [
      'absent',
      dump(
        `<node package="com.example.other" resource-id="tab-home" /><node package="${appId}" resource-id="tab-home-shadow" text="tab-home" />`
      ),
    ],
    ['unavailable', dump(`<node package="${appId}" resource-id="tab-home">`)],
    [
      'unavailable',
      dump('<node package="com.example.other" resource-id="tab-home" />').replace(
        appId,
        'com.example.other'
      ),
    ],
    ['unavailable', 'ERROR: could not get idle state.'],
  ]
  for (const [expected, stdout] of cases) {
    let calls = 0
    const result = readStartupTabHome({
      adb: 'adb',
      device: 'emulator-5554',
      appId,
      spawn: (binary, args, options) => {
        calls++
        assert.equal(binary, 'adb')
        assert.deepEqual(args, [
          '-s',
          'emulator-5554',
          'shell',
          '-n',
          '-tt',
          'uiautomator',
          'dump',
          '/dev/tty',
        ])
        assert.deepEqual(options, {
          encoding: 'utf8',
          timeout: 12_000,
          maxBuffer: 512 * 1024,
          killSignal: 'SIGKILL',
        })
        return { status: 0, stdout }
      },
    })
    assert.equal(calls, 1)
    assert.equal(result, expected)
  }
  assert.equal(
    readStartupTabHome({
      adb: 'adb',
      device: 'emulator-5554',
      appId,
      spawn: () => ({
        error: new Error(privateDetail),
        status: null,
        stdout: dump(`<node package="${appId}" resource-id="tab-home" />`),
      }),
    }),
    'unavailable'
  )
})
