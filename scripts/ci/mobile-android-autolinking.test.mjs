// Learning path Step 55: Expo SDK 58 upgrade for live font-scale layout.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-55-expo-sdk-58-upgrade-for-live-font-scale-layout
//
// Story 6.15 P0-07 (TEA T3): the Android autolinking of apps/mobile's local modules. Expo
// autolinking finds an Android Package only by a file name ending Package.kt (or .java) that
// imports expo.modules.core.interfaces.Package, and a Module only through its
// expo-module.config.json. The Robolectric spec calls the migration listener directly, so a
// rename that unlinks the persisted task cleanup would leave it green. This spec reads the
// package list and module map the Android build compiles and requires both P0-07 modules in
// them. Step 111 (Story 6.15b): SDK 55 builds them in Gradle from `autolinking resolve`
// (scripts/lib/expo-android-autolinking.mjs).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { resolveAndroidLinkedClasses } from '../lib/expo-android-autolinking.mjs'

const mobile = fileURLToPath(new URL('../../apps/mobile/', import.meta.url))

test('the Android build links the P0-07 persisted task cleanup and the headless timers module', () => {
  const { packages, modules } = resolveAndroidLinkedClasses(mobile)
  assert.ok(
    packages.includes('expo.modules.taskmanagermigration.TaskManagerMigrationPackage'),
    packages.join(', ')
  )
  assert.ok(
    modules.includes('expo.modules.headlessjstimers.HeadlessJsTimersModule'),
    modules.join(', ')
  )
})
