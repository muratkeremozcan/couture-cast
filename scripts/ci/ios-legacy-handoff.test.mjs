// Learning path Step 122: Expo SDK 58 upgrade and live font-scale fix.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-122-expo-sdk-58-upgrade-and-live-font-scale-fix
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { parse } from 'yaml'
import { memoryBuildDigest } from '../lib/mobile-memory.mjs'
import { story68RuntimePublicBuildEnv } from '../lib/story68-public-build-env.mjs'
import { legacyCompilePlan } from './ios-legacy-build.mjs'
import {
  preflightInstalledRelease,
  preflightReleaseApps,
} from './ios-sdk27-environment.mjs'

const workflowDir = new URL('../../.github/workflows/', import.meta.url)
const root = fileURLToPath(new URL('../..', import.meta.url))
const artifactRoles = ['sdk54-direct', 'sdk55-control']
const artifactPath = '${{ runner.temp }}/ios-legacy/artifact/'
const attempt = '${{ github.run_attempt }}'
const uses = (action) => (step) => step.uses?.startsWith(`${action}@`)
const runs = (command) => (step) =>
  step.run
    ?.split('\n')
    .some((line) => !line.trim().startsWith('#') && line.includes(command))

function workflow(name) {
  return parse(fs.readFileSync(new URL(name, workflowDir), 'utf8'), { maxAliasCount: -1 })
}

function one(items, predicate, label) {
  const matched = items.filter(predicate)
  assert.equal(matched.length, 1, label)
  return matched[0]
}

function legacyWorkflow() {
  const native = workflow('ios-native-jobs.yml')
  const [producerId, producer] = one(
    Object.entries(native.jobs),
    ([, job]) => job.steps?.some(runs('scripts/ci/ios-legacy-build.mjs')),
    'one producer in the existing native workflow'
  )
  return { native, producerId, producer }
}

function requiresSuccess(step, prerequisite) {
  assert.ok(prerequisite?.id, `${step.id} prerequisite needs an ID`)
  assert.match(
    step.if ?? '',
    new RegExp(`steps\\.${prerequisite.id}\\.outcome\\s*==\\s*'success'`),
    `${step.id} requires successful ${prerequisite.id}`
  )
}

