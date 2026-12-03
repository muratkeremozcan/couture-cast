// Story CC-6.15e D14: select the installed Xcode and simulator by their exact versions.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { setTimeout as pause } from 'node:timers/promises'
import { memoryBuildDigest } from '../lib/mobile-memory.mjs'
import { localNetworkKeys, readInfoPlist } from './ios-release-local-network.mjs'
import { requireOwnedStartupDevice } from './native-ios-device-cleanup.mjs'

const XCODE_APP = /^Xcode_(27\.\d+(?:\.\d+)?)\.app$/
const IOS_VERSION = /^27\.\d+(?:\.\d+)?$/
const BUILD = /^[0-9]+[A-Za-z][0-9A-Za-z]+$/
const RUNTIME_ID = /^com\.apple\.CoreSimulator\.SimRuntime\.iOS-27(?:-\d+)+$/
const DEVICE_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const APP_ID = 'com.couturecast.story68'
export const SDK27_DEVICE_TYPE = 'com.apple.CoreSimulator.SimDeviceType.iPhone-16-Pro'
export const SDK27_IPAD_DEVICE_TYPE =
  'com.apple.CoreSimulator.SimDeviceType.iPad-Pro-11-inch-M5-12GB'
export const SDK27_EVIDENCE = 'ios-environment.json'

function compareVersion(left, right) {
  const a = left.split('.').map(Number)
  const b = right.split('.').map(Number)
  return a[0] - b[0] || a[1] - b[1] || (a[2] ?? 0) - (b[2] ?? 0)
}

export function latestXcode27(apps) {
  const versions = apps
    .map((name) => ({ name, version: XCODE_APP.exec(name)?.[1] }))
    .filter(({ version }) => version)
    .sort((a, b) => compareVersion(b.version, a.version))
  if (!versions.length) throw new Error('ios_sdk27_xcode_missing')
  return versions[0].name
}

export function latestIos27({ runtimes }) {
  const rows = (runtimes ?? [])
    .filter(
      ({ platform, identifier, isAvailable, version }) =>
        platform === 'iOS' &&
        RUNTIME_ID.test(identifier) &&
        isAvailable === true &&
        IOS_VERSION.test(version)
    )
    .sort((a, b) => compareVersion(b.version, a.version))
  if (!rows.length || !BUILD.test(rows[0].buildversion))
    throw new Error('ios_sdk27_runtime_missing')
  return rows[0]
}

function readToolchain(run) {
  const output = run('xcodebuild', ['-version'])
  const version = /^Xcode (27\.\d+(?:\.\d+)?)$/m.exec(output)?.[1]
  const build = /^Build version (\S+)$/m.exec(output)?.[1]
  const simulatorSdk = run('xcrun', [
    '--sdk',
    'iphonesimulator',
    '--show-sdk-version',
  ]).trim()
  if (!version || !BUILD.test(build ?? '') || !IOS_VERSION.test(simulatorSdk))
    throw new Error('ios_sdk27_toolchain_mismatch')
  return { version, build, simulatorSdk }
}

function runtimeMetadata(runtime) {
  return {
    identifier: runtime.identifier,
    version: runtime.version,
    build: runtime.buildversion,
  }
}

export function selectedIos27Runtime(observed, env = process.env) {
  const runtime = latestIos27(observed)
  if (
    runtime.identifier !== env.CC68_IOS_RUNTIME ||
    runtime.version !== env.CC68_IOS_RUNTIME_VERSION ||
    runtime.buildversion !== env.CC68_IOS_RUNTIME_BUILD
  )
    throw new Error('ios_sdk27_selected_environment_changed')
  return runtime
}

function checkSelectedEnvironment(run, env) {
  const xcode = readToolchain(run)
  const runtime = runtimeMetadata(
    selectedIos27Runtime(
      JSON.parse(run('xcrun', ['simctl', 'list', 'runtimes', '--json'])),
      env
    )
  )
  if (
    xcode.version !== env.CC68_XCODE_VERSION ||
    xcode.build !== env.CC68_XCODE_BUILD ||
    xcode.simulatorSdk !== env.CC68_IOS_SIMULATOR_SDK
  )
    throw new Error('ios_sdk27_selected_environment_changed')
  return { xcode, runtime }
}

