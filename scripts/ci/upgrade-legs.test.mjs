// Learning path Step 111: Expo SDK 55 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-111-expo-sdk-55-upgrade
//
// Story 6.15b review finding 7 (spec-6-15 D13 and D15): what each upgrade leg builds, where, under
// which env, and the journey each Test Store leg runs, without a device or a build.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, test } from 'node:test'
import { runPlan } from '../lib/ci-command-plan.mjs'
import {
  TEST_STORE_API,
  TEST_STORE_LEGS,
  buildCommand,
  headApk,
  journeyCommand,
  legOf,
  legPaths,
  runTestStoreLeg,
} from './android-test-store-legs.mjs'
import {
  ANDROID_APKS,
  IOS_HEAD_APP,
  OUTPUTS,
  BASE_INSTALL_ENV,
  baseCheckoutPlan,
  buildPlan,
  planInputs,
} from './upgrade-builds.mjs'

const repo = fileURLToPath(new URL('../..', import.meta.url)).replace(/\/$/, '')
const BASE = 'a'.repeat(40)
const HEAD = 'b'.repeat(40)
const inputs = planInputs({
  RUNNER_TEMP: '/runner/temp',
  UPGRADE_BASE_SHA: BASE,
  CC68_HARNESS_DIR: '_bmad-output/test-artifacts/story-6-8/runtime',
})
const line = ({ binary, args }) => [binary.split('/').at(-1), ...args].join(' ')

describe('the previous step', () => {
  test('is checked out beside this one with its own install and packages', () => {
    assert.deepEqual(
      baseCheckoutPlan({ sha: BASE, dir: inputs.baseDir }).map((item) => [
        line(item),
        item.cwd,
      ]),
      [
        [`git worktree add --detach /runner/temp/upgrade-base ${BASE}`, undefined],
        ['npm ci', '/runner/temp/upgrade-base'],
        ['npm run db:generate', '/runner/temp/upgrade-base'],
        ['npm run build:packages', '/runner/temp/upgrade-base'],
      ]
    )
  })
  // Run 46815846004: the base's npm ci ran onnxruntime-node's CUDA download (a 404) and failed.
  test('installs with the onnxruntime CUDA download skipped, as the shared install action does', () => {
    const install = baseCheckoutPlan({ sha: BASE, dir: inputs.baseDir }).find(
      (item) => line(item) === 'npm ci'
    )
    assert.deepEqual(install.env, { ONNXRUNTIME_NODE_INSTALL_CUDA: 'skip' })
    assert.equal(BASE_INSTALL_ENV, install.env)
    const action = fs.readFileSync(
      `${repo}/.github/actions/node-dependencies/action.yml`,
      'utf8'
    )
    assert.match(action, /^\s+ONNXRUNTIME_NODE_INSTALL_CUDA: skip$/m)
  })
  for (const [what, sha, dir] of [
    ['a branch name', 'main', '/runner/temp/upgrade-base'],
    ['no sha', undefined, '/runner/temp/upgrade-base'],
    ['a relative directory', BASE, 'upgrade-base'],
  ])
    test(`${what} is refused`, () => {
      assert.throws(
        () => baseCheckoutPlan({ sha, dir }),
        /upgrade_base_(sha|dir)_invalid/
      )
    })
})

describe('the D15 base build', () => {
  test("is the base's own debug build, kept outside its project", () => {
    const plan = buildPlan('test-store-base', inputs)
    assert.deepEqual(plan.map(line), [
      'npx expo prebuild --platform android --no-install',
      'bash scripts/ci/fetch-gradle-wrapper.sh apps/mobile/android',
      'node scripts/ci/worklets-staged-gradle.mjs --project apps/mobile/android --configuration Debug --abis x86_64 --evidence /runner/temp/upgrade/worklets -- :app:assembleDebug -PreactNativeArchitectures=x86_64 --console=plain',
      `cp -R /runner/temp/upgrade-base/${ANDROID_APKS.debug} /runner/temp/upgrade/base-app-debug.apk`,
    ])
    assert.equal(plan[0].cwd, '/runner/temp/upgrade-base/apps/mobile')
    assert.ok(plan.slice(1, 3).every((item) => item.cwd === '/runner/temp/upgrade-base'))
    assert.ok(plan.every((item) => !JSON.stringify(item).includes('REVENUECAT')))
  })
})