test('legacy producers have an isolated compile window and scoped upload in the existing cron', () => {
  const { native, producer, producerId } = legacyWorkflow()
  const cron = workflow('ios-native.yml')
  assert.ok(cron.on.schedule.length)
  const call = one(
    Object.values(cron.jobs),
    (job) => job.uses === './.github/workflows/ios-native-jobs.yml',
    'existing cron calls the same workflow'
  )
  assert.equal(call.with['latest-ios'], true)
  assert.equal(call.with.sha, '${{ github.sha }}')
  assert.deepEqual(producer.permissions ?? native.permissions, { contents: 'read' })
  assert.equal(producer['runs-on'], 'macos-26')
  assert.deepEqual([...producer.strategy.matrix.role].sort(), artifactRoles)
  assert.equal(producer.needs, undefined)
  assert.equal(producer.environment, undefined)
  assert.equal(producer.secrets, undefined)
  assert.equal(producer.services, undefined)
  assert.doesNotMatch(
    JSON.stringify(producer),
    /\bsecrets\s*(?:\.|\[)|secrets:\s*inherit/
  )
  const checkout = one(producer.steps, uses('actions/checkout'), 'pinned checkout')
  assert.equal(
    checkout.with['persist-credentials'],
    false,
    'keep checkout credentials out of pinned builds'
  )
  assert.equal(checkout.with.ref, '${{ inputs.sha }}')
  assert.equal(checkout.with['fetch-depth'], 0)
  const compile = one(producer.steps, runs('scripts/ci/ios-legacy-build.mjs'), 'compile')
  const upload = one(
    producer.steps,
    uses('actions/upload-artifact'),
    'one artifact upload'
  )
  const xcode = one(producer.steps, (step) => step.env?.XCODE, 'explicit Xcode selection')
  const fixture = one(
    producer.steps,
    runs('story68-public-build-env.mjs write'),
    'public fixture'
  )
  assert.match(xcode.env.XCODE, /^26\./)
  assert.equal(producer.env.CC68_PUBLIC_FIXTURE_ALIAS, '1')
  assert.ok(producer.steps.indexOf(xcode) < producer.steps.indexOf(fixture))
  assert.ok(producer.steps.indexOf(fixture) < producer.steps.indexOf(compile))
  assert.ok(producer.steps.indexOf(compile) < producer.steps.indexOf(upload))
  requiresSuccess(upload, compile)
  assert.equal(upload.with.name, `ios-legacy-\${{ matrix.role }}-${attempt}`)
  assert.deepEqual(
    upload.with.path
      .trim()
      .split(/\s*\n\s*/)
      .sort(),
    [artifactPath + 'app.tar', artifactPath + 'receipt.json']
  )
  assert.equal(upload.with['if-no-files-found'], 'error')
  assert.doesNotMatch(
    JSON.stringify(producer.steps),
    /\bsimctl\b|\bxcodebuild\s+-downloadPlatform\b/
  )
  assert.ok([native.jobs['ios-upgrade'].needs].flat().includes(producerId))
})

test('iOS 27 consumes the matching role from the newest attempt before either journey', () => {
  const { native, producerId } = legacyWorkflow()
  const consumer = native.jobs['ios-upgrade']
  assert.match(consumer['runs-on'], /\bxcode-27\b/)
  assert.match(consumer.if, /!cancelled\(\)/)
  assert.ok(
    consumer.if.includes(`needs.${producerId}.result == 'failure'`),
    'the available role remains testable if the other compile fails'
  )
  assert.equal(consumer.env.CC68_PUBLIC_FIXTURE_ALIAS, '1')
  const download = one(
    consumer.steps,
    uses('actions/download-artifact'),
    'same-run download'
  )
  const verify = one(
    consumer.steps,
    runs('ios-legacy-artifact.mjs verify'),
    'verified handoff'
  )
  const role = verify.env.LEGACY_ROLE
  assert.match(
    role,
    /matrix\.predecessor == 'sdk57' && 'sdk55-control' \|\| 'sdk54-direct'/
  )
  const newest = one(consumer.steps, runs('run-attempts.mjs newest'), 'newest attempt')
  assert.equal(download.with.pattern, `ios-legacy-${role}-*`)
  assert.deepEqual(Object.keys(download.with).sort(), ['path', 'pattern'])
  assert.equal(newest.env.LEGACY_ROLE, role)
  assert.ok(consumer.steps.indexOf(download) < consumer.steps.indexOf(newest))
  assert.ok(consumer.steps.indexOf(newest) < consumer.steps.indexOf(verify))
  assert.match(
    verify.run,
    /verify "\$LEGACY_ROLE" "\$input" "\$CC68_HARNESS_DIR\/public-build-env\.json"/
  )

  const step = (id) => one(consumer.steps, (item) => item.id === id, id)
  const candidate = step('candidate_build')
  const upgradeBoot = step('upgrade_boot')
  const upgradePreflight = step('upgrade_preflight')
  const upgrade = one(consumer.steps, runs('run-upgrade-journey.mjs'), 'upgrade journey')
  const memoryCandidate = step('memory_candidate_build')
  const memoryBoot = step('memory_boot')
  const memoryPreflight = step('memory_preflight')
  const memory = one(consumer.steps, runs('run-memory-journey.mjs'), 'memory journey')
  assert.ok(consumer.steps.indexOf(verify) < consumer.steps.indexOf(candidate))
  for (const boot of [upgradeBoot, memoryBoot]) {
    requiresSuccess(boot, verify)
  }
  requiresSuccess(upgradeBoot, candidate)
  requiresSuccess(memoryCandidate, verify)
  assert.match(memoryCandidate.run, /upgrade-builds\.mjs ios-memory-candidate\s*$/)
  requiresSuccess(memoryBoot, memoryCandidate)
  requiresSuccess(upgradePreflight, upgradeBoot)
  requiresSuccess(memoryPreflight, memoryBoot)
  requiresSuccess(upgrade, upgradePreflight)
  requiresSuccess(memory, memoryPreflight)
  assert.match(
    upgradePreflight.run,
    /preflight-installed "\$device" "\$RUNNER_TEMP\/upgrade\/base-CoutureCastStory68\.app"/
  )
  assert.match(
    upgradePreflight.run,
    /args\+=\("\$RUNNER_TEMP\/ios-upgrade\/ios-legacy-build-receipt\.json"\)/
  )
  const controlApp = '$RUNNER_TEMP/upgrade/control-CoutureCastStory68.app'
  const memoryApp =
    '$RUNNER_TEMP/upgrade/memory-ios-derived/Build/Products/Release-iphonesimulator/CoutureCastStory68.app'
  assert.ok(memoryBoot.run.includes(`--app "${controlApp}"`))
  assert.ok(
    memoryPreflight.run.includes(`preflight "$device" "${controlApp}" "${memoryApp}"`)
  )
  assert.ok(memory.run.includes(`--control "${controlApp}" --candidate "${memoryApp}"`))
  assert.doesNotMatch(upgrade.run, /memory-ios-derived/)
  assert.match(
    memoryPreflight.run,
    /"\$RUNNER_TEMP\/ios-memory\/ios-legacy-build-receipt\.json"/
  )
  for (const rows of [
    [verify, upgradeBoot, upgradePreflight, upgrade],
    [verify, memoryCandidate, memoryBoot, memoryPreflight, memory],
  ]) {
    const indices = rows.map((item) => consumer.steps.indexOf(item))
    assert.deepEqual(
      indices,
      [...indices].sort((a, b) => a - b)
    )
  }
})

const pins = {
  'sdk54-direct': [
    'e74ea08b13cf5d7fb00cf0a9b07eceb09ff8ac2b',
    'e9196a9bae42bbe97615d48c50c3b674b80f588f',
  ],
  'sdk55-control': [
    '6c19b0f1cb308d6d325d4b8b8dfed4801c60d0fc',
    '39322ebdc37d72fecf9ef31383a2deecdd8af816',
  ],
}
const candidateSha = 'd'.repeat(40)
const appName = 'CoutureCastStory68.app'
const appId = 'com.couturecast.story68'
const writer = 'scripts/lib/story68-public-build-env.mjs'
const artifact = 'scripts/ci/ios-legacy-artifact.mjs'

test('the compiler plan uses pinned sources and ad hoc simulator Release signing', () => {
  for (const role of artifactRoles) {
    const steps = legacyCompilePlan({
      role,
      worktree: '/runner-temp/pinned',
      output: '/runner-temp/artifact',
      fixture: '/runner-temp/public-build-env.json',
      publicBuildEnv: { STORY68_NATIVE_TEST_BUILD: '1' },
    })
    assert.equal(steps[0].args.at(-1), pins[role][0])
    const { args } = one(steps, ({ binary }) => binary === 'xcodebuild', role)
    assert.equal(args[args.indexOf('-configuration') + 1], 'Release')
    assert.equal(args[args.indexOf('-destination') + 1], 'generic/platform=iOS Simulator')
    assert.ok(args.includes('CODE_SIGN_IDENTITY=-'))
    assert.ok(args.includes('CODE_SIGNING_REQUIRED=NO'))
    assert.doesNotMatch(
      args.join(' '),
      /PROVISIONING_PROFILE|DEVELOPMENT_TEAM|allowProvisioning/
    )
  }
})

function installFakeCompilerTools(bin) {
  fs.mkdirSync(bin)
  const tools = {
    git: [
      '[ "$1" = -C ] || exit 97',
      'checkout=$2',
      'shift 2',
      'case "$*" in',
      '  "rev-parse HEAD")',
      '    if [ "$checkout" = "$TEST_LEGACY_CHECKOUT" ]; then',
      '      printf "%s" "$TEST_LEGACY_SHA"',
      '    else',
      '      printf "%s" "$TEST_CANDIDATE_HEAD"',
      '    fi ;;',
      '  "rev-parse HEAD^{tree}") printf "%s" "$TEST_LEGACY_TREE" ;;',
      '  "status --porcelain=v1 --untracked-files=normal") ;;',
      '  *) exit 97 ;;',
      'esac',
    ],
    plutil: ['[ "$1 $2 $3 $4" = "-convert json -o -" ] || exit 97', 'cat "$5"'],
    xcodebuild: [
      '[ "$*" = "-version" ] || exit 97',
      'printf "Xcode 26.6\nBuild version 17G80\n"',
    ],
    xcrun: [
      '[ "$*" = "--sdk iphonesimulator --show-sdk-version" ] || exit 97',
      'printf "26.5\n"',
    ],
    codesign: ['case "$1" in --verify|--display) ;; *) exit 97 ;; esac'],
  }
  for (const [name, body] of Object.entries(tools))
    fs.writeFileSync(path.join(bin, name), '#!/bin/sh\n' + body.join('\n') + '\n', {
      mode: 0o755,
    })
}

function json(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'))
}

function cli(env, args) {
  const result = spawnSync(process.execPath, args, {
    cwd: root,
    env,
    encoding: 'utf8',
    timeout: 15_000,
  })
  if (result.error) throw result.error
  return result
}

function passed(result) {
  assert.equal(result.status, 0, result.stderr)
}

function createBuild(t, role) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ios-legacy-handoff-'))
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }))
  const bin = path.join(tmp, 'compiler-tools')
  installFakeCompilerTools(bin)
  const checkout = path.join(tmp, 'pinned-checkout')
  const app = path.join(tmp, appName)
  const fixture = path.join(tmp, 'compiler-fixture')
  const out = path.join(tmp, 'published')
  const [sha, tree] = pins[role]
  const env = {
    PATH: [bin, path.dirname(process.execPath), process.env.PATH].join(path.delimiter),
    GITHUB_ACTIONS: 'true',
    GITHUB_EVENT_NAME: 'schedule',
    GITHUB_JOB: 'ios-legacy-build',
    RUNNER_ENVIRONMENT: 'github-hosted',
    RUNNER_OS: 'macOS',
    GITHUB_REPOSITORY: 'example/couture-cast',
    GITHUB_WORKFLOW_REF:
      'example/couture-cast/.github/workflows/ios-native.yml@refs/heads/main',
    GITHUB_SHA: candidateSha,
    GITHUB_RUN_ID: '412345',
    GITHUB_RUN_ATTEMPT: '3',
    CC68_PUBLIC_FIXTURE_ALIAS: '1',
    TEST_CANDIDATE_HEAD: candidateSha,
    TEST_LEGACY_CHECKOUT: checkout,
    TEST_LEGACY_SHA: sha,
    TEST_LEGACY_TREE: tree,
  }
  passed(cli(env, [writer, 'write', fixture]))
  const fixtureFile = path.join(fixture, 'public-build-env.json')
  const alias = json(fixtureFile).EXPO_PUBLIC_SUPABASE_ANON_KEY
  fs.mkdirSync(app)
  fs.mkdirSync(checkout)
  fs.writeFileSync(
    path.join(app, 'Info.plist'),
    JSON.stringify({
      CFBundleIdentifier: appId,
      CFBundleExecutable: 'CoutureCastStory68',
      DTPlatformName: 'iphonesimulator',
      DTSDKName: 'iphonesimulator26.5',
      DTXcodeBuild: '17G80',
    })
  )
  fs.writeFileSync(
    path.join(app, 'CoutureCastStory68'),
    'mock arm64 application ' + role,
    { mode: 0o755 }
  )
  fs.writeFileSync(path.join(app, 'main.jsbundle'), 'public fixture: ' + alias)
  const record = (override = {}) =>
    cli({ ...env, ...override }, [
      artifact,
      'record',
      role,
      checkout,
      app,
      fixtureFile,
      out,
    ])
  return { tmp, app, out, env, alias, fixtureFile, record }
}