export function bootedDeviceEvidence({
  device,
  run,
  env = process.env,
  deviceType = SDK27_DEVICE_TYPE,
}) {
  if (!DEVICE_ID.test(device)) throw new Error('ios_sdk27_device_id_invalid')
  const { xcode, runtime } = checkSelectedEnvironment(run, env)
  const { devices } = JSON.parse(
    run('xcrun', ['simctl', 'list', 'devices', 'booted', '--json'])
  )
  const record = devices?.[runtime.identifier]?.find(({ udid }) => udid === device)
  if (record?.state !== 'Booted' || record.deviceTypeIdentifier !== deviceType)
    throw new Error('ios_sdk27_booted_runtime_or_model_mismatch')
  return { xcode, runtime, device, deviceType: record.deviceTypeIdentifier }
}

function execute(binary, args, env = process.env) {
  return execFileSync(binary, args, {
    encoding: 'utf8',
    env,
    timeout: 180_000,
    killSignal: 'SIGKILL',
  })
}

function writeEvidence(out, name, record) {
  fs.mkdirSync(out, { recursive: true, mode: 0o700 })
  fs.writeFileSync(path.join(out, name), JSON.stringify(record, null, 2) + '\n', {
    mode: 0o600,
  })
}

function select() {
  const root = '/Applications'
  const apps = fs
    .readdirSync(root, { withFileTypes: true })
    .filter((item) => item.isDirectory())
    .map((item) => item.name)
  const app = latestXcode27(apps)
  const developerDir = path.join(root, app, 'Contents', 'Developer')
  const run = (binary, args) =>
    execute(binary, args, { ...process.env, DEVELOPER_DIR: developerDir })
  const xcode = readToolchain(run)
  if (compareVersion(xcode.version, XCODE_APP.exec(app)[1]) !== 0)
    throw new Error('ios_sdk27_xcode_name_mismatch')
  const runtime = runtimeMetadata(
    latestIos27(JSON.parse(run('xcrun', ['simctl', 'list', 'runtimes', '--json'])))
  )
  fs.appendFileSync(
    process.env.GITHUB_ENV,
    [
      `DEVELOPER_DIR=${developerDir}`,
      `CC68_XCODE_VERSION=${xcode.version}`,
      `CC68_XCODE_BUILD=${xcode.build}`,
      `CC68_IOS_SIMULATOR_SDK=${xcode.simulatorSdk}`,
      `CC68_IOS_RUNTIME=${runtime.identifier}`,
      `CC68_IOS_RUNTIME_VERSION=${runtime.version}`,
      `CC68_IOS_RUNTIME_BUILD=${runtime.build}`,
    ].join('\n') + '\n'
  )
  console.log(JSON.stringify({ developerDir, xcode, runtime }))
}

function appRunning(run, device, appId) {
  const entries = run('xcrun', ['simctl', 'spawn', device, 'launchctl', 'list'])
  return entries.split('\n').some((line) => {
    const [pid, , label] = line.trim().split(/\s+/)
    return Number(pid) > 0 && label?.startsWith(`UIKitApplication:${appId}[`)
  })
}

function releaseDigest(app) {
  const plist = readInfoPlist(app)
  const bundle = fs.statSync(path.join(app, 'main.jsbundle'))
  if (
    plist.CFBundleIdentifier !== APP_ID ||
    localNetworkKeys(plist).length ||
    !bundle.isFile() ||
    !bundle.size
  )
    throw new Error('ios_sdk27_embedded_release_required')
  return memoryBuildDigest(app)
}

const defaultHarness = (env) =>
  path.resolve(env.CC68_HARNESS_DIR ?? '_bmad-output/test-artifacts/story-6-8/runtime')

function receiptDigest(file, role) {
  const receipt = JSON.parse(fs.readFileSync(file, 'utf8'))
  if (receipt?.role !== role || !/^[a-f0-9]{64}$/.test(receipt.appDigest ?? ''))
    throw new Error('ios_sdk27_legacy_release_receipt_invalid')
  return receipt.appDigest
}

