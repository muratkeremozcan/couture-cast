// Learning path Step 111: Expo SDK 55 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-111-expo-sdk-55-upgrade
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { androidAdbBinary } from './android-adb-binary.mjs'

const only =
  (...paths) =>
  (file) =>
    paths.includes(file)

test('a Linux runner gets the adb of its ANDROID_HOME', () => {
  assert.equal(
    androidAdbBinary({
      env: { HOME: '/home/runner', ANDROID_HOME: '/usr/local/lib/android/sdk' },
      exists: only('/usr/local/lib/android/sdk/platform-tools/adb'),
    }),
    '/usr/local/lib/android/sdk/platform-tools/adb'
  )
})

test('ANDROID_SDK_ROOT serves when ANDROID_HOME has no adb', () => {
  assert.equal(
    androidAdbBinary({
      env: { HOME: '/home/runner', ANDROID_HOME: '/missing', ANDROID_SDK_ROOT: '/sdk' },
      exists: only('/sdk/platform-tools/adb'),
    }),
    '/sdk/platform-tools/adb'
  )
})

test('a Mac without either keeps the Android Studio SDK under HOME', () => {
  assert.equal(
    androidAdbBinary({ env: { HOME: '/Users/dev' }, exists: () => false }),
    '/Users/dev/Library/Android/sdk/platform-tools/adb'
  )
})
