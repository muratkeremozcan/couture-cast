// Learning path Step 115: CI coverage gaps.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-115-ci-coverage-gaps
// Story 8.8 review M6: presenting an Android notification starts the app's VIEW intent, which
// brings it to the front, so the background tap case was really a foreground one. The runner now
// checks the resumed activity just before the OS tap. An unreadable dumpsys must never count as
// "something else is in front".
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, test } from 'node:test'
import {
  androidLifecycleHolds,
  resumedActivityPackage,
} from './story65-android-lifecycle.mjs'

const APP = 'com.couturecast.story65'
const LAUNCHER = 'com.google.android.apps.nexuslauncher'

// Trimmed `adb shell dumpsys activity activities` output, API 36 shape.
const dumpsys = (pkg) => `ACTIVITY MANAGER ACTIVITIES (dumpsys activity activities)
Display #0 (activities from top to bottom):
  * Task{4f2 #12 type=standard A=10213:${pkg} U=0 visible=true}
    mLastPausedActivity: ActivityRecord{9c1 u0 com.android.settings/.Settings t9}
  topResumedActivity=ActivityRecord{2b7 u0 ${pkg}/.MainActivity t12}
  ResumedActivity: ActivityRecord{2b7 u0 ${pkg}/.MainActivity t12}
`

describe('resumed activity package', () => {
  test('reads the top resumed package', () => {
    assert.equal(resumedActivityPackage(dumpsys(APP)), APP)
    assert.equal(resumedActivityPackage(dumpsys(LAUNCHER)), LAUNCHER)
  })

  test('reads the older mResumedActivity shape', () => {
    assert.equal(
      resumedActivityPackage(
        `  mResumedActivity: ActivityRecord{1a u0 ${APP}/expo.modules.devlauncher.MainActivity t3}`
      ),
      APP
    )
  })

  test('a paused activity is never read as resumed', () => {
    assert.equal(
      resumedActivityPackage(
        '    mLastPausedActivity: ActivityRecord{9c1 u0 com.android.settings/.Settings t9}'
      ),
      null
    )
  })

  test('empty or unreadable output is null', () => {
    for (const text of ['', undefined, null, 'error: no devices/emulators found']) {
      assert.equal(resumedActivityPackage(text), null, String(text))
    }
  })
})

describe('lifecycle before the tap', () => {
  const holds = (lifecycle, running, foreground) =>
    androidLifecycleHolds({ lifecycle, running, foreground, appId: APP })

  test('warm: running and in front', () => {
    assert.equal(holds('warm', true, APP), true)
    assert.equal(holds('warm', true, LAUNCHER), false)
    assert.equal(holds('warm', false, APP), false)
  })

  test('background: running with another app in front', () => {
    assert.equal(holds('background', true, LAUNCHER), true)
    assert.equal(
      holds('background', true, APP),
      false,
      'the VIEW intent brought it to front'
    )
    assert.equal(
      holds('background', false, LAUNCHER),
      false,
      'killed is cold, not background'
    )
  })

  test('background: an unreadable foreground is not proof the app is behind', () => {
    assert.equal(holds('background', true, null), false)
  })

  test('cold: not running', () => {
    assert.equal(holds('cold', false, LAUNCHER), true)
    assert.equal(holds('cold', true, LAUNCHER), false)
  })

  test('an unknown lifecycle is an error', () => {
    assert.throws(() => holds('paused', true, APP), /lifecycle/)
  })
})

describe('the runner checks the lifecycle before every Android tap', () => {
  const runner = readFileSync(
    new URL('../run-story65-native.mjs', import.meta.url),
    'utf8'
  )

  test('the tap path asserts the case lifecycle before the shade flow runs', () => {
    const check = runner.indexOf('await assertAndroidLifecycle(spec.lifecycle)')
    const flow = runner.indexOf("maestro('community-notification-tap.yaml'")
    assert.ok(check > 0, 'the tap asserts the lifecycle')
    assert.ok(flow > check, 'before the tap flow runs')
  })
})
