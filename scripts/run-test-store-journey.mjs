#!/usr/bin/env node
// Learning path Step 55: Expo SDK 58 upgrade for live font-scale layout.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-55-expo-sdk-58-upgrade-for-live-font-scale-layout
//
// Story 6.15 D15 RevenueCat Test Store journey on a device (S4-12, S4-15, TEA-18, TEA-19). The
// steps and their checks live in scripts/lib/test-store-runner.mjs and test-store-journey.mjs;
// this file binds them to adb, simctl, Maestro, Metro and the journey proxy, writes private
// evidence under --out, and exits nonzero unless every step passed.
//
//   node scripts/run-test-store-journey.mjs --platform android|ios --device <serial|udid> \
//     --build debug|minifiedDebuggable --server local|preview --out <dir> \
//     [--scenario purchase|restore] [--api-url <origin>] --artifact <apk|app> \
//     [--over-install <apk|app>] [--over-install-build debug|minifiedDebuggable] \
//     [--over-install-sha <sha>] [--build-sha <sha>] \
//     [--secrets-env <file>] [--app-id com.couturecast.app] [--metro-port 8081] [--proxy-port 4011]
//
// Before it runs: the debuggable build (--artifact, or already installed) on a booted emulator or
// simulator; for --server local, the local API (default http://127.0.0.1:4000) started with
// TEST_ENV=local and the Test Store project's REVENUECAT_SECRET_API_KEY (the API reads
// .env.local); for --server preview, the steps of scripts/test-store-preview-webhook.mjs.
//
// The --secrets-env file also names the Supabase project the target API verifies bearers
// against (SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY): Story 8.1 signup needs
// a verified identity, minted there through Auth Admin (scripts/lib/verified-signup.mjs).
//
// What the run does: signs up a fresh member (a plain member: no grant, no entitlement), starts
// the proxy in front of the API and a Metro that bakes that member's mobile E2E bearer, the
// proxy origin and the Test Store public key into the development bundle, opens the app, and
// runs the scenario. Secrets are read by name from --secrets-env and passed to Metro's env or the
// proxy's header; they are never printed or written to the evidence.
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { waitForExpoStatus, warmLaunchBundle } from './lib/expo-dev-server.mjs'
import {
  collectEvidence,
  findAapt2,
  variantOutputs,
} from './lib/minified-debuggable-evidence.mjs'
import {
  journeyApi,
  journeyAuthConfig,
  requireEnvValue,
  serverState,
  waitForServerState,
} from './lib/test-store-api.mjs'
import {
  assertSameSigner,
  assertServerPaid,
  crashExcerpt,
  FLOW_DIR,
  journeyOptions,
  journeySteps,
  JourneyError,
  flowFailureEvidence,
  premiumStatusPatterns,
  redactMessage,
  signerSha256,
} from './lib/test-store-journey.mjs'
import {
  installEvidenceGuard,
  outputDirs,
  privatePath,
  writePrivate,
  writeRunOutputs,
} from './lib/test-store-output.mjs'
import { startApiProxy } from './lib/test-store-proxy.mjs'
import { createSyncMaestro } from './lib/maestro-driver-sync.mjs'
import { boundedSpawn, boundOf, SPAWN_TIMEOUT_MS } from './lib/test-store-spawn.mjs'
import {
  memberRef,
  runJourney,
  stdoutSummary,
  writeArtifactManifests,
} from './lib/test-store-runner.mjs'
import { READ_BYPASS_ENV } from './lib/test-store-webhook.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const argv = process.argv.slice(2)
const option = (name, fallback) => {
  const at = argv.indexOf(`--${name}`)
  return at < 0 ? fallback : argv[at + 1]
}

const options = journeyOptions({
  platform: option('platform'),
  build: option('build', 'debug'),
  server: option('server', 'local'),
  scenario: option('scenario', 'purchase'),
  appId: option('app-id', 'com.couturecast.app'),
})
const { platform, build, server, scenario, appId } = options
const device = option('device')
if (!device || !option('out')) throw new Error('usage: --device <id> --out <dir>')
// The evidence dir holds redacted records only; raw logs and the member side file go to
// `<out>.private/` (scripts/lib/test-store-output.mjs).
const dirs = outputDirs(option('out'))
// Whatever ends the run (a throw, process.exit, a signal), the evidence dir is scanned and any
// leak quarantined before an always() upload can read it. Ids join the list as they are known.
const scanIds = []
const guard = installEvidenceGuard({ dirs, ids: scanIds })
const out = dirs.evidence
const artifact = option('artifact') && path.resolve(option('artifact'))
const overInstallArtifact = option('over-install') && path.resolve(option('over-install'))
// The over-install may be the other Android debuggable type (debug over minifiedDebuggable or the
// reverse); it decides how the app is opened afterwards.
const overInstallBuild = option('over-install-build', build)
if (!['debug', 'minifiedDebuggable'].includes(overInstallBuild))
  throw new JourneyError('test_store_build_invalid', overInstallBuild)