function consumerFixture(env) {
  const harness = path.join(env.RUNNER_TEMP, 'consumer-fixture')
  fs.mkdirSync(harness, { recursive: true })
  const readout = cli(env, [
    writer,
    'write',
    path.join(env.RUNNER_TEMP, 'consumer-alias'),
  ])
  passed(readout)
  const consumerAlias = json(
    path.join(env.RUNNER_TEMP, 'consumer-alias', 'public-build-env.json')
  )
  const envFromGateway = {
    ...env,
    CC68_PUBLIC_FIXTURE_ADMITTED: consumerAlias.EXPO_PUBLIC_SUPABASE_ANON_KEY,
  }
  const runtime = story68RuntimePublicBuildEnv(
    envFromGateway,
    'synthetic-consumer-only-anon'
  )
  const file = path.join(harness, 'public-build-env.json')
  fs.writeFileSync(file, JSON.stringify(runtime, null, 2) + '\n')
  return harness
}

function consumer(build, name, context = {}) {
  const temp = path.join(build.tmp, name)
  const download = path.join(temp, 'ios-legacy-import')
  fs.mkdirSync(download, { recursive: true })
  for (const file of ['app.tar', 'receipt.json'])
    fs.copyFileSync(path.join(build.out, file), path.join(download, file))
  const env = { ...build.env, GITHUB_JOB: 'ios-upgrade', ...context, RUNNER_TEMP: temp }
  env.CC68_HARNESS_DIR = consumerFixture(env)
  return {
    env,
    download,
    fixtureFile: path.join(env.CC68_HARNESS_DIR, 'public-build-env.json'),
  }
}

