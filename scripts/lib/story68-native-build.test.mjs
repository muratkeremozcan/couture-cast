import assert from 'node:assert/strict'
import fs from 'node:fs'
import { describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  IOS_APP_NAME,
  IOS_DERIVED_DATA,
  IOS_POD_INSTALL,
  MOBILE_DIRECTORY,
  buildSelection,
  hostNativeArch,
  nativeBuildCommand,
  nativeBuildEnv,
  nativeProjectDirectory,
  nativeDevClientPath,
  prebuildArgs,
  prebuildEnv,
  commandOutputTail,
  POD_INSTALL_RETRY_DELAYS_MS,
  runPodInstallWithRetry,
} from './story68-native-build.mjs'

describe('Story 6.8 native build commands', () => {
  test('the host architecture names the iOS arch and the Android ABI the device runs', () => {
    assert.equal(hostNativeArch('ios', 'arm64'), 'arm64')
    assert.equal(hostNativeArch('ios', 'x64'), 'x86_64')
    assert.equal(hostNativeArch('android', 'arm64'), 'arm64-v8a')
    assert.equal(hostNativeArch('android', 'x64'), 'x86_64')
  })

  test('prebuild generates one platform without installing, and cleans only on request', () => {
    assert.deepEqual(prebuildArgs('ios'), [
      'prebuild',
      '--platform',
      'ios',
      '--no-install',
    ])
    assert.deepEqual(prebuildArgs('android', { clean: true }), [
      'prebuild',
      '--clean',
      '--platform',
      'android',
      '--no-install',
    ])
  })

  test('iOS builds the simulator client ad hoc signed into the pinned derived data', () => {
    const { binary, args } = nativeBuildCommand({ platform: 'ios', arch: 'arm64' })
    assert.equal(binary, 'xcodebuild')
    const value = (flag) => args[args.indexOf(flag) + 1]
    assert.equal(value('-workspace'), 'CoutureCastStory68.xcworkspace')
    assert.equal(value('-configuration'), 'Debug')
    assert.equal(value('-destination'), 'generic/platform=iOS Simulator')
    assert.equal(value('-derivedDataPath'), IOS_DERIVED_DATA)
    assert.ok(args.includes('ARCHS=arm64'))
    assert.ok(args.includes('ONLY_ACTIVE_ARCH=YES'))
    assert.ok(args.includes('CODE_SIGNING_REQUIRED=NO'))
    assert.equal(args.at(-1), 'build')
  })

  // PR 256 dispatch 44523804534 matrix-2 and run 44117971285 controls: the Android build failed
  // within 25 s with no failed task and no named cause, the shape of a dependency or plugin
  // resolution failure, and this build ran Gradle with no retry. It now runs through the shared
  // resolution retry, which reruns only a transient download failure or an artifact miss.
  test('Android assembles the configuration through the resolution retry, with the Worklets staging and the device ABI', () => {
    const { binary, args } = nativeBuildCommand({
      platform: 'android',
      configuration: 'Release',
      arch: 'x86_64',
      workletsArgs: ['--init-script', '/owned/worklets.gradle'],
    })
    assert.equal(binary, process.execPath)
    assert.deepEqual(args, [
      fileURLToPath(new URL('../ci/gradle-resolution-retry.mjs', import.meta.url)),
      '--',
      './gradlew',
      'assembleRelease',
      '--init-script',
      '/owned/worklets.gradle',
      '--no-daemon',
      '--max-workers=2',
      '-PreactNativeArchitectures=x86_64',
    ])
    assert.equal(fs.existsSync(args[0]), true)
  })

  test('refuses an unknown configuration or platform', () => {
    assert.throws(
      () => nativeBuildCommand({ platform: 'ios', configuration: 'Profile' }),
      /build_configuration_required/
    )
    assert.throws(() => nativeBuildCommand({ platform: 'web' }), /platform_required/)
    assert.throws(() => nativeDevClientPath('web'), /platform_required/)
  })

  test('the Debug client is where the lanes install it from', () => {
    assert.equal(
      nativeDevClientPath('ios'),
      `/tmp/cc68-ios-build/Build/Products/Debug-iphonesimulator/${IOS_APP_NAME}`
    )
    assert.equal(
      nativeDevClientPath('android', '/repo'),
      '/repo/apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk'
    )
  })

  test('iOS prebuild installs the pods, and the build env layers host, public build env and SDK', () => {
    assert.deepEqual(
      { ...IOS_POD_INSTALL, args: [...IOS_POD_INSTALL.args] },
      {
        binary: 'pod',
        args: ['install'],
      }
    )
    assert.deepEqual(
      nativeBuildEnv({ PATH: '/bin', TEST_ENV: 'host' }, { TEST_ENV: 'local' }, '/sdk'),
      { PATH: '/bin', TEST_ENV: 'local', ANDROID_HOME: '/sdk' }
    )
    assert.equal(
      nativeBuildEnv({ ANDROID_HOME: '/host-sdk' }, {}, '/sdk').ANDROID_HOME,
      '/host-sdk'
    )
  })

  test('prebuild runs in the app with the public build env over the host env', () => {
    assert.equal(MOBILE_DIRECTORY, 'apps/mobile')
    assert.equal(nativeProjectDirectory('ios'), 'apps/mobile/ios')
    assert.equal(nativeProjectDirectory('android'), 'apps/mobile/android')
    assert.throws(() => nativeProjectDirectory('web'), /platform_required/)
    assert.deepEqual(prebuildEnv({ A: 'host', B: 'host' }, { B: 'build' }), {
      A: 'host',
      B: 'build',
    })
  })

  test('a build is Debug for the host architecture unless the harness names others', () => {
    assert.deepEqual(buildSelection({ platform: 'android', hostArch: 'x64' }), {
      configuration: 'Debug',
      arch: 'x86_64',
    })
    assert.deepEqual(
      buildSelection({
        platform: 'ios',
        configuration: 'Release',
        arch: 'x86_64',
        hostArch: 'arm64',
      }),
      { configuration: 'Release', arch: 'x86_64' }
    )
    assert.throws(
      () => buildSelection({ platform: 'ios', configuration: 'Profile' }),
      /build_configuration_required/
    )
  })
})

