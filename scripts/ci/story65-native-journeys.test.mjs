// Learning path Step 115: CI coverage gaps.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-115-ci-coverage-gaps
// Story 8.8 AC1: the pure parts of the CI journeys driver. The plan decides which notification
// cases a green run proved, the build environment decides which client CI builds (only the
// Story 6.5 client answers the notification fixture), and the runtime pick decides which iOS
// simulator the nightly job boots.
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  journeyPlan,
  newestIosRuntime,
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

describe('newest iOS runtime', () => {
  const runtime = (version, extra = {}) => ({
    identifier: `com.apple.CoreSimulator.SimRuntime.iOS-${version.replaceAll('.', '-')}`,
    version,
    isAvailable: true,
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