function verifyInWorkflow(consumerEnv, role) {
  const step = one(
    legacyWorkflow().native.jobs['ios-upgrade'].steps,
    runs('ios-legacy-artifact.mjs verify'),
    'workflow import shell'
  )
  const result = spawnSync(
    'bash',
    ['--noprofile', '--norc', '-e', '-o', 'pipefail', '-c', step.run],
    {
      cwd: root,
      env: { ...consumerEnv, LEGACY_ROLE: role },
      encoding: 'utf8',
      timeout: 15_000,
    }
  )
  if (result.error) throw result.error
  return result
}

const simulator = '30ae7db7-aa04-49ec-b1f9-acfefe3c7586'
const runtime = {
  identifier: 'com.apple.CoreSimulator.SimRuntime.iOS-27-2',
  version: '27.2',
  buildversion: '24C52',
  platform: 'iOS',
  isAvailable: true,
}
const selected27 = {
  CC68_XCODE_VERSION: '27.2',
  CC68_XCODE_BUILD: '27B52',
  CC68_IOS_SIMULATOR_SDK: '27.2',
  CC68_IOS_RUNTIME: runtime.identifier,
  CC68_IOS_RUNTIME_VERSION: runtime.version,
  CC68_IOS_RUNTIME_BUILD: runtime.buildversion,
}