let installedBuild = build
// Both scenarios reinstall (the sign-in recovery and the lost-mirror restore).
if (!artifact)
  throw new JourneyError('test_store_artifact_required', 'reinstall needs --artifact')
const apiOrigin = new URL(
  option('api-url', server === 'local' ? 'http://127.0.0.1:4000' : '')
).origin
const envFile = path.resolve(
  option(
    'secrets-env',
    path.join(root, server === 'local' ? '.env.local' : '.env.preview')
  )
)
const metroPort = Number(option('metro-port', '8081'))
// minifiedDebuggable has no dev launcher and loads its bundle from localhost:8081.
if ([build, overInstallBuild].includes('minifiedDebuggable') && metroPort !== 8081)
  throw new JourneyError('test_store_metro_port_fixed', String(metroPort))
const proxyPort = Number(option('proxy-port', '4011'))
// Every spawnSync in this file is bounded and killed hard at its bound, so no stuck tool can hold
// the run (or its exit path) past a CI kill (Antigravity r20).
const BOUNDED = { timeout: 30_000, killSignal: 'SIGKILL' }
// A test may shorten the bound of the side calls to prove a hung one fails the run.
const spawnTimeout = boundOf(option('spawn-timeout-ms', String(SPAWN_TIMEOUT_MS)))
const rev = (value) => {
  const sha = boundedSpawn('git', ['rev-parse', value], {
    code: 'test_store_rev_failed',
    cwd: root,
    timeout: spawnTimeout,
  }).stdout.trim()
  if (!/^[0-9a-f]{40}$/.test(sha)) throw new JourneyError('test_store_rev_failed', value)
  return sha
}
const buildSha = rev(option('build-sha', 'HEAD'))

const adbBinary = process.env.ANDROID_HOME
  ? path.join(process.env.ANDROID_HOME, 'platform-tools/adb')
  : path.join(process.env.HOME, 'Library/Android/sdk/platform-tools/adb')

function run(binary, args, { timeout = 180_000 } = {}) {
  const result = spawnSync(binary, args, {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout: boundOf(timeout),
    killSignal: 'SIGKILL',
  })
  if (result.status !== 0 || result.error) {
    const full = `${result.stdout ?? ''}\n${result.stderr ?? ''}`.trim()
    const output = full.slice(-900)
    const error = new JourneyError(
      'test_store_command_failed',
      `${path.basename(binary)} ${args.slice(0, 4).join(' ')} ${path.basename(String(args.at(-1)))}:${result.status ?? result.error?.code}:${output}`
    )
    // The whole output, for a caller that matches a cause a long traceback pushed out of the
    // tail (maestro-driver-sync). Not enumerable, so no report serializes it.
    Object.defineProperty(error, 'output', { value: full })
    throw error
  }
  return result.stdout
}
const adb = (...args) => run(adbBinary, ['-s', device, ...args])
// Every Maestro invocation goes through the driver lifecycle (scripts/lib/maestro-driver-sync.mjs).
// On iOS that is one XCUITest runner per simulator for the whole run, on a port of its own, and
// hierarchy reads go through it too.
const maestroRun = createSyncMaestro({
  platform,
  device,
  adb: (args) => run(adbBinary, ['-s', device, ...args]),
  maestro: (args, options) => run('maestro', args, options),
})
const simctl = (...args) => run('xcrun', ['simctl', ...args])

// --- secrets, read by name only ----------------------------------------------------------
const testStoreKey = requireEnvValue(envFile, 'EXPO_PUBLIC_REVENUECAT_TEST_STORE_API_KEY')
scanIds.push(testStoreKey)
if (!testStoreKey.startsWith('test_'))
  throw new JourneyError('test_store_key_not_test_store', envFile)