async function proveInstalledRelease({
  device,
  evidence,
  role,
  simctl,
  run,
  sleep,
  digest,
}) {
  evidence.installedDigest = digest(
    simctl('get_app_container', device, APP_ID, 'app').trim()
  )
  if (evidence.installedDigest !== evidence.artifactDigest)
    throw new Error(`ios_sdk27_release_preflight_digest_mismatch:${role}`)
  simctl('launch', device, APP_ID)
  await sleep(15_000)
  if (!appRunning(run, device, APP_ID))
    throw new Error(`ios_sdk27_release_preflight_exited:${role}`)
  evidence.launched = true
}

function expectedArtifact(app, digest, requiredDigest) {
  const artifactDigest = digest(app)
  if (requiredDigest && artifactDigest !== requiredDigest)
    throw new Error('ios_sdk27_legacy_release_receipt_digest_mismatch')
  return { app: path.basename(app), artifactDigest, launched: false }
}

export async function preflightInstalledRelease({
  device,
  app,
  out,
  expectedDigest,
  run = execute,
  sleep = pause,
  digest = releaseDigest,
  env = process.env,
  harness = defaultHarness(env),
}) {
  requireOwnedStartupDevice(device, harness)
  const environment = bootedDeviceEvidence({ device, run, env })
  const evidence = expectedArtifact(app, digest, expectedDigest)
  const simctl = (...args) => run('xcrun', ['simctl', ...args])
  try {
    await proveInstalledRelease({
      device,
      evidence,
      role: 'predecessor',
      simctl,
      run,
      sleep,
      digest,
    })
    simctl('terminate', device, APP_ID)
  } finally {
    writeEvidence(out, 'ios-predecessor-preflight.json', {
      ...environment,
      build: evidence,
    })
  }
}

export async function preflightReleaseApps({
  device,
  control,
  candidate,
  out,
  expectedControlDigest,
  run = execute,
  sleep = pause,
  digest = releaseDigest,
  env = process.env,
  harness = defaultHarness(env),
}) {
  requireOwnedStartupDevice(device, harness)
  const evidence = bootedDeviceEvidence({ device, run, env })
  const builds = {}
  const simctl = (...args) => run('xcrun', ['simctl', ...args])
  const controlEvidence = expectedArtifact(control, digest, expectedControlDigest)
  try {
    // The startup probe installed the control on this owned simulator.
    simctl('uninstall', device, APP_ID)
    for (const [role, app] of Object.entries({ control, candidate })) {
      const evidence =
        role === 'control' ? controlEvidence : expectedArtifact(app, digest)
      builds[role] = evidence
      simctl('install', device, app)
      try {
        await proveInstalledRelease({
          device,
          evidence,
          role,
          simctl,
          run,
          sleep,
          digest,
        })
      } finally {
        simctl('uninstall', device, APP_ID)
      }
    }
  } finally {
    writeEvidence(out, 'ios-release-preflight.json', { ...evidence, builds })
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href
) {
  const [command, ...args] = process.argv.slice(2)
  if (command === 'select' && args.length === 0) select()
  else if (command === 'record' && args.length === 2)
    writeEvidence(
      args[1],
      SDK27_EVIDENCE,
      bootedDeviceEvidence({ device: args[0], run: execute })
    )
  else if (command === 'record-ipad' && args.length === 2) {
    requireOwnedStartupDevice(args[0], defaultHarness(process.env))
    writeEvidence(
      args[1],
      SDK27_EVIDENCE,
      bootedDeviceEvidence({
        device: args[0],
        run: execute,
        deviceType: SDK27_IPAD_DEVICE_TYPE,
      })
    )
  } else if (command === 'preflight' && args.length === 5) {
    const [device, control, candidate, out, receipt] = args
    await preflightReleaseApps({
      device,
      control,
      candidate,
      out,
      expectedControlDigest: receiptDigest(receipt, 'sdk55-control'),
    })
  } else if (command === 'preflight-installed' && [3, 4].includes(args.length)) {
    const [device, app, out, receipt] = args
    await preflightInstalledRelease({
      device,
      app,
      out,
      expectedDigest: receipt && receiptDigest(receipt, 'sdk54-direct'),
    })
  } else
    throw new Error(
      'usage: select | record <device> <out> | record-ipad <device> <out> | preflight <device> <control> <candidate> <out> <receipt> | preflight-installed <device> <app> <out> [receipt]'
    )
}