function deviceProof(harness, initialApp, observedRuntime = runtime) {
  fs.writeFileSync(path.join(harness, 'owned-startup-device.txt'), simulator)
  let installed = initialApp
  const calls = []
  function run(binary, args) {
    if (binary === 'xcodebuild') return 'Xcode 27.2\nBuild version 27B52\n'
    assert.equal(binary, 'xcrun')
    if (args[0] === '--sdk') return '27.2'
    if (args[2] === 'runtimes') return JSON.stringify({ runtimes: [observedRuntime] })
    if (args[2] === 'devices') {
      const deviceTypeIdentifier = 'com.apple.CoreSimulator.SimDeviceType.iPhone-16-Pro'
      const device = { udid: simulator, state: 'Booted', deviceTypeIdentifier }
      return JSON.stringify({ devices: { [observedRuntime.identifier]: [device] } })
    }
    const [, operation, target, value] = args
    assert.equal(target, simulator)
    calls.push([operation, value])
    if (operation === 'install') installed = value
    if (operation === 'get_app_container') return installed
    if (operation === 'spawn') {
      assert.ok(installed, 'launch evidence requires an installed app')
      return `543 0 UIKitApplication:${appId}[test]`
    }
    if (operation === 'uninstall') installed = undefined
    return ''
  }
  return {
    calls,
    options: {
      device: simulator,
      env: selected27,
      harness,
      out: harness,
      run,
      digest: memoryBuildDigest,
      sleep: async (ms) => assert.equal(ms, 15_000),
    },
  }
}