const bypassHeaders =
  server === 'preview'
    ? { 'x-vercel-protection-bypass': requireEnvValue(envFile, READ_BYPASS_ENV) }
    : {}
scanIds.push(...Object.values(bypassHeaders))
if (server === 'local') requireEnvValue(envFile, 'REVENUECAT_SECRET_API_KEY')
// Story 8.1: the member is a verified Supabase identity on the project the API verifies against.
const authConfig = journeyAuthConfig(envFile)
scanIds.push(authConfig.serviceRoleKey, authConfig.anonKey)

const api = journeyApi({ origin: apiOrigin, headers: bypassHeaders, auth: authConfig })
const locale = JSON.parse(
  fs.readFileSync(
    path.join(root, `apps/mobile/assets/locales/${option('locale', 'en-US')}.json`),
    'utf8'
  )
)
const status = premiumStatusPatterns(locale)
const startedAt = Date.now()
let member
let proxy
let metro

// Metro serves the app's development bundle. The isolated-build flags would turn the live-font
// marker on by config and make the `__DEV__` check prove nothing, so they never reach it.
const metroEnv = () => {
  const env = { ...process.env }
  for (const name of [
    'STORY65_NATIVE_TEST_BUILD',
    'STORY68_NATIVE_TEST_BUILD',
    'CC68_RELEASE_PROOF_LOOPBACK',
    'EXPO_PUBLIC_E2E_AUTH_MODE',
    'EXPO_PUBLIC_E2E_ACCESS_TOKEN_BY_DEVICE',
  ])
    delete env[name]
  return {
    ...env,
    CI: '1',
    EXPO_NO_TELEMETRY: '1',
    EXPO_PUBLIC_API_BASE_URL: proxy.url,
    EXPO_PUBLIC_E2E_ACCESS_TOKEN: member.token,
    EXPO_PUBLIC_REVENUECAT_TEST_STORE_API_KEY: testStoreKey,
  }
}

async function startMetro() {
  const log = fs.openSync(privatePath(dirs, 'metro.log'), 'w', 0o600)
  metro = spawn(
    'npx',
    ['expo', 'start', '--dev-client', '--clear', '--port', String(metroPort)],
    {
      cwd: path.join(root, 'apps/mobile'),
      env: metroEnv(),
      stdio: ['ignore', log, log],
      detached: true,
    }
  )
  // Metro leads its own process group; the group is stopped on any exit while a member lives.
  guard.child('metro', metro, { group: true })
  const base = `http://127.0.0.1:${metroPort}`
  await waitForExpoStatus(base, 180_000)
  // Story 6.15b (learning path Step 111): the cold `--clear` build happens here, before the open
  // step, and never inside open-app.yaml's wait for the tab bar (expo-dev-server.mjs
  // warmLaunchBundle). minifiedDebuggable asks Metro for the same entry without the manifest and
  // reuses the transforms this build made.
  try {
    return await warmLaunchBundle(base, platform)
  } catch (error) {
    throw new JourneyError('test_store_metro_bundle_unavailable', error.message, {
      cause: error,
    })
  }
}

const devClientUrl = `mobile://expo-development-client/?url=${encodeURIComponent(`http://127.0.0.1:${metroPort}`)}`

let reverseRegistered = false
async function launch() {
  if (platform === 'android') {
    adb('reverse', `tcp:${metroPort}`, `tcp:${metroPort}`)
    adb('reverse', `tcp:${proxy.port}`, `tcp:${proxy.port}`)
    if (!reverseRegistered) {
      reverseRegistered = true
      const ports = [metroPort, proxy.port]
      guard.teardown('adb-reverse', () => {
        for (const port of ports)
          spawnSync(adbBinary, ['-s', device, 'reverse', '--remove', `tcp:${port}`], {
            timeout: 5_000,
            killSignal: 'SIGKILL',
          })
      })
    }
    // force-stop exits 0 whether or not the app runs; a nonzero exit is the device, offline or
    // gone, and fails the step.
    boundedSpawn(adbBinary, ['-s', device, 'shell', 'am', 'force-stop', appId], {
      code: 'test_store_stop_failed',
      timeout: spawnTimeout,
    })
    // minifiedDebuggable has no dev launcher: React Native loads from Metro at localhost:8081.
    if (installedBuild === 'minifiedDebuggable')
      adb('shell', 'am', 'start', '-n', `${appId}/.MainActivity`)
    else
      adb(
        'shell',
        'am',
        'start',
        '-a',
        'android.intent.action.VIEW',
        '-d',
        devClientUrl,
        appId
      )
  } else {
    // terminate exits nonzero when the app is not running; only a hung or failed spawn throws.
    boundedSpawn('xcrun', ['simctl', 'terminate', device, appId], {
      code: 'test_store_stop_failed',
      tolerateStatus: true,
      timeout: spawnTimeout,
    })
    simctl('openurl', device, devClientUrl)
  }
}

