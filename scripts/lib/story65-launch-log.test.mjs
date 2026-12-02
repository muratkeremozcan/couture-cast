// Learning path Step 119: Expo SDK 56 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-119-expo-sdk-56-upgrade
//
// Story 6.15c review L1: the Story 6.5 launch log keeps launch-path tags only.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { launchLogLines } from './story65-launch-log.mjs'

const row = (level, tag, message) =>
  `12-02 20:03:01.123  1234  1250 ${level} ${tag}: ${message}`

test('keeps the dev launcher, activity manager, notifications and crash lines', () => {
  const kept = [
    row('I', 'DevLauncher', 'Loading app from http://127.0.0.1:8089'),
    row(
      'I',
      'ActivityTaskManager',
      'START u0 {act=expo.modules.notifications.OPEN_APP_ACTION}'
    ),
    row('W', 'ActivityManager', 'Process com.couturecast.story65 has died'),
    row('D', 'expo-notifications', 'Notification response received'),
    row('E', 'AndroidRuntime', 'FATAL EXCEPTION: main'),
  ]
  assert.deepEqual(launchLogLines(kept.join('\n')), kept)
})

test('drops app JavaScript lines whatever their message names', () => {
  const dropped = [
    row('I', 'ReactNativeJS', 'FATAL ReactHost ActivityManager token=eyJabc'),
    row('I', 'ReactNativeJS', 'member@example.com signed in'),
    row('I', 'chromium', 'DevLauncher ActivityTaskManager'),
    row('I', 'AndroidRuntime', 'VM exiting with result code 0'),
    'not a threadtime line ActivityTaskManager FATAL',
  ]
  assert.deepEqual(launchLogLines(dropped.join('\n')), [])
})

test('an empty or missing dump keeps nothing', () => {
  assert.deepEqual(launchLogLines(''), [])
  assert.deepEqual(launchLogLines(undefined), [])
})