async function proveDirectInstall(harness, app, expectedDigest) {
  const { calls, options } = deviceProof(harness, app)
  await preflightInstalledRelease({ ...options, app, expectedDigest })
  const proof = json(path.join(harness, 'ios-predecessor-preflight.json'))
  assert.equal(proof.device, simulator)
  assert.equal(proof.runtime.build, runtime.buildversion)
  assert.deepEqual(proof.build, {
    app: path.basename(app),
    artifactDigest: expectedDigest,
    installedDigest: expectedDigest,
    launched: true,
  })
  assert.deepEqual(
    calls.map(([operation]) => operation),
    ['get_app_container', 'launch', 'spawn', 'terminate']
  )

  const foreignInstall = path.join(harness, 'different.app')
  fs.cpSync(app, foreignInstall, { recursive: true })
  fs.appendFileSync(
    path.join(foreignInstall, 'main.jsbundle'),
    'different installed bundle'
  )
  const mismatch = deviceProof(harness, foreignInstall)
  await assert.rejects(
    preflightInstalledRelease({ ...mismatch.options, app, expectedDigest }),
    /release_preflight_digest_mismatch:predecessor/
  )
  assert.deepEqual(
    mismatch.calls.map(([operation]) => operation),
    ['get_app_container']
  )
}

async function proveMemoryInstalls(harness, control, candidate, expectedControlDigest) {
  const { calls, options } = deviceProof(harness, control)
  await preflightReleaseApps({ ...options, control, candidate, expectedControlDigest })
  const proof = json(path.join(harness, 'ios-release-preflight.json'))
  assert.equal(proof.device, simulator)
  assert.equal(proof.runtime.build, runtime.buildversion)
  assert.deepEqual(
    calls.filter(([operation]) => operation === 'install'),
    [
      ['install', control],
      ['install', candidate],
    ]
  )
  assert.equal(calls.filter(([operation]) => operation === 'launch').length, 2)
  assert.equal(proof.builds.control.installedDigest, expectedControlDigest)
  assert.equal(proof.builds.candidate.installedDigest, memoryBuildDigest(candidate))
  assert.notEqual(
    proof.builds.control.installedDigest,
    proof.builds.candidate.installedDigest
  )
  for (const receipt of Object.values(proof.builds)) assert.equal(receipt.launched, true)

  const mismatch = deviceProof(harness, control)
  await assert.rejects(
    preflightReleaseApps({
      ...mismatch.options,
      control: candidate,
      candidate,
      expectedControlDigest,
    }),
    /legacy_release_receipt_digest_mismatch/
  )
  assert.deepEqual(mismatch.calls, [])
}

for (const role of artifactRoles) {
  test(`compile receipt reaches the selected iOS 27 preflight for ${role}`, async (t) => {
    const build = createBuild(t, role)
    passed(build.record())
    assert.deepEqual(fs.readdirSync(build.out).sort(), ['app.tar', 'receipt.json'])
    const { env, fixtureFile } = consumer(build, 'accepted')
    assert.deepEqual(fs.readFileSync(fixtureFile), fs.readFileSync(build.fixtureFile))
    assert.equal(json(fixtureFile).EXPO_PUBLIC_SUPABASE_ANON_KEY, build.alias)
    passed(verifyInWorkflow(env, role))

    const direct = role === 'sdk54-direct'
    const evidence = path.join(env.RUNNER_TEMP, direct ? 'ios-upgrade' : 'ios-memory')
    const app = path.join(
      env.RUNNER_TEMP,
      'upgrade',
      `${direct ? 'base' : 'control'}-${appName}`
    )
    const receipt = json(path.join(evidence, 'ios-legacy-build-receipt.json'))
    assert.deepEqual(receipt, json(path.join(build.out, 'receipt.json')))
    assert.equal(receipt.context.candidateSha, candidateSha)
    assert.equal(receipt.source.sha, pins[role][0])
    assert.equal(receipt.appDigest, memoryBuildDigest(app))

    if (direct) await proveDirectInstall(env.CC68_HARNESS_DIR, app, receipt.appDigest)
    else {
      const candidate = path.join(env.RUNNER_TEMP, 'candidate.app')
      fs.cpSync(app, candidate, { recursive: true })
      fs.appendFileSync(path.join(candidate, 'main.jsbundle'), 'sdk58-candidate')
      await proveMemoryInstalls(env.CC68_HARNESS_DIR, app, candidate, receipt.appDigest)
    }
  })
}