// The link a shared subflow reopens the app with (subflows/open-app.yaml via relaunch-app.yaml,
// which open-settings.yaml runs on a retry): the same development client URL launch() opens, or,
// for minifiedDebuggable, which has no dev launcher, the app's own scheme. Unset, the retry opened
// an empty VIEW intent and failed (android-native 46929123829, Story CC-8.15 carry 3), the way
// scripts/ci/android-network-timeout.sh already avoids by passing its own APP_URL.
const relaunchUrl = () =>
  installedBuild === 'minifiedDebuggable' ? 'couturecast://' : devClientUrl

function flow(name) {
  maestroRun(
    [
      '--device',
      device,
      'test',
      '--debug-output',
      privatePath(dirs, path.join('maestro', `${Date.now()}-${name}`)),
      '-e',
      `MAESTRO_APP_ID=${appId}`,
      '-e',
      `APP_URL=${relaunchUrl()}`,
      '-e',
      'MAESTRO_BACK=Back',
      '-e',
      `PREMIUM_STATUS_NONE=${status.none}`,
      '-e',
      `PREMIUM_STATUS_ACTIVE=${status.active}`,
      path.join(root, FLOW_DIR, `${name}.yaml`),
    ],
    { timeout: 300_000 }
  )
}

function install(file) {
  if (platform === 'android') adb('install', '-r', file)
  else simctl('install', device, file)
}

function uninstall() {
  // A nonzero exit is an app that was not installed; a hung or failed spawn throws, since going on
  // would turn the fresh install into an in-place upgrade.
  const options = {
    code: 'test_store_uninstall_failed',
    tolerateStatus: true,
    timeout: spawnTimeout,
  }
  if (platform === 'android')
    boundedSpawn(adbBinary, ['-s', device, 'uninstall', appId], options)
  else boundedSpawn('xcrun', ['simctl', 'uninstall', device, appId], options)
}

/** The installed APK's signer certificate SHA-256 (TEA-19). */
function installedSigner() {
  const remote = adb('shell', 'pm', 'path', appId)
    .split('\n')
    .map((line) => line.replace(/^package:/, '').trim())
    .find((line) => line.endsWith('base.apk'))
  if (!remote) throw new JourneyError('test_store_installed_apk_missing', appId)
  const local = privatePath(dirs, `installed-${Date.now()}.apk`)
  adb('pull', remote, local)
  return apkSigner(local)
}

function apkSigner(file) {
  const tools = path.dirname(findAapt2())
  return signerSha256(
    run(path.join(tools, 'apksigner'), ['verify', '--print-certs', file])
  )
}

// RevenueCat iOS writes its debug lines to os_log under the app's bundle id; debug lines are not
// kept in the simulator's store, so a stream started before the journey collects them.
let logStream
function startDeviceLog() {
  if (platform === 'android') {
    adb('logcat', '-c')
    return
  }
  const file = fs.openSync(privatePath(dirs, 'device.log'), 'w', 0o600)
  logStream = spawn(
    'xcrun',
    [
      'simctl',
      'spawn',
      device,
      'log',
      'stream',
      '--level',
      'debug',
      '--style',
      'compact',
      '--predicate',
      `subsystem == "${appId}" AND eventMessage CONTAINS[c] "Restoring purchases"`,
    ],
    { stdio: ['ignore', file, file] }
  )
  guard.child('log-stream', logStream)
}

function deviceLog() {
  if (platform === 'android') return adb('logcat', '-d', '-v', 'time')
  return fs.readFileSync(privatePath(dirs, 'device.log'), 'utf8')
}

