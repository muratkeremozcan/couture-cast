// Learning path Step 119: Expo SDK 56 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-119-expo-sdk-56-upgrade
//
// Story 6.15c review M2: a reading the tools failed to take is retried and, when it keeps failing,
// recorded as failed; only an absent process is recorded as a crash.
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { ATTEMPTS, readSample, readSamples } from './memory-sampler.mjs'

const APP = 'com.couturecast.story68'
const PSS = 'App Summary\n   TOTAL PSS:   307200   TOTAL RSS: 400000'
const LISTING = `PID\tStatus\tLabel\n4242\t0\tUIKitApplication:${APP}[1a2b][rb-legacy]`
const FOOTPRINT =
  'CoutureCastStory68 [4242]: 64-bit    Footprint: 314572800 B (16384 bytes per page)'

/** An exec that answers each call from `answers` in order, recording the calls. */
function scripted(...answers) {
  const calls = []
  const exec = (binary, args) => {
    calls.push([binary, ...args].join(' '))
    return answers.shift() ?? { status: 1, stdout: '' }
  }
  return { exec, calls }
}
const ok = (stdout) => ({ status: 0, stdout })
const fail = { status: 1, stdout: '' }
const timedOut = { status: null, stdout: '' }

describe('readSample on Android', () => {
  const context = { platform: 'android', device: 'emulator-5554', appId: APP, adb: 'adb' }

  test('reads the PSS in MB', () => {
    assert.deepEqual(readSample({ ...context, exec: scripted(ok(PSS)).exec }), {
      mb: 300,
    })
  })
  test('an absent process is null at once, with no retry', () => {
    const { exec, calls } = scripted(ok(`No process found for: ${APP}`))
    assert.deepEqual(readSample({ ...context, exec }), { mb: null })
    assert.equal(calls.length, 1)
  })
  test('a failed or timed-out dumpsys is retried, then read', () => {
    const { exec, calls } = scripted(fail, timedOut, ok(PSS))
    assert.deepEqual(readSample({ ...context, exec }), { mb: 300 })
    assert.equal(calls.length, 3)
  })
  test('a reading that keeps failing is failed, never null', () => {
    const { exec, calls } = scripted(fail, ok(''), timedOut)
    const result = readSample({ ...context, exec })
    assert.equal(result.failed, true)
    assert.equal(result.mb, undefined)
    assert.equal(calls.length, ATTEMPTS)
  })
})

describe('readSample on the iOS simulator', () => {
  const context = { platform: 'ios', device: 'SIM-UDID', appId: APP }

  test('reads the footprint of the listed app process', () => {
    const { exec, calls } = scripted(ok(LISTING), ok(FOOTPRINT))
    assert.deepEqual(readSample({ ...context, exec }), { mb: 300 })
    assert.equal(calls[1], 'footprint -f bytes 4242')
  })
  test('an app missing from the listing, or listed with no pid, is null', () => {
    assert.deepEqual(
      readSample({ ...context, exec: scripted(ok('PID\tStatus\tLabel')).exec }),
      {
        mb: null,
      }
    )
    assert.deepEqual(
      readSample({
        ...context,
        exec: scripted(ok(`-\t0\tUIKitApplication:${APP}[1a2b]`)).exec,
      }),
      { mb: null }
    )
  })
  test('a failed listing or footprint is retried, never read as a crash', () => {
    const { exec } = scripted(fail, ok(LISTING), fail, ok(LISTING), ok(FOOTPRINT))
    assert.deepEqual(readSample({ ...context, exec }), { mb: 300 })
    const failing = readSample({ ...context, exec: scripted(fail, fail, fail).exec })
    assert.equal(failing.failed, true)
  })
})

describe('readSamples', () => {
  test('phases each sample by the journey end, from the cold start, and skips earlier rows', () => {
    const text = [
      { at: 900, mb: 100 },
      { at: 1000, mb: 280 },
      { at: 5000, failed: true, error: 'dumpsys exited 1' },
      { at: 9000, mb: 250 },
    ]
      .map((row) => JSON.stringify(row))
      .join('\n')
    assert.deepEqual(readSamples(`${text}\n`, { startedAt: 1000, journeyEndAt: 5000 }), [
      { phase: 'journey', at: 0, mb: 280 },
      { phase: 'journey', at: 4000, mb: undefined },
      { phase: 'settle', at: 8000, mb: 250 },
    ])
  })
  test('a crash sample keeps its null', () => {
    assert.deepEqual(
      readSamples(JSON.stringify({ at: 10, mb: null }), {
        startedAt: 0,
        journeyEndAt: 5,
      }),
      [{ phase: 'settle', at: 10, mb: null }]
    )
  })
})
