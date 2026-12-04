import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  collectStartupEvidence,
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