describe('the D13 Android builds', () => {
  const plan = buildPlan('android-d13', inputs)
  const candidate = buildPlan('android-candidate', inputs)
  test('builds the candidate Release independently of the base debug and Release plans', () => {
    const builds = [...plan, ...candidate].filter((item) => item.args.includes('build'))
    assert.deepEqual(
      builds.map((item) => [item.cwd === inputs.baseDir ? 'base' : 'head', item.args[5]]),
      [
        ['base', 'Debug'],
        ['base', 'Release'],
        ['head', 'Release'],
      ]
    )
    assert.deepEqual(
      plan.filter((item) => item.binary === 'cp').map((item) => item.args.at(-1)),
      Object.values(OUTPUTS['android-d13']).map((file) => `/runner/temp/upgrade/${file}`)
    )
  })
  test('every harness call reads the head runtime, and only Release takes the proof profile', () => {
    const calls = [...plan, ...candidate].filter(
      (entry) => entry.args[0] === 'scripts/run-story68-native.mjs'
    )
    for (const item of calls) {
      assert.equal(
        item.args.at(-1),
        path.join(repo, '_bmad-output/test-artifacts/story-6-8/runtime')
      )
      assert.equal(item.env.STORY68_NATIVE_TEST_BUILD, '1')
    }
    assert.deepEqual(
      calls.map((item) => [
        item.cwd === inputs.baseDir ? 'base' : 'head',
        item.args[1],
        item.env.CC68_RELEASE_PROOF_LOOPBACK === '1' &&
          item.env.EAS_BUILD_PROFILE === 'cc68-release-proof',
      ]),
      [
        ['base', 'prebuild', false],
        ['base', 'build', false],
        ['base', 'prebuild', true],
        ['base', 'build', true],
        ['head', 'prebuild', true],
        ['head', 'build', true],
      ]
    )
  })
  test('copies the base debug before clean Release prebuild and keeps a single candidate APK', () => {
    const order = plan.map(line)
    const keepBase = order.findIndex((text) => text.endsWith('base-story68-debug.apk'))
    const nextPrebuild = order.findLastIndex((text) => text.includes(' prebuild '))
    assert.ok(keepBase > 0 && keepBase < nextPrebuild)
    assert.deepEqual(
      candidate.filter((item) => item.binary === 'cp').map((item) => item.args.at(-1)),
      ['/runner/temp/upgrade/head-story68-release.apk']
    )
  })
  test('the plan needs the runtime', () => {
    assert.throws(
      () => buildPlan('android-d13', { ...inputs, harnessDir: undefined }),
      /upgrade_harnessDir_invalid/
    )
  })
})

describe('the D13 iOS builds', () => {
  test('build the base and head Release apps into their own derived data', () => {
    const plan = buildPlan('ios-d13', inputs)
    const candidate = buildPlan('ios-candidate', inputs)
    const builds = [...plan, ...candidate].filter((item) => item.args.includes('build'))
    assert.deepEqual(
      builds.map((item) => [
        item.cwd === inputs.baseDir ? 'base' : 'head',
        item.args.at(-3),
      ]),
      [
        ['base', '/runner/temp/upgrade-base/ios-derived'],
        ['head', '/tmp/cc68-ios-build'],
      ]
    )
    assert.equal(
      line(plan.find((item) => item.binary === 'cp')),
      'cp -R /runner/temp/upgrade-base/ios-derived/Build/Products/Release-iphonesimulator/CoutureCastStory68.app /runner/temp/upgrade/base-CoutureCastStory68.app'
    )
    assert.equal(
      IOS_HEAD_APP,
      '/tmp/cc68-ios-build/Build/Products/Release-iphonesimulator/CoutureCastStory68.app'
    )
  })
  test('an unknown plan is refused', () => {
    assert.throws(() => buildPlan('web', inputs), /upgrade_build_plan_unknown/)
  })
})

describe('the D12 control builds', () => {
  const control = planInputs(
    {
      RUNNER_TEMP: '/runner/temp',
      UPGRADE_BASE_SHA: BASE,
      CC68_HARNESS_DIR: '_bmad-output/test-artifacts/story-6-8/runtime',
    },
    { memoryControl: true }
  )
  test('use the pinned SDK 55 worktree and leave the retention predecessor independent', () => {
    assert.equal(control.sha, '6c19b0f1cb308d6d325d4b8b8dfed4801c60d0fc')
    assert.notEqual(control.sha, inputs.sha)
    assert.equal(control.baseDir, '/runner/temp/memory-control')
  })
  for (const planName of ['android-memory-control', 'ios-memory-control'])
    test(`${planName} builds only the control and copies the artifacts outside its worktree`, () => {
      const plan = buildPlan(planName, control)
      const builds = plan.filter((entry) => entry.args.includes('build'))
      assert.ok(builds.length)
      assert.ok(builds.every((entry) => entry.cwd === control.baseDir))
      assert.deepEqual(
        plan.filter((entry) => entry.binary === 'cp').map((entry) => entry.args.at(-1)),
        Object.values(OUTPUTS[planName]).map((file) => `/runner/temp/upgrade/${file}`)
      )
    })
})