const io = {
  async preflight() {
    await api.health()
    member = await api.signup()
    // The RevenueCat app user and subscriber ids are this user id (premium.ts appUserID).
    scanIds.push(member.userId, member.authUserId, member.token)
    // Local: the ledger answers. A 503 means the API has no RevenueCat secret and a purchase
    // could never reach the server by reconciliation. Preview: no refresh before or during the
    // purchase, so the webhook stays the only path.
    let ledger = 'not called (preview leg)'
    if (server === 'local') {
      const refresh = await api.refresh(member.token)
      if (refresh.status !== 200)
        throw new JourneyError('test_store_ledger_unconfigured', String(refresh.status))
      ledger = 'pull answered 200'
    }
    proxy = await startApiProxy({
      target: apiOrigin,
      port: proxyPort,
      headers: bypassHeaders,
    })
    const metroBundle = await startMetro()
    startDeviceLog()
    return { userId: member.userId, ledger, metroBundle }
  },
  launch,
  // A failed flow keeps what explains it: the tail of Maestro's own output and the screen the
  // device showed after it, both redacted (flowFailureEvidence) and scanned with the rest of the
  // evidence before any upload.
  flow: async (name) => {
    // The Story 6.5 runner re-asserts its reverses around every Maestro run (an adb transport
    // reset or the Maestro driver can drop them). PR 347 android-native 46888297250: every Android
    // leg reached the Premium screen and failed "Unable to load your subscription status" with no
    // request in this proxy's log, so the app could not reach the proxy port.
    if (platform === 'android' && proxy) {
      adb('reverse', `tcp:${metroPort}`, `tcp:${metroPort}`)
      adb('reverse', `tcp:${proxy.port}`, `tcp:${proxy.port}`)
    }
    try {
      flow(name)
    } catch (error) {
      let hierarchy = null
      try {
        hierarchy = maestroRun(['--device', device, 'hierarchy'], { timeout: 60_000 })
      } catch {
        // No screen read; the Maestro tail still goes to the evidence.
      }
      error.diagnostics = flowFailureEvidence({
        output: error.output ?? error.message,
        hierarchy,
      })
      // Which device ports still reach the host after the failure: ports only, no host data.
      if (platform === 'android') {
        try {
          error.diagnostics.reversedPorts = [
            ...adb('reverse', '--list').matchAll(/ tcp:(\d+) tcp:\d+/g),
          ].map(([, port]) => Number(port))
        } catch {
          error.diagnostics.reversedPorts = null
        }
        // Story CC-8.15 carry 3: a minifiedDebuggable leg showed the launcher right after its
        // launch on every SDK 55 run. The crash lines of logcat, redacted and capped, and whether
        // the app still runs (crashExcerpt); the raw log stays in the private dir.
        try {
          const pidof = spawnSync(adbBinary, ['-s', device, 'shell', 'pidof', appId], {
            encoding: 'utf8',
            ...BOUNDED,
          })
          error.diagnostics.crash = crashExcerpt({
            logcat: adb('logcat', '-d', '-v', 'time'),
            appId,
            pidof: pidof.status === 0 ? pidof.stdout : null,
          })
        } catch {
          error.diagnostics.crash = null
        }
      }
      throw error
    }
  },
  hierarchy: async () => maestroRun(['--device', device, 'hierarchy']),
  serverState: () => serverState(api, member.token),
  waitForPaid: () =>
    waitForServerState({
      api,
      token: member.token,
      accept: (state) => {
        assertServerPaid(state)
        return true
      },
      timeoutMs: server === 'preview' ? 180_000 : 30_000,
    }),
  setPolicy: (name) => proxy?.setPolicy(name),
  proxyLog: () => proxy?.log ?? [],
  async minifiedEvidence() {
    const defaults = variantOutputs(
      option('android-root', path.join(root, 'apps/mobile/android'))
    )
    return collectEvidence({
      apk: artifact ?? defaults.apk,
      mapping: defaults.mapping,
      usage: defaults.usage,
      serial: device,
      packageName: appId,
    })
  },
  async overInstall() {
    if (!overInstallArtifact) throw new JourneyError('test_store_over_install_missing')
    const before = platform === 'android' ? installedSigner() : null
    install(overInstallArtifact)
    installedBuild = overInstallBuild
    if (platform !== 'android') return { artifact: path.basename(overInstallArtifact) }
    return {
      artifact: path.basename(overInstallArtifact),
      build: overInstallBuild,
      ...assertSameSigner(before, installedSigner()),
    }
  },
  async reinstall() {
    uninstall()
    install(artifact)
    installedBuild = build
    return { artifact: path.basename(artifact), uninstalled: true }
  },
  deviceLog: async () => deviceLog(),
  now: () => Date.now(),
}