// Learning path Step 115: CI coverage gaps.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-115-ci-coverage-gaps
// Story 8.8: ios-story65 (run 46827958278) failed its prebuild when a pod tarball download was
// cut 37% in, with only curl's progress in the error, while ios-build installed the same Pods in
// the same run. A cut download is retried; anything else fails at once, with stdout in the error.
describe('pod install retry', () => {
  const CUT = [
    '[!] Error installing hermes-engine',
    'curl: (18) transfer closed with 19284732 bytes remaining to read',
  ].join('\n')
  const attempts = (outcomes) => {
    const calls = []
    return {
      calls,
      run: () => {
        calls.push(calls.length + 1)
        return outcomes.shift()
      },
    }
  }

  test('a cut download is retried after each wait until it passes', () => {
    const { calls, run } = attempts([
      { status: 1, stdout: CUT, stderr: '  % Total    % Received' },
      {
        status: 1,
        stdout: 'curl: (56) Recv failure: Connection reset by peer',
        stderr: '',
      },
      { status: 0, stdout: 'Pod installation complete!', stderr: '' },
    ])
    const waits = []
    const logs = []
    const result = runPodInstallWithRetry(run, {
      wait: (ms) => waits.push(ms),
      log: (message) => logs.push(message),
    })
    assert.equal(result.status, 0)
    assert.equal(calls.length, 3)
    assert.deepEqual(waits, [...POD_INSTALL_RETRY_DELAYS_MS])
    assert.equal(logs.length, 2)
    assert.match(
      logs[0],
      /^pod install attempt 1\/3 hit a transient download error; retrying in 20 s\.$/
    )
  })

  test('a transient failure that outlasts the attempts throws with the CocoaPods reason', () => {
    const { calls, run } = attempts([
      { status: 1, stdout: CUT, stderr: '' },
      { status: 1, stdout: CUT, stderr: '' },
      { status: 1, stdout: CUT, stderr: '  % Total' },
    ])
    assert.throws(
      () => runPodInstallWithRetry(run, { wait: () => undefined }),
      (error) => {
        assert.match(
          error.message,
          /^owned_command_failed:pod:1:transient download error after 3 attempts: /
        )
        assert.match(error.message, /\[!\] Error installing hermes-engine/)
        return true
      }
    )
    assert.equal(calls.length, 3)
  })

  for (const [name, stdout] of [
    [
      'a Podfile error',
      '[!] Invalid `Podfile` file: syntax error, unexpected end-of-input.',
    ],
    [
      'a version conflict',
      '[!] CocoaPods could not find compatible versions for pod "React-Core"',
    ],
    ['a missing spec', '[!] Unable to find a specification for `ExpoModulesCore`'],
  ]) {
    test(`${name} fails at once, without a wait, its reason in the error`, () => {
      const { calls, run } = attempts([{ status: 1, stdout, stderr: '' }])
      assert.throws(
        () => runPodInstallWithRetry(run, { wait: () => assert.fail('no wait') }),
        (error) => error.message.startsWith('owned_command_failed:pod:1:[!]')
      )
      assert.equal(calls.length, 1)
    })
  }

  test('a killed pod install is never retried', () => {
    const { calls, run } = attempts([
      { status: null, signal: 'SIGKILL', stdout: CUT, stderr: '' },
    ])
    assert.throws(() =>
      runPodInstallWithRetry(run, { wait: () => assert.fail('no wait') })
    )
    assert.equal(calls.length, 1)
  })

  test('the error keeps the tail of stdout and stderr, bounded', () => {
    const tail = commandOutputTail({
      stdout: `${'x'.repeat(5000)}[!] reason`,
      stderr: 'curl progress',
    })
    assert.equal(tail.length, 1500)
    assert.match(tail, /\[!\] reason\ncurl progress$/)
  })

  test('the prebuild runs pod install through the retry', () => {
    const runner = fs.readFileSync(
      new URL('../run-story68-native.mjs', import.meta.url),
      'utf8'
    )
    assert.match(
      runner,
      /runPodInstallWithRetry\(\s*\(\) =>\s*spawnSync\(IOS_POD_INSTALL\.binary/
    )
    assert.doesNotMatch(runner, /run\(\s*IOS_POD_INSTALL\.binary/)
  })
})