describe('the D15 legs', () => {
  test('each leg is a build and a scenario; one pays on the previous step', () => {
    assert.deepEqual(Object.keys(TEST_STORE_LEGS), [
      'debug-purchase',
      'debug-restore',
      'minified-purchase',
      'minified-restore',
      'debug-upgrade',
    ])
    assert.deepEqual(
      Object.values(TEST_STORE_LEGS).filter((leg) => leg.overInstall),
      [{ build: 'debug', scenario: 'purchase', overInstall: true }]
    )
    assert.throws(() => legOf('release-purchase'), /test_store_leg_required/)
  })
  test('the minifiedDebuggable build stages Release libraries for x86_64', () => {
    assert.match(
      line(buildCommand('minified-purchase', '/w')),
      / --configuration Release --abis x86_64 --evidence \/w -- :app:assembleMinifiedDebuggable -PreactNativeArchitectures=x86_64 /
    )
    assert.match(line(buildCommand('debug-restore', '/w')), / :app:assembleDebug /)
    assert.ok(
      !/assembleRelease|bundleRelease/.test(line(buildCommand('minified-restore', '/w')))
    )
  })
  const paths = legPaths({ RUNNER_TEMP: '/runner/temp' })
  const options = { device: 'emulator-5554', ...paths, base: BASE, head: HEAD }
  test('a leg runs the local journey with the key file, never a key', () => {
    const text = line(journeyCommand('minified-restore', options))
    assert.equal(
      text,
      `node scripts/run-test-store-journey.mjs --platform android --device emulator-5554 --build minifiedDebuggable --server local --scenario restore --api-url ${TEST_STORE_API} --secrets-env /runner/temp/test-store.env --out /runner/temp/android-test-store/evidence --artifact ${headApk('minifiedDebuggable')}`
    )
  })
  test('the CI run entry point forwards the installed base checkout to the journey', () => {
    const env = {
      RUNNER_TEMP: '/runner/temp',
      TEST_STORE_LEG: 'debug-upgrade',
      UPGRADE_BASE_SHA: BASE,
      UPGRADE_HEAD_SHA: HEAD,
      PATH: '/usr/bin',
    }
    const status = runTestStoreLeg('run', {
      env,
      execute: (plan, options) => {
        assert.equal(options.cwd, repo)
        assert.equal(plan.length, 1)
        const { args } = plan[0]
        assert.equal(
          args[args.indexOf('--base-metro-root') + 1],
          '/runner/temp/upgrade-base'
        )
        assert.equal(args[args.indexOf('--build-sha') + 1], BASE)
        assert.equal(args[args.indexOf('--over-install-sha') + 1], HEAD)
        return 7
      },
    })
    assert.equal(status, 7)
  })
  test('the upgrade leg pays on the base build and installs the head over it', () => {
    assert.match(
      line(journeyCommand('debug-upgrade', options)),
      new RegExp(
        ` --artifact /runner/temp/upgrade/base-app-debug\\.apk --base-metro-root /runner/temp/upgrade-base --build-sha ${BASE} --over-install ${ANDROID_APKS.debug.replaceAll('.', '\\.')} --over-install-build debug --over-install-sha ${HEAD}$`
      )
    )
    assert.throws(
      () => journeyCommand('debug-upgrade', { ...options, baseDir: undefined }),
      /test_store_base_metro_root_required/
    )
    assert.throws(
      () => journeyCommand('debug-upgrade', { ...options, base: '' }),
      /test_store_upgrade_base_invalid/
    )
  })
})

describe('a plan runs in order', () => {
  test('in each command directory and env, stopping at the first failure', () => {
    const seen = []
    const spawn = (binary, args, options) => {
      seen.push([args[0], options.cwd, options.env.EXTRA])
      return { status: args[0] === 'two' ? 5 : 0 }
    }
    const plan = [
      { binary: 'x', args: ['one'], cwd: '/a', env: { EXTRA: '1' } },
      { binary: 'x', args: ['two'] },
      { binary: 'x', args: ['three'] },
    ]
    assert.equal(runPlan(plan, { cwd: '/root', env: {}, spawn }), 5)
    assert.deepEqual(seen, [
      ['one', '/a', '1'],
      ['two', '/root', undefined],
    ])
    assert.throws(
      () => runPlan(plan, { env: {}, spawn: () => ({ error: new Error('ENOENT') }) }),
      /ENOENT/
    )
    assert.equal(
      runPlan(plan, { env: {}, spawn: () => ({ status: null, signal: 'SIGKILL' }) }),
      1
    )
  })
})