test('later attempt, wrong role, source, runtime and bytes stop the legacy handoff', async (t) => {
  const build = createBuild(t, 'sdk55-control')
  const otherSha = 'f'.repeat(40)
  const wrongSource = build.record({ TEST_LEGACY_SHA: otherSha })
  assert.equal(wrongSource.status, 1)
  assert.match(wrongSource.stderr, /legacy_source_mismatch/)
  assert.equal(fs.existsSync(build.out), false)
  passed(build.record())

  const cases = [
    { name: 'wrong-role', role: 'sdk54-direct', error: /receipt_provenance_mismatch/ },
    {
      name: 'wrong-run',
      context: { GITHUB_RUN_ID: '412346' },
      error: /receipt_provenance_mismatch/,
    },
    {
      name: 'later-attempt',
      context: { GITHUB_RUN_ATTEMPT: '2' },
      error: /receipt_provenance_mismatch/,
    },
    {
      name: 'wrong-candidate',
      context: { GITHUB_SHA: otherSha, TEST_CANDIDATE_HEAD: otherSha },
      error: /receipt_provenance_mismatch/,
    },
    { name: 'changed-fixture', error: /public_fixture_mismatch/ },
    { name: 'changed-tar', error: /tar_digest_mismatch/ },
  ]
  for (const { name, role = 'sdk55-control', context, error } of cases)
    await t.test(name, () => {
      const { env, download, fixtureFile } = consumer(build, name, context)
      if (name === 'changed-tar')
        fs.appendFileSync(path.join(download, 'app.tar'), 'different archive')
      if (name === 'changed-fixture')
        fs.writeFileSync(
          fixtureFile,
          fs.readFileSync(build.fixtureFile).toString().replace('127.0.0.1', 'localhost')
        )
      if (name === 'wrong-run')
        assert.notEqual(json(fixtureFile).EXPO_PUBLIC_SUPABASE_ANON_KEY, build.alias)
      const result = verifyInWorkflow(env, role)
      assert.equal(result.status, 1, result.stderr)
      assert.match(result.stderr, error)
      assert.equal(fs.existsSync(path.join(env.RUNNER_TEMP, 'upgrade')), false)
      assert.equal(fs.existsSync(path.join(download, appName)), false)
    })

  const harness = path.join(build.tmp, 'preflight')
  fs.mkdirSync(harness)
  const { calls, options } = deviceProof(harness, build.app, {
    ...runtime,
    buildversion: '24C50',
  })
  await assert.rejects(
    preflightReleaseApps({
      ...options,
      control: build.app,
      candidate: build.app,
      expectedControlDigest: memoryBuildDigest(build.app),
    }),
    /selected_environment_changed/
  )
  assert.deepEqual(calls, [], 'runtime mismatch acts before any simulator mutation')
})

test('compiler rejects a synthetic privileged JWT before publishing either handoff file', (t) => {
  const build = createBuild(t, 'sdk55-control')
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')
  const token = [
    encode({ alg: 'HS256', typ: 'JWT' }),
    encode({ role: 'service_role' }),
    Buffer.alloc(24, 1).toString('base64url'),
  ].join('.')
  fs.appendFileSync(path.join(build.app, 'main.jsbundle'), '\n' + token + '\n')
  const result = build.record()
  assert.equal(result.status, 1)
  assert.equal((result.stdout + result.stderr).includes(token), false)
  for (const name of ['receipt.json', 'app.tar'])
    assert.equal(fs.existsSync(path.join(build.out, name)), false)
})
