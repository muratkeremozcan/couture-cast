// Learning path Step 121: Expo SDK 57 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-121-expo-sdk-57-upgrade
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { describe, test } = require('node:test')
const plist = require('@expo/plist').default
const {
  assertCommand,
  createExpoPrebuildFixture,
  runExpoPrebuild,
} = require('./prebuild-test-helpers')

describe('Expo SDK 57 native generation', () => {
  test(
    'default prebuild replaces stale Android and iOS projects',
    { timeout: 90_000 },
    (t) => {
      const root = createExpoPrebuildFixture(t, { prefix: 'couture-sdk57-clean-' })
      const projectFiles = [
        'android/app/src/main/AndroidManifest.xml',
        'ios/CoutureCast.xcodeproj/project.pbxproj',
      ]
      const sentinels = ['android', 'ios'].map((platform) =>
        path.join(root, platform, 'sdk-57-stale-project.txt')
      )

      assertCommand(runExpoPrebuild(root, { platform: 'all' }), 'Initial Expo prebuild')
      for (const sentinel of sentinels) fs.writeFileSync(sentinel, 'stale native project')
      assertCommand(
        runExpoPrebuild(root, { platform: 'all' }),
        'Expo prebuild over existing projects'
      )

      for (const sentinel of sentinels) {
        assert.equal(
          fs.existsSync(sentinel),
          false,
          `Prebuild left ${path.relative(root, sentinel)}`
        )
      }
      for (const file of projectFiles) {
        assert.equal(
          fs.statSync(path.join(root, file), { throwIfNoEntry: false })?.isFile(),
          true,
          `Prebuild must regenerate ${file}`
        )
      }
    }
  )

  test(
    'generated iOS app starts React Native through the UIKit application scene',
    { timeout: 60_000 },
    (t) => {
      const root = createExpoPrebuildFixture(t, { prefix: 'couture-sdk57-scene-' })
      assertCommand(runExpoPrebuild(root), 'Expo iOS scene prebuild')

      const appRoot = path.join(root, 'ios', 'CoutureCast')
      const info = plist.parse(fs.readFileSync(path.join(appRoot, 'Info.plist'), 'utf8'))
      const scenes =
        info.UIApplicationSceneManifest?.UISceneConfigurations
          ?.UIWindowSceneSessionRoleApplication
      assert.deepEqual(
        scenes?.map((scene) => ({ ...scene })),
        [
          {
            UISceneConfigurationName: 'Default Configuration',
            UISceneDelegateClassName: 'EXExpoAppSceneDelegate',
          },
        ]
      )
      const appDelegate = fs.readFileSync(path.join(appRoot, 'AppDelegate.swift'), 'utf8')
      assert.match(
        appDelegate,
        /class AppDelegate: ExpoAppDelegate, ExpoReactNativeFactoryProvider/
      )
      assert.doesNotMatch(appDelegate, /factory\.startReactNative\(/)
    }
  )
})
