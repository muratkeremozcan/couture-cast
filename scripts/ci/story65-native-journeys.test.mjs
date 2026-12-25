// Learning path Step 115: CI coverage gaps.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-115-ci-coverage-gaps
// Learning path Step 119: Expo SDK 56 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-119-expo-sdk-56-upgrade
// Story 8.8 AC1: the pure parts of the CI journeys driver. The plan decides which notification
// cases a green run proved, the build environment decides which client CI builds (only the
// Story 6.5 client answers the notification fixture), and the runtime pick decides which iOS
// simulator the nightly job boots.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, test } from 'node:test'
import { parse } from 'yaml'
import { BOOT_TIMEOUT_MS } from './native-ios-startup-probe.mjs'
import {
  journeyPlan,
  newestIosRuntime,
  bootSimulator,
  settleSimulator,
  selectStory65Evidence,
  STORY65_CASE_LABEL,
  story65PublicBuildEnv,
  STORY65_APP_ID,
  TAP_CASES,
} from './story65-native-journeys.mjs'
import { isolatedNativeScheme } from '../lib/story68-native-build.mjs'

const commands = (plan) =>
  plan.map((step) => (Array.isArray(step) ? step.join(' ') : 'reinstall'))

describe('journey plan', () => {
  test('Android: open, prepare, sign in as the recipient, three permission answers, five taps, in that order', () => {
    assert.deepEqual(commands(journeyPlan('android')), [
      'open',
      'prepare',
      'signin --account recipient',
      'permission --case denied',
      'permission --case granted',
      'permission --case revoked',
      'tap --case warm',
      'tap --case background',
      'tap --case cold',
      'tap --case expired',
      'tap --case unavailable',
    ])
  })

  test('iOS: each permission answer starts from a fresh install and sign-in; then the five taps', () => {
    assert.deepEqual(commands(journeyPlan('ios')), [
      'prepare',
      'reinstall',
      'open',
      'signin --account recipient',
      'permission --case denied',
      'reinstall',
      'open',
      'signin --account recipient',
      'permission --case granted',
      'tap --case warm',
      'tap --case background',
      'tap --case cold',
      'tap --case expired',
      'tap --case unavailable',
    ])
  })

  test('the taps run after the last permission answer, which leaves notifications granted', () => {
    for (const platform of ['android', 'ios']) {
      const plan = commands(journeyPlan(platform))
      const lastPermission = plan.findLastIndex((step) => step.startsWith('permission'))
      const firstTap = plan.findIndex((step) => step.startsWith('tap'))
      assert.ok(firstTap > lastPermission, platform)
      // Android ends on revoked; each tap case grants POST_NOTIFICATIONS again before it
      // presents (run-story65-native.mjs tap). iOS ends on granted.
    }
  })

  test('every tap case the runner knows is planned once per platform', () => {
    assert.deepEqual(TAP_CASES, ['warm', 'background', 'cold', 'expired', 'unavailable'])
    for (const platform of ['android', 'ios']) {
      const taps = commands(journeyPlan(platform)).filter((step) =>
        step.startsWith('tap')
      )
      assert.deepEqual(
        taps,
        TAP_CASES.map((name) => `tap --case ${name}`)
      )
    }
  })

  test('an unknown platform is refused', () => {
    assert.throws(() => journeyPlan('windows'), /android or ios/)
    assert.throws(() => journeyPlan(undefined), /android or ios/)
  })
})