const steps = journeySteps({
  scenario,
  server,
  build,
  overInstall: Boolean(overInstallArtifact),
})
let result
try {
  // A fresh install per run (TD-03): no RevenueCat cache or session from an earlier member.
  if (artifact) {
    uninstall()
    install(artifact)
  }
  result = await runJourney({ steps, io, server, platform, appId, metroEnv })
} finally {
  // The same teardowns the exit guard runs on a signal or crash, each once, and like there
  // before the evidence scan (writeRunOutputs below): no child writes into evidence after it.
  guard.runTeardowns()
  await proxy?.close()
}
// The run's outcome, before any evidence write can fail: step names and codes only, no ids.
console.log(JSON.stringify(stdoutSummary(result)))

const label = `test-store-${platform}-${build}-${server}-${scenario}`
// Loaded by URL: the manifest writer is a recorded input of the leg (evidence-manifest.mjs
// lists it as a path), and its own literals name every other leg's harness, which the
// test-store leg does not read.
const { writeManifest } = await import(
  new URL('./lib/evidence-manifest.mjs', import.meta.url).href
)
// Story 6.15b review finding 7 (learning path Step 111): the D15 upgrade leg of android-native.yml
// pays on the previous step's build, made in its own worktree of the base commit, so its manifest
// reads that commit's inputs from git; only a build of this checkout's HEAD is held to a clean
// tree here, as writeManifest refuses any other commit under that rule.
const headSha = rev('HEAD')
// A manifest that cannot be written (a dirty input, an unreadable artifact) still fails the run,
// after the report: the journey's records, a failed step's Maestro tail and screen among them,
// reach the evidence either way (Story 6.15b, learning path Step 111).
let manifests = []
let manifestError
try {
  manifests = writeArtifactManifests({
    out,
    cwd: root,
    manifest: (options) =>
      writeManifest({ ...options, requireClean: options.rev === headSha }),
    artifacts: [
      { name: `${label}-installed`, file: artifact, rev: buildSha },
      ...(overInstallArtifact
        ? [
            {
              name: `${label}-over-install`,
              file: overInstallArtifact,
              rev: rev(option('over-install-sha', 'HEAD')),
            },
          ]
        : []),
    ],
  })
} catch (error) {
  manifestError = error
}
const report = {
  platform,
  device,
  build,
  server,
  scenario,
  appId,
  apiHost: new URL(apiOrigin).host,
  buildSha,
  // No user id in the evidence: a hash reference here, the id itself in the private dir's side
  // file, which only `test-store-preview-webhook.mjs verify --member-file` reads.
  memberRef: member ? memberRef(member.userId) : null,
  wallSeconds: Math.round((Date.now() - startedAt) / 1000),
  steps,
  verdict: result.verdict,
  records: result.records,
  proxyLog: proxy?.log ?? [],
  manifests: manifests.map((file) => path.basename(file)),
  ...(manifestError
    ? { manifestError: redactMessage(String(manifestError.message).split(':')[0]) }
    : {}),
}
// Android logcat is a raw log too: kept in the private dir for diagnosis.
if (platform === 'android') {
  const logcat = spawnSync(adbBinary, ['-s', device, 'logcat', '-d', '-v', 'time'], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    ...BOUNDED,
  })
  if (logcat.status === 0) writePrivate(dirs, 'device.log', logcat.stdout)
}
// Fails the run (test_store_evidence_leak) if the member id is anywhere under the evidence dir.
writeRunOutputs({
  dirs,
  label,
  report,
  member,
  // The bearer (its base64url payload carries the user id), the Test Store key and the preview
  // bypass value. The RevenueCat app user id and subscriber id are the member's user id
  // (premium.ts configures appUserID with it), which writeRunOutputs scans for already.
  // The member's Auth user id and the Supabase keys that minted it are scanned for too.
  extraIds: [
    member?.token,
    member?.authUserId,
    testStoreKey,
    authConfig.serviceRoleKey,
    authConfig.anonKey,
    ...Object.values(bypassHeaders),
  ],
})
console.log(
  JSON.stringify({ label, verdict: result.verdict, wallSeconds: report.wallSeconds })
)
if (manifestError) throw manifestError
process.exitCode = result.verdict.pass ? 0 : 1
