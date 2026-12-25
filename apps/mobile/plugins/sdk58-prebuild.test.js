// Learning path Step 122: Expo SDK 58 upgrade and live font-scale fix.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-122-expo-sdk-58-upgrade-and-live-font-scale-fix
const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const { describe, test } = require('node:test')
const plist = require('@expo/plist').default
const {
  assertCommand,
  createExpoPrebuildFixture,
  mobileRoot,
  runExpoPrebuild,
} = require('./prebuild-test-helpers')

describe('Expo SDK 58 native generation', () => {
  test(
    'default prebuild replaces stale Android and iOS projects',
    { timeout: 90_000 },
    (t) => {
      const root = createExpoPrebuildFixture(t, { prefix: 'couture-sdk58-clean-' })
      const projectFiles = [
        'android/app/src/main/AndroidManifest.xml',
        'ios/CoutureCast.xcodeproj/project.pbxproj',
      ]
      const sentinels = ['android', 'ios'].map((platform) =>
        path.join(root, platform, 'sdk-58-stale-project.txt')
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
      const properties = fs.readFileSync(
        path.join(root, 'android/gradle.properties'),
        'utf8'
      )
      assert.match(properties, /^android\.enableMinifyInReleaseBuilds=true$/m)
      const rules = fs.readFileSync(
        path.join(root, 'android/app/proguard-rules.pro'),
        'utf8'
      )
      assert.match(
        rules,
        /^-keep class \* extends androidx\.room\.RoomDatabase \{ <init>\(\); \}$/m
      )
      assert.match(
        rules,
        /^-keep class com\.facebook\.react\.modules\.systeminfo\.ReactNativeVersion \{ static void <clinit>\(\); \}$/m
      )
      // purchases-android 11 (react-native-purchases 11) dropped its blanket keep rule, so the app
      // carries it: no RevenueCat class or member may leave a minified build.
      assert.match(rules, /^-keep class com\.revenuecat\.\*\* \{ \*; \}$/m)
    }
  )

  test(
    'generated iOS app starts React Native through the UIKit application scene',
    { timeout: 60_000 },
    (t) => {
      const root = createExpoPrebuildFixture(t, { prefix: 'couture-sdk58-scene-' })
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
            UISceneDelegateClassName: '$(PRODUCT_MODULE_NAME).SceneDelegate',
          },
        ]
      )
      const appDelegate = fs.readFileSync(path.join(appRoot, 'AppDelegate.swift'), 'utf8')
      assert.match(
        appDelegate,
        /class AppDelegate: ExpoAppDelegate, ExpoReactNativeFactoryProvider/
      )
      assert.doesNotMatch(appDelegate, /factory\.startReactNative\(/)
      const sceneDelegate = fs.readFileSync(
        path.join(appRoot, 'SceneDelegate.swift'),
        'utf8'
      )
      assert.match(sceneDelegate, /class SceneDelegate: ExpoAppSceneDelegate/)
      const project = fs.readFileSync(
        path.join(root, 'ios/CoutureCast.xcodeproj/project.pbxproj'),
        'utf8'
      )
      assert.match(project, /SceneDelegate\.swift in Sources/)
    }
  )
})

test('Expo export selects preview by profile even when NODE_ENV is production', (t) => {
  const root = createExpoPrebuildFixture(t, { prefix: 'couture-sdk58-env-', entries: [] })
  const mobile = path.join(root, 'apps', 'mobile')
  fs.mkdirSync(mobile, { recursive: true })
  fs.mkdirSync(path.join(mobile, 'plugins'))
  fs.writeFileSync(
    path.join(mobile, 'plugins', 'with-story68-release-network.js'),
    'module.exports = (config) => config'
  )
  fs.writeFileSync(
    path.join(mobile, 'package.json'),
    '{"name":"fixture","version":"1.0.0"}'
  )
  fs.copyFileSync(
    path.join(mobileRoot, 'app.config.ts'),
    path.join(mobile, 'app.config.ts')
  )
  fs.writeFileSync(
    path.join(mobile, 'app.json'),
    '{"expo":{"name":"Fixture","slug":"fixture"}}'
  )
  fs.writeFileSync(
    path.join(root, '.env.prod'),
    'EXPO_PUBLIC_SUPABASE_URL=https://prod.example.test\n'
  )
  fs.writeFileSync(
    path.join(root, '.env.preview'),
    'EXPO_PUBLIC_SUPABASE_URL=https://preview.example.test\n'
  )
  const expoCli = require.resolve('expo/bin/cli')
  for (const [profile, endpoint] of [
    ['production', 'https://prod.example.test'],
    ['preview', 'https://preview.example.test'],
  ]) {
    const result = spawnSync(
      process.execPath,
      [expoCli, 'config', '--type', 'public', '--json'],
      {
        cwd: mobile,
        env: {
          NODE_ENV: 'production',
          EAS_BUILD_PROFILE: profile,
          EXPO_NO_DOTENV: '1',
          HOME: root,
        },
        encoding: 'utf8',
        timeout: 5_000,
      }
    )
    assertCommand(result, `Evaluate ${profile} Expo app config`)
    assert.equal(JSON.parse(result.stdout).extra.supabaseUrl, endpoint)
  }
})