describe('Story 6.5 public build environment', () => {
  const story68 = {
    STORY68_NATIVE_TEST_BUILD: '1',
    EXPO_PUBLIC_API_BASE_URL: 'http://127.0.0.1:4088',
    EXPO_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:55421',
    EXPO_PUBLIC_SUPABASE_ANON_KEY: 'local-anon-key',
  }

  test('swaps the Story 6.8 switch for the Story 6.5 one and keeps the loopback origins', () => {
    const env = story65PublicBuildEnv(story68)
    assert.equal(env.STORY65_NATIVE_TEST_BUILD, '1')
    assert.equal('STORY68_NATIVE_TEST_BUILD' in env, false)
    assert.equal(env.EXPO_PUBLIC_API_BASE_URL, story68.EXPO_PUBLIC_API_BASE_URL)
    assert.equal(env.EXPO_PUBLIC_SUPABASE_ANON_KEY, story68.EXPO_PUBLIC_SUPABASE_ANON_KEY)
  })

  test('is idempotent: a second build-env run over its own output is the same environment', () => {
    const once = story65PublicBuildEnv(story68)
    assert.deepEqual(story65PublicBuildEnv(once), once)
  })

  test('selects the Story 6.5 Xcode scheme, and the Story 6.8 one otherwise', () => {
    assert.equal(
      isolatedNativeScheme(story65PublicBuildEnv(story68)),
      'CoutureCastStory65'
    )
    assert.equal(isolatedNativeScheme(story68), 'CoutureCastStory68')
    assert.equal(isolatedNativeScheme({}), 'CoutureCastStory68')
    assert.equal(
      isolatedNativeScheme({
        STORY68_NATIVE_TEST_BUILD: '1',
        STORY65_NATIVE_TEST_BUILD: '1',
      }),
      'CoutureCastStory68',
      'both switches set is the Story 6.8 build: the scheme never flips under a share-card lane'
    )
  })

  test('refuses an environment prepare.mjs did not write', () => {
    const { STORY68_NATIVE_TEST_BUILD, ...unprepared } = story68
    void STORY68_NATIVE_TEST_BUILD
    assert.throws(() => story65PublicBuildEnv(unprepared), /story65_build_env_source/)
  })

  for (const key of ['EXPO_PUBLIC_API_BASE_URL', 'EXPO_PUBLIC_SUPABASE_URL']) {
    test(`refuses a non-loopback ${key}`, () => {
      assert.throws(
        () => story65PublicBuildEnv({ ...story68, [key]: 'https://api.couturecast.app' }),
        new RegExp(key)
      )
    })
    test(`refuses a missing ${key}`, () => {
      const env = { ...story68 }
      delete env[key]
      assert.throws(() => story65PublicBuildEnv(env), new RegExp(key))
    })
  }

  test('refuses a missing anon key', () => {
    assert.throws(
      () => story65PublicBuildEnv({ ...story68, EXPO_PUBLIC_SUPABASE_ANON_KEY: '' }),
      /anon key/
    )
  })

  test('the application id is the isolated Story 6.5 one', () => {
    assert.equal(STORY65_APP_ID, 'com.couturecast.story65')
  })
})

describe('the simulator boot is bounded', () => {
  test('bootstatus has the first-boot budget and a boot past it fails by name', () => {
    const calls = []
    bootSimulator('device', (...call) => calls.push(call))
    assert.deepEqual(
      calls.map(([operation, , args]) => [operation, args.join(' ')]),
      [
        ['boot-device', 'simctl boot device'],
        ['bootstatus', 'simctl bootstatus device -b'],
      ]
    )
    assert.deepEqual(calls[1][3], { timeout: BOOT_TIMEOUT_MS })
  })
})

describe('a booted simulator settles before the first flow', () => {
  test('what can be quieted is stopped, then the host load is waited for', async () => {
    const order = []
    const record = await settleSimulator('device', {
      execute: () => undefined,
      quiet: (device) => {
        order.push(`quiet:${device}`)
        return { stopped: [], widgets: 0 }
      },
      settle: async () => {
        order.push('settle')
        return { outcome: 'settled' }
      },
    })
    assert.deepEqual(order, ['quiet:device', 'settle'])
    assert.equal(record.outcome, 'settled')
  })

  test('a failed quiet still waits for the load', async () => {
    const record = await settleSimulator('device', {
      quiet: () => {
        throw new Error('owned_simulator_manager_required')
      },
      settle: async () => ({ outcome: 'cap' }),
    })
    assert.equal(record.outcome, 'cap')
  })
})

describe('newest iOS runtime', () => {
  const runtime = (version, extra = {}) => ({
    identifier: `com.apple.CoreSimulator.SimRuntime.iOS-${version.replaceAll('.', '-')}`,
    version,
    isAvailable: true,
    supportedDeviceTypes: [
      { identifier: 'com.apple.CoreSimulator.SimDeviceType.iPhone-16-Pro' },
    ],
    ...extra,
  })

  test('compares versions numerically, not as strings', () => {
    assert.equal(
      newestIosRuntime({ runtimes: [runtime('26.10'), runtime('26.9'), runtime('9.3')] }),
      'com.apple.CoreSimulator.SimRuntime.iOS-26-10'
    )
    assert.equal(
      newestIosRuntime({
        runtimes: [runtime('26.1'), runtime('26.1.1'), runtime('18.5')],
      }),
      'com.apple.CoreSimulator.SimRuntime.iOS-26-1-1'
    )
  })

  test('a runtime of the same version for another device never stands in', () => {
    const duo = {
      ...runtime('27.2'),
      identifier: 'com.apple.CoreSimulator.SimRuntime.iOS-27-2-iPhone19-4',
      supportedDeviceTypes: [
        { identifier: 'com.apple.CoreSimulator.SimDeviceType.iPhone-Duo' },
      ],
    }
    for (const runtimes of [
      [runtime('27.0'), duo, runtime('27.2')],
      [runtime('27.2'), duo],
    ])
      assert.equal(
        newestIosRuntime({ runtimes }),
        'com.apple.CoreSimulator.SimRuntime.iOS-27-2'
      )
    assert.throws(() => newestIosRuntime({ runtimes: [duo] }), /ios_runtime_required/)
  })

  test('skips unavailable runtimes and other platforms', () => {
    assert.equal(
      newestIosRuntime({
        runtimes: [
          runtime('27.0', { isAvailable: false }),
          {
            identifier: 'com.apple.CoreSimulator.SimRuntime.watchOS-12-0',
            version: '30.0',
            isAvailable: true,
          },
          runtime('26.4'),
        ],
      }),
      'com.apple.CoreSimulator.SimRuntime.iOS-26-4'
    )
  })

  test('no available iOS runtime is a named error', () => {
    assert.throws(() => newestIosRuntime({ runtimes: [] }), /ios_runtime_required/)
    assert.throws(() => newestIosRuntime({}), /ios_runtime_required/)
  })
})

// Review L1: only the case results are published, and the job scans them against the owned
// runtime's secrets before the upload. Raw Maestro output, hierarchy dumps, identity state and
// the owned environment never leave the runner.
describe('journey evidence selection and scan', () => {
  const scanner = fileURLToPath(
    new URL('./native-ios-app-secret-scan.mjs', import.meta.url)
  )
  const SENTINEL = 'sentinel-service-role-9f8e7d6c5b4a3210'

  function fixture() {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'cc88-evidence-'))
    const source = path.join(dir, 'harness/native/android')
    mkdirSync(path.join(source, 'maestro-debug'), { recursive: true })
    for (const [name, body] of Object.entries({
      'tap-warm.json': '{"case":"warm"}',
      'tap-background.json': '{"case":"background"}',
      'permission-denied.json': '{"case":"denied"}',
      'state.json': `{"accounts":{"recipient":{"email":"r@example.com","token":"${SENTINEL}"}}}`,
      'hierarchy-tap-warm.json': '{"tree":[]}',
      'evidence.log': `otp 123456 ${SENTINEL}`,
      'maestro-debug/commands.json': `{"env":"${SENTINEL}"}`,
    }))
      writeFileSync(path.join(source, name), body)
    writeFileSync(
      path.join(dir, 'harness/owned-env.json'),
      JSON.stringify({ SUPABASE_SERVICE_ROLE_KEY: SENTINEL })
    )
    return { dir, source, out: path.join(dir, 'out'), harness: path.join(dir, 'harness') }
  }
  const scan = (out, harness) =>
    spawnSync(process.execPath, [scanner, out, harness], { encoding: 'utf8' })

  test('publishes only case results plus a summary of what was expected and published', () => {
    const { dir, source, out } = fixture()
    try {
      const summary = selectStory65Evidence(source, out, 'android')
      assert.deepEqual(readdirSync(out).sort(), [
        'permission-denied.json',
        'story65-journeys.json',
        'tap-background.json',
        'tap-warm.json',
      ])
      assert.deepEqual(summary.published, [
        'permission-denied.json',
        'tap-background.json',
        'tap-warm.json',
      ])
      assert.deepEqual(summary.expected, [
        'permission denied',
        'permission granted',
        'permission revoked',
        'tap warm',
        'tap background',
        'tap cold',
        'tap expired',
        'tap unavailable',
      ])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  // Story 6.15c (learning path Step 119): a cold tap's launch log is published so the dev
  // launcher's decision can be read; logs of flows outside the case labels stay private.
  test('publishes each tap case launch log and no other log', () => {
    const { dir, source, out } = fixture()
    try {
      writeFileSync(
        path.join(source, 'logcat-cold-en-US.txt'),
        'ActivityTaskManager: START\n'
      )
      writeFileSync(
        path.join(source, 'logcat-signin-recipient.txt'),
        `token ${SENTINEL}\n`
      )
      writeFileSync(path.join(source, 'logcat-cold-en-US.log'), 'not a launch log\n')
      const summary = selectStory65Evidence(source, out, 'android')
      assert.deepEqual(summary.launchLogs, ['logcat-cold-en-US.txt'])
      assert.ok(readdirSync(out).includes('logcat-cold-en-US.txt'))
      assert.ok(!readdirSync(out).includes('logcat-signin-recipient.txt'))
      assert.ok(!readdirSync(out).includes('logcat-cold-en-US.log'))
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test('a failed plain open publishes its launch log, never its Maestro output', () => {
    const { dir, source, out } = fixture()
    try {
      writeFileSync(
        path.join(source, 'logcat-open-1796245722141.txt'),
        'DevLauncher: x\n'
      )
      writeFileSync(path.join(source, 'logcat-open-dev-client-1796245612902.txt'), 'x\n')
      writeFileSync(path.join(source, 'logcat-open-recipient-1796245722141.txt'), 'x\n')
      writeFileSync(path.join(source, 'logcat-signin-request-recipient.txt'), 'x\n')
      // CodeRabbit (PR 350): the case label keeps its end anchor.
      writeFileSync(path.join(source, 'logcat-cold-en-US.backup.txt'), 'x\n')
      writeFileSync(path.join(source, 'logcat-open-1796245722141.old.txt'), 'x\n')
      const summary = selectStory65Evidence(source, out, 'android')
      assert.deepEqual(summary.launchLogs, [
        'logcat-open-1796245722141.txt',
        'logcat-open-dev-client-1796245612902.txt',
      ])
      assert.doesNotMatch('open-1796245722141', STORY65_CASE_LABEL)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test('a launch log carrying an owned secret fails the scan, without printing it', () => {
    const { dir, source, out, harness } = fixture()
    try {
      writeFileSync(path.join(source, 'logcat-cold-en-US.txt'), `leak ${SENTINEL}\n`)
      selectStory65Evidence(source, out, 'android')
      const result = scan(out, harness)
      assert.notEqual(result.status, 0)
      assert.ok(
        !`${result.stdout}${result.stderr}`.includes(SENTINEL),
        'values never printed'
      )
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test('a run that produced nothing still writes the summary, so the scan never sees an empty folder', () => {
    const { dir, out } = fixture()
    try {
      const summary = selectStory65Evidence(path.join(dir, 'missing'), out, 'ios')
      assert.deepEqual(summary.published, [])
      assert.deepEqual(readdirSync(out), ['story65-journeys.json'])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test('the selected evidence passes the secret scan', () => {
    const { dir, source, out, harness } = fixture()
    try {
      selectStory65Evidence(source, out, 'android')
      const result = scan(out, harness)
      assert.equal(result.status, 0, result.stderr)
      assert.ok(
        !`${result.stdout}${result.stderr}`.includes(SENTINEL),
        'values never printed'
      )
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test('a case result carrying an owned secret fails the scan, without printing it', () => {
    const { dir, source, out, harness } = fixture()
    try {
      writeFileSync(path.join(source, 'tap-cold.json'), `{"leak":"${SENTINEL}"}`)
      selectStory65Evidence(source, out, 'android')
      const result = scan(out, harness)
      assert.notEqual(result.status, 0)
      assert.ok(
        !`${result.stdout}${result.stderr}`.includes(SENTINEL),
        'values never printed'
      )
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test('both workflows select, scan, then upload only the selection', () => {
    const android = parse(
      readFileSync(
        fileURLToPath(
          new URL('../../.github/workflows/story65-acceptance.yml', import.meta.url)
        ),
        'utf8'
      )
    ).jobs['android-notifications'].steps
    const select = android.findIndex((s) =>
      /story65-native-journeys\.mjs evidence/.test(s.run ?? '')
    )
    const upload = android.findIndex(
      (s) =>
        /upload-artifact/.test(s.uses ?? '') &&
        /story65-evidence/.test(s.with?.path ?? '')
    )
    assert.ok(select >= 0 && upload > select)
    assert.match(
      android[select].run,
      /native-ios-app-secret-scan\.mjs "\$RUNNER_TEMP\/story65-evidence"/
    )
    for (const step of android.filter((s) => /upload-artifact/.test(s.uses ?? ''))) {
      assert.doesNotMatch(
        String(step.with?.path),
        /native\/android|start\.log|runtime\/?$/,
        step.name
      )
    }
  })
})

// Story 8.8 CI run: the expired tap failed with no Maestro output published, so nothing said
// why. The case flows (no secret reaches them) now publish their log and output; the sign-in,
// session and open flows never do.
describe('case flow Maestro output', () => {
  function tree() {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'cc88-maestro-out-'))
    const source = path.join(dir, 'native/android')
    const write = (rel, body) => {
      mkdirSync(path.dirname(path.join(source, rel)), { recursive: true })
      writeFileSync(path.join(source, rel), body)
    }
    for (const label of [
      'expired-en-US',
      'ready-expired-en-US',
      'locale-expired-en-US',
      'permission-denied-en-US',
      'signin-request-recipient',
      'signin-verify-recipient',
      'session-restore-en-US',
      'open-dev-client-1764658000000',
      'open-recipient-1764658000000',
    ]) {
      write(`maestro-${label}.log`, `log ${label}`)
      write(`maestro/${label}/screenshot.png`, 'png')
    }
    return { dir, source, out: path.join(dir, 'out') }
  }

  test('publishes case flow logs and outputs, never sign-in, session or open ones', () => {
    const { dir, source, out } = tree()
    try {
      const summary = selectStory65Evidence(source, out, 'android')
      const cases = [
        'expired-en-US',
        'locale-expired-en-US',
        'permission-denied-en-US',
        'ready-expired-en-US',
      ]
      assert.deepEqual(
        summary.maestroLogs,
        cases.map((label) => `maestro-${label}.log`)
      )
      assert.deepEqual(summary.maestroOutputs, cases)
      assert.deepEqual(readdirSync(path.join(out, 'maestro')).sort(), cases)
      for (const name of readdirSync(out)) {
        assert.doesNotMatch(name, /signin|session|open-/, name)
      }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test('publishes the closed summary of a failed open and the API requests of a tap', () => {
    const { dir, source, out } = tree()
    try {
      writeFileSync(path.join(source, 'failed-open.json'), '{"screen":null}')
      writeFileSync(path.join(source, 'api-requests-background-en-US.json'), '{}')
      writeFileSync(path.join(source, 'api-requests.log'), 'private')
      selectStory65Evidence(source, out, 'ios')
      assert.ok(readdirSync(out).includes('failed-open.json'))
      assert.ok(readdirSync(out).includes('api-requests-background-en-US.json'))
      assert.ok(!readdirSync(out).includes('api-requests.log'))
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  // ios-native 46848384939: the second sign-in failed in signin-verify.yaml and its private
  // output said nothing. Only the closed trace (scripts/lib/maestro-closed-trace.mjs) of a
  // failed private flow joins the case files; its raw log and output still never do.
  test('publishes the closed trace of a failed private flow, never its log or output', () => {
    const { dir, source, out } = tree()
    try {
      writeFileSync(path.join(source, 'failed-private-flow.json'), '{"failed":[]}')
      selectStory65Evidence(source, out, 'android')
      assert.ok(readdirSync(out).includes('failed-private-flow.json'))
      for (const name of readdirSync(out))
        assert.doesNotMatch(name, /signin|session|open-/)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  // Story CC-8.15: ios-native 46929113975 lost prepare to a 503 signup finish; the retry record
  // (account label and statuses only) is published so a later run shows how often it happens.
  test('publishes the signup retry record and nothing else from the account state', () => {
    const { dir, source, out } = tree()
    try {
      writeFileSync(
        path.join(source, 'signup-retries.json'),
        '[{"label":"recipient","statuses":[503,201],"pauseMs":3000}]'
      )
      writeFileSync(path.join(source, 'signed-in-member.json'), '{"email":"x"}')
      writeFileSync(path.join(source, 'state.json'), '{}')
      selectStory65Evidence(source, out, 'android')
      const published = readdirSync(out)
      assert.ok(published.includes('signup-retries.json'))
      assert.ok(!published.includes('signed-in-member.json'))
      assert.ok(!published.includes('state.json'))
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test('a published case log that carries an owned secret fails the scan', () => {
    const SECRET = 'sentinel-auth-admin-1a2b3c4d5e6f7a8b'
    const { dir, source, out } = tree()
    try {
      writeFileSync(path.join(source, 'maestro-expired-en-US.log'), `env ${SECRET}`)
      const harness = path.join(dir, 'harness')
      mkdirSync(harness)
      writeFileSync(
        path.join(harness, 'owned-env.json'),
        JSON.stringify({ SUPABASE_SERVICE_ROLE_KEY: SECRET })
      )
      selectStory65Evidence(source, out, 'android')
      const result = spawnSync(
        process.execPath,
        [
          fileURLToPath(new URL('./native-ios-app-secret-scan.mjs', import.meta.url)),
          out,
          harness,
        ],
        { encoding: 'utf8' }
      )
      assert.notEqual(result.status, 0)
      assert.ok(!`${result.stdout}${result.stderr}`.includes(SECRET))
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('expired notification fixture', () => {
  test('is expired by a day on the host clock, and the device clock offset is recorded', () => {
    const runner = readFileSync(
      fileURLToPath(new URL('../run-story65-native.mjs', import.meta.url)),
      'utf8'
    )
    assert.match(runner, /expired \? -DAY_MS : DAY_MS/)
    assert.match(runner, /const DAY_MS = 24 \* 60 \* 60 \* 1000/)
    assert.match(runner, /log\('presented', \{[\s\S]*?clockOffsetMs,/)
  })
})
