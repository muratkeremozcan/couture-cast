// Learning path Step 122: Expo SDK 58 upgrade and live font-scale fix.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-122-expo-sdk-58-upgrade-and-live-font-scale-fix
// Learning path Step 55: Expo SDK 58 upgrade for live font-scale layout.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-55-expo-sdk-58-upgrade-for-live-font-scale-layout
//
// Antigravity r17 (3): scripts/run-test-store-journey.mjs itself, run as a subprocess against
// stubs: a loopback HTTP server stands in for the API and Metro's status page, and stub `npx`,
// `xcrun` and `maestro` scripts on PATH stand in for Metro, the simulator and the flows. The
// maestro stub plants a file holding the signed-up member id in the evidence dir, then the run
// crashes (the stub exits nonzero) or is stopped with SIGTERM. Either way the evidence dir must
// end with no trace of the member, the quarantine must hold the file, the exit code must keep
// the original failure, and the stub Metro and log stream processes must be gone.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { killOwned } from './owned-process.mjs'
import { fileURLToPath } from 'node:url'
import { REFRESH_PATH } from './test-store-journey.mjs'
import { scanForLeaks } from './test-store-output.mjs'

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const driver = path.join(repo, 'scripts/run-test-store-journey.mjs')

const NONE = {
  status: 'none',
  store: null,
  productId: null,
  willRenew: null,
  currentPeriodEnd: null,
  syncedAt: null,
  purchasesEnabled: true,
}

/**
 * The git stand-in a run needs, or undefined for the real git. A hung git proves rev-parse is
 * bounded, and a git printing a non-sha proves the answer is checked. Any other hang shortens
 * every side call's bound (HANG_BOUND_MS), and the real git rev-parse, loading the repository,
 * missed a 300 ms bound on a loaded machine (test_store_rev_failed in place of the hung call's
 * code, 2026-11-16), so an instant stub answers instead and the bound stays on the call that
 * hangs.
 */
/**
 * The side-call bound a hang test runs with. A hung stub sleeps 300 s, so any bound this far
 * below proves the call is bounded; 300 ms also cut off stubs that answer at once when the
 * machine was busy (2026-11-16, two of five hang tests in one gate run).
 */
const HANG_BOUND_MS = 3000

function gitStubFor(hang, git) {
  if (hang === 'git') return 'exec sleep 300'
  if (git === 'not-a-sha') return 'echo not-a-sha; exit 0'
  if (hang) return `echo ${'a'.repeat(40)}`
  return undefined
}

function writeStub(dir, name, body) {
  const file = path.join(dir, name)
  fs.writeFileSync(file, `#!/bin/sh\n${body}\n`, { mode: 0o755 })
}

function stubEntitlements(stubDir, hung) {
  let paidAt
  return {
    access: () => ({
      premium: Boolean(paidAt),
      source: paidAt ? 'subscription' : 'none',
    }),
    subscription(request, response, pathname, json) {
      if (
        pathname === '/api/v1/commerce/subscription' &&
        fs.existsSync(path.join(stubDir, 'reset-host-state'))
      ) {
        fs.appendFileSync(path.join(stubDir, 'order.log'), 'failed-host-read\n')
        return request.socket.destroy()
      }
      if (fs.existsSync(path.join(stubDir, 'planted'))) return hung.push(response)
      if (
        request.method === 'POST' &&
        pathname === REFRESH_PATH &&
        fs.existsSync(path.join(stubDir, 'purchased'))
      )
        paidAt = new Date().toISOString()
      return json(200, {
        data: paidAt
          ? {
              ...NONE,
              status: 'active',
              store: 'test_store',
              productId: 'premium_monthly',
              syncedAt: paidAt,
            }
          : NONE,
      })
    },
  }
}

/**
 * The API and Metro stand-in. Once `planted` exists, subscription reads hang. Metro answers the
 * manifest and its launch bundle, which records `bundle` in the run's order log once served, or
 * answers HTTP 500 when `bundleFails` is set.
 */
async function stubServer(t, stubDir, member, { bundleFails = false } = {}) {
  const hung = []
  const entitlement = stubEntitlements(stubDir, hung)
  const server = http.createServer((request, response) => {
    const url = new URL(request.url, 'http://stub.invalid')
    const json = (status, body) => {
      response.writeHead(status, { 'content-type': 'application/json' })
      response.end(JSON.stringify(body))
    }
    if (url.pathname === '/status') return response.end('packager-status:running')
    if (url.pathname === '/' && request.headers['expo-platform'])
      return json(200, {
        launchAsset: { url: `http://10.0.2.2:1${BUNDLE_PATH}?platform=android&dev=true` },
      })
    if (url.pathname === BUNDLE_PATH) {
      if (bundleFails) {
        response.writeHead(500)
        return response.end('SyntaxError')
      }
      return setTimeout(() => {
        fs.appendFileSync(path.join(stubDir, 'order.log'), 'bundle\n')
        response.end('bundle')
      }, 200)
    }
    if (url.pathname === '/api/health') {
      if (fs.existsSync(path.join(stubDir, 'reset-host-state'))) {
        fs.appendFileSync(
          path.join(stubDir, 'order.log'),
          request.headers.authorization ? 'health-with-auth\n' : 'health-without-auth\n'
        )
      }
      return json(200, { ok: true })
    }
    // Story 8.1: the stub is also the Supabase Auth the member is minted on, then the finish.
    if (url.pathname === '/auth/v1/admin/users')
      return json(200, { id: `auth-${member}` })
    if (url.pathname === '/auth/v1/admin/generate_link')
      return json(200, { hashed_token: 'stub-hash' })
    if (url.pathname === '/auth/v1/verify')
      return json(200, { access_token: 'stub-session', user: { id: `auth-${member}` } })
    if (url.pathname === '/api/v1/auth/signup/federated')
      return json(201, { userId: member, accountStatus: 'active' })
    if (url.pathname === '/api/v1/commerce/premium/access')
      return json(200, { data: entitlement.access() })
    if (url.pathname.startsWith('/api/v1/commerce/subscription'))
      return entitlement.subscription(request, response, url.pathname, json)
    return json(404, {})
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(
    () =>
      new Promise((resolve) => {
        for (const response of hung) response.destroy()
        server.closeAllConnections?.()
        server.close(resolve)
      })
  )
  return server.address().port
}

const BUNDLE_PATH = '/.expo/.virtual-metro-entry.bundle'

// The real minified route is fixed to 8081. Keep this driver's connections inside the fixture.
function stubMinifiedMetro(directory, port) {
  const preload = path.join(directory, 'minified-metro.mjs')
  fs.writeFileSync(
    preload,
    `
    import http from 'node:http'
    import { syncBuiltinESMExports } from 'node:module'
    function loopback(target) {
      if (!String(target).startsWith('http://127.0.0.1:8081/')) return target
      const url = new URL(target)
      url.port = ${port}
      return url
    }
    const request = http.request
    http.request = (target, ...args) => request(loopback(target), ...args)
    syncBuiltinESMExports()
    const fetch = globalThis.fetch
    globalThis.fetch = (target, ...args) => fetch(loopback(target), ...args)
  `
  )
  return preload
}

function replacementOptions(mode, base, androidHome, port) {
  if (mode !== 'replace') return { nodeArgs: [], extraArgs: [], metroPort: String(port) }
  const replacement = path.join(base, 'app-minified.apk')
  fs.writeFileSync(replacement, 'replacement app')
  const tools = path.join(androidHome, 'build-tools', '36.0.0')
  fs.mkdirSync(tools, { recursive: true })
  writeStub(tools, 'aapt2', 'exit 0')
  writeStub(
    tools,
    'apksigner',
    `echo 'Signer certificate SHA-256 digest: ${'a'.repeat(64)}'`
  )
  return {
    nodeArgs: ['--import', stubMinifiedMetro(base, port)],
    extraArgs: [
      '--over-install',
      replacement,
      '--over-install-build',
      'minifiedDebuggable',
    ],
    metroPort: '8081',
  }
}

const alive = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

function stageArtifact(artifact, { iosReceipt, bin, stubDir, fail }) {
  if (iosReceipt) {
    writeStub(bin, 'plutil', 'for file; do :; done; cat "$file"')
    writeStub(
      bin,
      'codesign',
      '[ "$1" = --display ] && printf "Signature=adhoc\\nTeamIdentifier=not set\\n" >&2\nexit 0'
    )
    const plist = JSON.stringify({
      CFBundleIdentifier: 'com.couturecast.app',
      CFBundleSupportedPlatforms: ['iPhoneSimulator'],
      CFBundleExecutable: 'CoutureCast',
      CFBundleURLTypes: [{ CFBundleURLSchemes: ['mobile'] }],
    })
    for (const directory of [artifact, path.join(stubDir, 'installed.app')]) {
      fs.mkdirSync(directory)
      fs.writeFileSync(path.join(directory, 'Info.plist'), plist)
      fs.writeFileSync(
        path.join(directory, 'CoutureCast'),
        fail === 'wrong-installed-app' && directory !== artifact
          ? 'older app'
          : 'stub app'
      )
    }
  } else fs.writeFileSync(artifact, 'stub app')
}

const iosInstallStub = `
if [ -n "$STUB_IOS_CONTAINERS" ]; then
  case "$2:$5" in
    install:)
      cp "$4/CoutureCast" "$STUB_DIR/installed.app/CoutureCast" || exit 1
      printf '%s\\n' "\${4##*/}" >> "$STUB_DIR/install.log"
      printf 'simctl-install:%s\\n' "\${4##*/}" >> "$STUB_DIR/order.log"
      exit 0 ;;
    uninstall:)
      printf 'simctl-uninstall\\n' >> "$STUB_DIR/order.log"
      exit 0 ;;
    get_app_container:data)
      count=$(wc -l < "$STUB_DIR/install.log")
      case "$STUB_IOS_CONTAINERS:$((count))" in
        purchase-changed:2|purchase-retained:3|restore-replaced:2) data=data-two ;;
        *) data=data-one ;;
      esac
      printf '%s/%s\\n' "$STUB_DIR" "$data"
      exit 0 ;;
  esac
fi`

const iosMaestroStub = `
if [ -n "$STUB_IOS_CONTAINERS" ]; then
  case "$*" in
    *purchase-success.yaml*|*restore-success.yaml*)
      touch "$STUB_DIR/purchased"
      origin=$(cat "$STUB_DIR/proxy-origin") || exit 1
      curl --noproxy 127.0.0.1 --max-time 4 -fsS -X POST "$origin${REFRESH_PATH}" >/dev/null || exit 1 ;;
  esac
  exit 0
fi`

function stageDriverArtifacts(artifact, { containers, extraArgs, ...options }) {
  const args = containers
    ? ['--verify-ios-install', '--scenario', containers.scenario, ...extraArgs]
    : extraArgs
  stageArtifact(artifact, {
    ...options,
    iosReceipt: args.includes('--verify-ios-install'),
  })
  if (!containers) return { mode: '', args }
  const { scenario, outcome } = containers
  const mode = `${scenario}-${outcome}`
  if (scenario !== 'purchase') return { mode, args }
  const replacement = path.join(path.dirname(artifact), 'Replacement.app')
  fs.cpSync(artifact, replacement, { recursive: true })
  fs.writeFileSync(path.join(replacement, 'CoutureCast'), 'replacement stub app')
  return { mode, args: [...args, '--over-install', replacement] }
}

async function runDriver(
  t,
  mode,
  platform = 'ios',
  {
    hang = '',
    fail = '',
    git = '',
    extraArgs = [],
    bundleFails = false,
    iosContainers,
    build = 'debug',
  } = {}
) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'test-store-driver-'))
  t.after(() => fs.rmSync(base, { recursive: true, force: true }))
  const bin = path.join(base, 'bin')
  const stubDir = path.join(base, 'stub')
  const androidHome = path.join(base, 'android')
  const out = path.join(base, 'evidence')
  fs.mkdirSync(bin)
  fs.mkdirSync(stubDir)
  fs.mkdirSync(path.join(androidHome, 'platform-tools'), { recursive: true })
  const member = `stub-member-${randomUUID()}`
  fs.writeFileSync(path.join(stubDir, 'member'), member)
  const port = await stubServer(t, stubDir, member, { bundleFails })
  const replacement =
    build === 'minifiedDebuggable'
      ? {
          nodeArgs: ['--import', stubMinifiedMetro(base, port)],
          extraArgs: [],
          metroPort: '8081',
        }
      : replacementOptions(mode, base, androidHome, port)
  writeStub(
    bin,
    'npx',
    [
      'echo $$ > "$STUB_DIR/metro.pid"',
      '[ -n "$STUB_IOS_CONTAINERS" ] && printf "%s\\n" "$EXPO_PUBLIC_API_BASE_URL" > "$STUB_DIR/proxy-origin"',
      'exec sleep 300',
    ].join('\n')
  )
  // STUB_HANG makes one side call hang past the driver's shortened bound.
  writeStub(
    bin,
    'xcrun',
    [
      'case "$*" in *" stream "*) echo $$ > "$STUB_DIR/stream.pid"; exec sleep 300;; esac',
      'case "$*" in *"simctl $STUB_HANG "*) exec sleep 300;; esac',
      'case "$*" in *"simctl $STUB_FAIL "*) exit 1;; esac',
      iosInstallStub,
      '[ "$2" = get_app_container ] && [ "$5" = app ] && printf "%s\\n" "$STUB_DIR/installed.app"',
      'exit 0',
    ].join('\n')
  )
  const gitStub = gitStubFor(hang, git)
  if (gitStub) writeStub(bin, 'git', gitStub)
  // adb records every reverse and reverse --remove it is asked for, one line each.
  writeStub(
    path.join(androidHome, 'platform-tools'),
    'adb',
    [
      'case "$*" in *" reverse "*) echo "$*" >> "$STUB_DIR/adb-reverse.log";; esac',
      'case "$STUB_FAIL:$*" in startup-install:*" install -r "*) echo private-startup-install-output >&2; exit 1;; esac',
      'case "$*" in *" install -r "*) for file; do :; done; echo "${file##*/}" >> "$STUB_DIR/install.log";; esac',
      'case "$*" in *" am start "*) echo "$*" >> "$STUB_DIR/launch.log";; esac',
      `if [ "$STUB_MODE" = startup-crash ]; then
        case "$*" in
          *" am start -W "*) touch "$STUB_DIR/started"; printf 'Status: ok\\nLaunchState: COLD\\nActivity: com.couturecast.app/.MainActivity\\n'; exit 0;;
          *" dumpsys activity exit-info "*)
            echo 'ACTIVITY MANAGER PROCESS EXIT INFO'
            if [ -f "$STUB_DIR/started" ]; then
              printf 'ApplicationExitInfo #0:\\n  timestamp=2026-12-04 04:00:00.000 pid=42 process=com.couturecast.app reason=4 (CRASH)\\n'
            fi
            exit 0;;
          *" dumpsys window"*) echo 'mCurrentFocus=Window{abc u0 com.android.launcher3/.Launcher}'; exit 0;;
          *" logcat "*)
            printf '%s\\n' "$*" >> "$STUB_DIR/logcat.log"
            printf '%s\\n' 'E/AndroidRuntime(  43): Process: com.couturecast.app, PID: 43' \
              'E/AndroidRuntime(  43): java.lang.AssertionError: private-wrong-pid-output' \
              'E/AndroidRuntime(  42): Process: com.couturecast.app, PID: 42' \
              'E/AndroidRuntime(  42): java.lang.RuntimeException: private-crash-output' \
              'E/AndroidRuntime(  42): Caused by: java.lang.NoSuchMethodException: private-cause-output' \
              'E/AndroidRuntime(  42):     at androidx.work.impl.WorkDatabase_Impl.<init>(Private.java:42)'
            exit 0;;
        esac
      fi`,
      'case "$*" in *" shell pm path "*) echo package:/stub/base.apk; exit 0;; esac',
      'case "$*" in *"GET /api/health"*) printf "HTTP/1.1 200 OK\\r\\n\\r\\nprivate-probe-body"; exit 0;; esac',
      // The Maestro driver packages exist while $STUB_DIR/driver does (the maestro stub installs it).
      'case "$*" in *" pm uninstall "*) rm -f "$STUB_DIR/driver"; exit 0;; esac',
      'case "$*" in *" pm list packages "*) [ -f "$STUB_DIR/driver" ] && printf "package:dev.mobile.maestro\\npackage:dev.mobile.maestro.test\\n"; exit 0;; esac',
      'case "$*" in *" pm list instrumentation"*) [ -f "$STUB_DIR/driver" ] && echo "instrumentation:dev.mobile.maestro.test/androidx.test.runner.AndroidJUnitRunner (target=dev.mobile.maestro)"; exit 0;; esac',
      'case "$*" in *" $STUB_HANG "*) exec sleep 300;; esac',
      'case "$*" in *" $STUB_FAIL "*) exit 1;; esac',
      'exit 0',
    ].join('\n')
  )
  writeStub(
    bin,
    'maestro',
    [
      'touch "$STUB_DIR/driver"',
      'echo "$*" >> "$STUB_DIR/maestro-args.log"',
      'case "$*" in *hierarchy*) echo \'{"attributes":{"resource-id":"live-font-env-root~0.81.5~light~ltr~3~en-US"},"children":[{"attributes":{"resource-id":"android:id/aerr_wait","text":"Wait"}}]}\'; exit 0;; esac',
      'echo maestro >> "$STUB_DIR/order.log"',
      iosMaestroStub,
      '[ "$STUB_MODE" = paid-read-reset ] && { case "$*" in *assert-entitled.yaml*) touch "$STUB_DIR/reset-host-state";; esac; }',
      'case "$STUB_MODE" in replace|paid-read-reset) case "$*" in *purchase-success.yaml*) touch "$STUB_DIR/purchased"; proxy=$(awk -v metro="tcp:$STUB_METRO_PORT" \'/reverse tcp:/ && $4 != metro { sub(/^tcp:/,"",$4); print $4; exit }\' "$STUB_DIR/adb-reverse.log"); curl --noproxy 127.0.0.1 --max-time 4 -fsS -X POST "http://127.0.0.1:$proxy' +
        REFRESH_PATH +
        '" >/dev/null || exit 1;; esac; exit 0;; esac',
      'case "$STUB_MODE" in restore-read-reset) case "$*" in *open-premium.yaml*) if [ "$(wc -l < "$STUB_DIR/install.log")" -gt 1 ]; then touch "$STUB_DIR/reset-host-state"; fi;; esac; exit 0;; esac',
      // A flow that fails on its own, as the open step did in android-native run 46815846004.
      '[ "$STUB_MODE" = fail ] && { for n in 1 2 3 4 5; do echo "    Tap on id: filler-$n... COMPLETED"; done; echo "    Assert that id: tab-home is visible... FAILED"; exit 1; }',
      'printf \'{"u":"%s"}\' "$(cat "$STUB_DIR/member")" > "$STUB_EVIDENCE/leak.json"',
      'touch "$STUB_DIR/planted"',
      '[ "$STUB_MODE" = crash ] && exit 1',
      'exit 0',
    ].join('\n')
  )
  const secrets = path.join(base, '.env.local')
  fs.writeFileSync(
    secrets,
    [
      'EXPO_PUBLIC_REVENUECAT_TEST_STORE_API_KEY=test_stubkey000000',
      'REVENUECAT_SECRET_API_KEY=sk_stub',
      `SUPABASE_URL=http://127.0.0.1:${port}`,
      'SUPABASE_SERVICE_ROLE_KEY=stub-service-role',
      'SUPABASE_ANON_KEY=stub-anon',
      '',
    ].join('\n')
  )
  const artifact = path.join(
    base,
    platform === 'ios' ? 'CoutureCast.app' : 'app-debug.apk'
  )
  const staged = stageDriverArtifacts(artifact, {
    bin,
    stubDir,
    fail,
    extraArgs,
    containers: iosContainers,
  })
  const child = spawn(
    process.execPath,
    [
      ...replacement.nodeArgs,
      driver,
      ...['--platform', platform, '--device', 'stub-device', '--build', build],
      ...['--server', 'local', '--api-url', `http://127.0.0.1:${port}`],
      ...['--metro-port', replacement.metroPort, '--proxy-port', '0'],
      ...['--artifact', artifact, '--secrets-env', secrets, '--out', out],
      ...(hang ? ['--spawn-timeout-ms', String(HANG_BOUND_MS)] : []),
      ...replacement.extraArgs,
      ...staged.args,
    ],
    {
      cwd: repo,
      env: {
        ...process.env,
        PATH: `${bin}${path.delimiter}${process.env.PATH}`,
        ANDROID_HOME: androidHome,
        // A real ~/.maestro/sessions must not hold a stub device (Antigravity r29).
        HOME: base,
        STUB_DIR: stubDir,
        STUB_EVIDENCE: out,
        STUB_MODE: mode,
        STUB_IOS_CONTAINERS: staged.mode,
        STUB_METRO_PORT: replacement.metroPort,
        STUB_HANG: hang || 'none-hangs',
        STUB_FAIL: fail || 'none-fails',
      },
    }
  )
  const stubPids = () =>
    ['metro.pid', 'stream.pid']
      .map((name) => path.join(stubDir, name))
      .filter((file) => fs.existsSync(file))
      .map((file) => Number(fs.readFileSync(file, 'utf8')))
  // A failing test leaves nothing running: the driver and every stub it started.
  t.after(() => {
    // The driver is a direct child: child.kill does nothing once Node has reaped it. The stubs'
    // pids come from files, so only a live process still running the stub's sleep is killed.
    child.kill('SIGKILL')
    for (const pid of stubPids()) killOwned(pid, 'sleep 300')
  })
  let stdout = ''
  let stderr = ''
  let exited = false
  child.stdout.on('data', (chunk) => (stdout += chunk))
  child.stderr.on('data', (chunk) => (stderr += chunk))
  const closed = new Promise((resolve) =>
    child.on('close', (code) => {
      exited = true
      resolve(code)
    })
  )
  if (mode === 'sigterm') {
    // Once the leak is planted the driver waits on a subscription read that never answers.
    // The wait ends early if the driver already exited, so a broken run fails fast.
    const deadline = Date.now() + 60_000
    while (
      !exited &&
      !fs.existsSync(path.join(stubDir, 'planted')) &&
      Date.now() < deadline
    )
      await new Promise((resolve) => setTimeout(resolve, 100))
    if (!exited) {
      await new Promise((resolve) => setTimeout(resolve, 500))
      child.kill('SIGTERM')
    }
  }
  const code = await closed
  const reverseLog = path.join(stubDir, 'adb-reverse.log')
  const adbRecords = (name) => {
    const file = path.join(stubDir, `${name}.log`)
    return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n') : []
  }
  return {
    code,
    stdout,
    stderr,
    out,
    member,
    pids: stubPids(),
    installs: adbRecords('install'),
    launches: adbRecords('launch'),
    logcat: adbRecords('logcat'),
    reverse: fs.existsSync(reverseLog) ? fs.readFileSync(reverseLog, 'utf8') : '',
    order: fs.existsSync(path.join(stubDir, 'order.log'))
      ? fs.readFileSync(path.join(stubDir, 'order.log'), 'utf8').trim().split('\n')
      : [],
    maestroArgs: fs.existsSync(path.join(stubDir, 'maestro-args.log'))
      ? fs.readFileSync(path.join(stubDir, 'maestro-args.log'), 'utf8').trim().split('\n')
      : [],
  }
}

/**
 * Resolves true once `pid` has exited, or false at the deadline. A stub that got SIGTERM can
 * outlive the driver's close by a moment on a loaded runner (TEA r18), so one check is not proof.
 */
export async function goneWithin(pid, timeoutMs = 5_000) {
  const deadline = Date.now() + timeoutMs
  while (alive(pid)) {
    if (Date.now() >= deadline) return false
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  return true
}

async function assertCleaned({ out, member, pids, stderr }) {
  assert.deepEqual(scanForLeaks(out, [member]), [], stderr)
  assert.ok(!fs.existsSync(path.join(out, 'leak.json')))
  const quarantine = path.join(`${out}.private`, 'quarantine')
  const held = fs
    .readdirSync(quarantine)
    .some((entry) => fs.existsSync(path.join(quarantine, entry, 'leak.json')))
  assert.ok(held, 'the quarantine holds the planted file')
  for (const pid of pids)
    assert.equal(await goneWithin(pid), true, `stub process ${pid} is gone`)
}

function predecessorCheckout(t) {
  const checkout = fs.mkdtempSync(path.join(os.tmpdir(), 'test-store-dirty-predecessor-'))
  t.after(() => fs.rmSync(checkout, { recursive: true, force: true }))
  const git = (...args) =>
    execFileSync('git', args, { cwd: checkout, encoding: 'utf8' }).trim()
  git('init', '-q')
  fs.writeFileSync(path.join(checkout, '.gitignore'), 'android/\n')
  fs.writeFileSync(path.join(checkout, 'entry.js'), 'export const source = "built"\n')
  git('add', '.gitignore', 'entry.js')
  git(
    '-c',
    'user.name=Test fixture',
    '-c',
    'user.email=test@example.invalid',
    '-c',
    'commit.gpgsign=false',
    'commit',
    '-qm',
    'base'
  )
  return { checkout, revision: git('rev-parse', 'HEAD') }
}

for (const dirtyFile of ['entry.js', '_layout.android.tsx'])
  test(`a predecessor with changed or untracked ${dirtyFile} cannot serve Metro`, async (t) => {
    const { checkout, revision } = predecessorCheckout(t)
    fs.writeFileSync(path.join(checkout, dirtyFile), 'export const source = "edited"\n')
    const result = await runDriver(t, 'fail', 'android', {
      extraArgs: ['--build-sha', revision, '--base-metro-root', checkout],
    })
    assert.equal(result.code, 1)
    assert.match(result.stderr, /test_store_base_metro_dirty/)
    assert.deepEqual(result.order, [])
    assert.deepEqual(result.pids, [])
  })

test('ignores generated Android output when checking predecessor sources', async (t) => {
  const { checkout, revision } = predecessorCheckout(t)
  fs.mkdirSync(path.join(checkout, 'android'))
  fs.writeFileSync(
    path.join(checkout, 'android', 'generated.txt'),
    'generated native output'
  )
  const result = await runDriver(t, 'fail', 'android', {
    extraArgs: ['--build-sha', revision, '--base-metro-root', checkout],
  })
  // The fixture already holds the arranged Metro port, so it reaches the separate port guard.
  assert.match(result.stdout, /test_store_metro_port_unavailable/, result.stderr)
  assert.doesNotMatch(result.stderr, /test_store_base_metro_dirty/)
})

test('refuses a restore request that also asks for an over-install', async (t) => {
  const result = await runDriver(t, 'fail', 'android', {
    extraArgs: ['--scenario', 'restore', '--over-install', 'replacement.apk'],
  })
  assert.equal(result.code, 1)
  assert.match(result.stderr, /test_store_restore_over_install_unsupported/)
  assert.deepEqual(result.installs, [])
  assert.deepEqual(result.pids, [])
})

for (const [scenario, mode, failedStep, passedStep, lastFlow, missing] of [
  [
    'purchase',
    'paid-read-reset',
    'paid-controls',
    'purchase-success',
    'assert-entitled',
    ['reinstall-entitled'],
  ],
  [
    'restore',
    'restore-read-reset',
    'reinstall',
    'purchase-unsynced',
    'open-premium',
    ['restore-rejected', 'restore-success'],
  ],
]) {
  test(`diagnoses a failed ${failedStep} host read after the device assertion without a retry`, async (t) => {
    const result = await runDriver(t, mode, 'android', {
      extraArgs: ['--scenario', scenario],
    })
    assert.equal(result.code, 1, result.stderr)
    const report = JSON.parse(
      fs.readFileSync(
        path.join(result.out, `test-store-android-debug-local-${scenario}.json`),
        'utf8'
      )
    )
    assert.equal(report.records.find(({ step }) => step === passedStep).pass, true)
    assert.deepEqual(report.verdict.failed, [failedStep])
    assert.deepEqual(report.verdict.missing, missing)
    const failure = report.records.at(-1)
    assert.equal(failure.error, 'fetch failed')
    assert.equal(failure.message, 'fetch failed')
    const { origin, reads, health } = failure.diagnostics.hostServerState
    assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/)
    assert.deepEqual(health, {
      route: '/api/health',
      httpStatus: 200,
      transportCode: null,
    })
    assert.deepEqual(
      reads.map(({ route }) => route),
      ['/api/v1/commerce/subscription', '/api/v1/commerce/premium/access']
    )
    assert.equal(reads[0].outcome, 'failure')
    assert.ok(['UND_ERR_SOCKET', 'ECONNRESET'].includes(reads[0].transportCode))
    assert.equal(typeof reads[0].elapsedMs, 'number')
    assert.ok(result.maestroArgs.at(-1).endsWith('/' + lastFlow + '.yaml'))
    assert.deepEqual(
      result.order.filter(
        (event) => event.startsWith('failed-host-read') || event.startsWith('health-with')
      ),
      ['failed-host-read', 'health-without-auth']
    )
    assert.deepEqual(scanForLeaks(result.out, [result.member]), [])
  })
}

test(
  'captures the first minified replacement launch and reinstalls the active replacement',
  { timeout: 20_000 },
  async (t) => {
    const result = await runDriver(t, 'replace', 'android')
    assert.match(result.stdout, /"verdict":\{"pass":true/, result.stderr)
    assert.equal(result.launches.length, 3)
    assert.match(
      result.launches[1],
      /am start -W -n com\.couturecast\.app\/\.MainActivity$/
    )
    assert.match(result.launches[2], /am start -n com\.couturecast\.app\/\.MainActivity$/)
    assert.deepEqual(result.installs, [
      'app-debug.apk',
      'app-minified.apk',
      'app-minified.apk',
    ])
  }
)

test('the driver crashing mid-run quarantines the planted leak and keeps the failure', async (t) => {
  const result = await runDriver(t, 'crash')
  assert.equal(result.code, 1, result.stderr)
  assert.equal(result.pids.length, 2, 'Metro and the log stream both started')
  // The run's own failure is reported before any evidence write: the open step's command failed.
  assert.match(result.stdout, /"failed":\["open"\]/)
  assert.match(result.stdout, /test_store_command_failed/)
  assert.match(result.stderr, /test_store_evidence_leak/)
  assert.ok(!result.stdout.includes(result.member))
  // TEA (Story 6.15): on iOS the first call pins this simulator's runner port and starts the
  // runner with --no-reinstall-driver, so it outlives the call (scripts/lib/maestro-driver-sync.mjs).
  assert.match(
    result.maestroArgs[0],
    /^--device stub-device --driver-host-port 17[2-4]\d\d (?:test|hierarchy) --no-reinstall-driver /
  )
  await assertCleaned(result)
})

test('SIGTERM mid-run exits 143 with the leak quarantined and Metro and the log stream stopped', async (t) => {
  const result = await runDriver(t, 'sigterm')
  assert.equal(result.code, 143, result.stderr)
  assert.equal(result.pids.length, 2, 'Metro and the log stream both started')
  await assertCleaned(result)
})

/** A shell that exits `delay` seconds after SIGTERM, or never (it ignores SIGTERM). */
function lingering(t, delay) {
  const trap = delay === null ? "trap '' TERM" : `trap 'sleep ${delay}; exit 0' TERM`
  const child = spawn('sh', ['-c', `${trap}; while :; do sleep 0.05; done`], {
    stdio: 'ignore',
  })
  t.after(() => child.kill('SIGKILL'))
  return child
}

test('the gone check polls: a stub exiting 1 s after SIGTERM passes, one that never exits fails', async (t) => {
  const slow = lingering(t, 1)
  await new Promise((resolve) => setTimeout(resolve, 200))
  slow.kill('SIGTERM')
  // A single check right away still sees it.
  assert.equal(alive(slow.pid), true)
  assert.equal(await goneWithin(slow.pid), true)
  const stuck = lingering(t, null)
  await new Promise((resolve) => setTimeout(resolve, 200))
  stuck.kill('SIGTERM')
  const started = Date.now()
  assert.equal(await goneWithin(stuck.pid, 1_500), false)
  assert.ok(Date.now() - started >= 1_500)
})

test('iOS verification records the exact installed app before beginning the Test Store steps', async (t) => {
  const result = await runDriver(t, 'fail', 'ios', {
    extraArgs: ['--verify-ios-install'],
  })
  assert.equal(result.code, 1, result.stderr)
  assert.ok(result.pids.length > 0, 'the verified app proceeded to Metro')
  const proof = JSON.parse(
    fs.readFileSync(
      path.join(result.out, 'test-store-ios-debug-local-purchase.json'),
      'utf8'
    )
  ).iosInstall
  assert.equal(proof.appId, 'com.couturecast.app')
  assert.match(proof.artifactSha256, /^[a-f0-9]{64}$/)
  assert.equal(proof.installedSha256, proof.artifactSha256)
  assert.equal(proof.signedSimulatorApp, true)
  assert.equal(proof.signing, 'simulator-ad-hoc')
  assert.deepEqual(scanForLeaks(result.out, [result.member]), [])
  for (const pid of result.pids) assert.equal(await goneWithin(pid), true)
})

test('iOS verification stops before Metro when simctl reports a different installed app', async (t) => {
  const result = await runDriver(t, 'crash', 'ios', {
    extraArgs: ['--verify-ios-install'],
    fail: 'wrong-installed-app',
  })
  assert.equal(result.code, 1, result.stderr)
  assert.match(result.stderr, /test_store_ios_installed_app_mismatch/)
  assert.deepEqual(result.pids, [])
})

for (const { scenario, step, positive, negative, error, artifact } of [
  {
    scenario: 'purchase',
    step: 'over-install',
    positive: 'retained',
    negative: 'changed',
    error: 'test_store_ios_container_not_retained',
    artifact: 'Replacement.app',
  },
  {
    scenario: 'restore',
    step: 'reinstall',
    positive: 'replaced',
    negative: 'retained',
    error: 'test_store_ios_container_not_replaced',
    artifact: 'CoutureCast.app',
  },
]) {
  const runContainerJourney = async (t, outcome) => {
    const result = await runDriver(t, 'ios-container', 'ios', {
      iosContainers: { scenario, outcome },
    })
    const reportFile = path.join(
      result.out,
      `test-store-ios-debug-local-${scenario}.json`
    )
    const report = JSON.parse(fs.readFileSync(reportFile, 'utf8'))
    assert.doesNotMatch(JSON.stringify(report), /data-(?:one|two)/)
    assert.deepEqual(scanForLeaks(result.out, [result.member]), [])
    return { result, report }
  }
  test(
    `iOS ${step} proves the data container was ${positive}`,
    { timeout: 20_000 },
    async (t) => {
      const { result, report } = await runContainerJourney(t, positive)
      assert.equal(report.verdict.pass, true, JSON.stringify(report.verdict))
      const { install } = report.records.find((record) => record.step === step)
      assert.equal(install.dataContainer, positive)
      assert.equal(install.artifact, artifact)
      assert.equal(install.signing, 'simulator-ad-hoc')
      assert.match(install.artifactSha256, /^[a-f0-9]{64}$/)
      assert.equal(install.installedSha256, install.artifactSha256)
      assert.equal(
        install.artifactSha256 === report.iosInstall.artifactSha256,
        scenario === 'restore'
      )
      const following = scenario === 'purchase' ? 'reinstall-entitled' : 'restore-success'
      assert.equal(report.records.find((record) => record.step === following)?.pass, true)
      const initial = ['simctl-uninstall', 'simctl-install:CoutureCast.app']
      const second = `simctl-install:${artifact}`
      assert.deepEqual(
        result.order.filter((event) => event.startsWith('simctl-')),
        scenario === 'purchase'
          ? [...initial, second, 'simctl-uninstall', second]
          : [...initial, 'simctl-uninstall', second]
      )
    }
  )
  test(
    `iOS ${step} fails when the data container was ${negative}`,
    { timeout: 20_000 },
    async (t) => {
      const { result, report } = await runContainerJourney(t, negative)
      assert.equal(result.code, 1, result.stderr)
      assert.deepEqual(report.verdict.failed, [step])
      assert.deepEqual(
        report.verdict.missing,
        scenario === 'purchase'
          ? ['reinstall-entitled']
          : ['restore-rejected', 'restore-success']
      )
      assert.equal(report.records.at(-1).error, error)
      assert.deepEqual(result.installs, ['CoutureCast.app', artifact])
    }
  )
}

// Antigravity r18 C30: Android removes the adb reverse of the proxy port it really bound.
test('Android: the crash path removes the reverse of the actual proxy and Metro ports', async (t) => {
  const result = await runDriver(t, 'crash', 'android')
  assert.equal(result.code, 1, result.stderr)
  assert.equal(result.pids.length, 1, 'Metro started')
  const lines = result.reverse.trim().split('\n')
  const added = lines
    .filter((line) => !line.includes('--remove') && !line.includes('--list'))
    .map((line) => line.split(' ').at(-1))
  const removed = lines
    .filter((line) => line.includes('--remove'))
    .map((line) => line.split(' ').at(-1))
  // The proxy bound a real port for --proxy-port 0; the remove names that port, never tcp:0.
  // The launch adds both reverses and every flow re-asserts them (PR 347 android-native
  // 46888297250), so each port is added more than once and removed exactly once.
  assert.equal(new Set(added).size, 2, result.reverse)
  assert.ok(!added.includes('tcp:0'))
  assert.deepEqual([...removed].sort(), [...new Set(added)].sort())
  // A failed flow reads the reverse list into its evidence (ports only).
  assert.ok(
    lines.some((line) => line.endsWith('reverse --list')),
    result.reverse
  )
  // TEA: Maestro keeps the driver it installed; the flow pins the driver port.
  assert.ok(result.maestroArgs.length > 0)
  for (const args of result.maestroArgs) assert.match(args, /--no-reinstall-driver/)
  assert.ok(
    result.maestroArgs
      .filter((args) => / test /.test(args))
      .every((args) => args.includes('--driver-host-port 17001'))
  )
  await assertCleaned(result)
})

// Antigravity r21 (1): each bounded side call that hangs fails the run with its own code.
for (const [platform, hang, code, where] of [
  ['ios', 'git', 'test_store_rev_failed', 'stderr'],
  ['ios', 'uninstall', 'test_store_uninstall_failed', 'stderr'],
  ['android', 'uninstall', 'test_store_uninstall_failed', 'stderr'],
  ['ios', 'terminate', 'test_store_stop_failed', 'stdout'],
  ['android', 'force-stop', 'test_store_stop_failed', 'stdout'],
])
  test(`${platform}: a hung ${hang} fails the run as ${code}`, async (t) => {
    const result = await runDriver(t, 'crash', platform, { hang })
    assert.notEqual(result.code, 0)
    assert.match(result[where], new RegExp(code), `${result.stdout}\n${result.stderr}`)
    for (const pid of result.pids)
      assert.equal(await goneWithin(pid), true, `stub process ${pid} is gone`)
  })

// Antigravity r22 (4): rev-parse that exits 0 with no sha still fails the run.
test('git rev-parse printing a non-sha fails the run as test_store_rev_failed', async (t) => {
  const result = await runDriver(t, 'crash', 'ios', { git: 'not-a-sha' })
  assert.equal(result.code, 1)
  assert.match(result.stderr, /test_store_rev_failed/)
})

// Antigravity r22 (2): force-stop exits 0 either way, so a nonzero is a device failure; simctl
// terminate exits nonzero for an app that is not running, which is fine.
test('android: a nonzero force-stop fails the step as test_store_stop_failed', async (t) => {
  const result = await runDriver(t, 'crash', 'android', { fail: 'force-stop' })
  assert.notEqual(result.code, 0)
  assert.match(result.stdout, /test_store_stop_failed/)
})

test('ios: a nonzero simctl terminate is tolerated and the run goes on to its flow', async (t) => {
  const result = await runDriver(t, 'crash', 'ios', { fail: 'terminate' })
  assert.equal(result.code, 1)
  assert.doesNotMatch(result.stdout, /test_store_stop_failed/)
  // The open step reached maestro, which the crash stub fails.
  assert.match(result.stdout, /test_store_command_failed/)
})

// Antigravity r22 (1): the option is checked before anything runs.
for (const value of ['0', 'abc', '-5', '1.5', '9007199254740993'])
  test(`--spawn-timeout-ms ${value} fails as test_store_spawn_timeout_invalid`, async (t) => {
    const result = await runDriver(t, 'crash', 'ios', {
      extraArgs: ['--spawn-timeout-ms', value],
    })
    assert.equal(result.code, 1)
    // The option itself is refused, as given: not a NaN or a rounded number further on.
    assert.ok(
      result.stderr.includes(`test_store_spawn_timeout_invalid: ${value}`),
      result.stderr
    )
    assert.deepEqual(result.pids, [])
  })

// Learning path Step 111: Expo SDK 55 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-111-expo-sdk-55-upgrade
// android-native run 46815846004: every Test Store leg's open step waited on tab-home while a
// cold Metro built the launch bundle. The driver builds it before any flow runs.
for (const platform of ['android', 'ios'])
  test(`${platform}: Metro has served the launch bundle before the first flow runs`, async (t) => {
    const result = await runDriver(t, 'crash', platform)
    assert.equal(result.code, 1, result.stderr)
    assert.deepEqual(
      result.order.slice(0, 2),
      ['bundle', 'maestro'],
      result.order.join(',')
    )
    assert.match(result.stdout, /"failed":\["open"\]/)
  })

test('a launch bundle Metro cannot build fails the preflight before any flow', async (t) => {
  const result = await runDriver(t, 'crash', 'android', { bundleFails: true })
  assert.equal(result.code, 1, result.stderr)
  assert.match(result.stdout, /"failed":\["preflight"\]/)
  assert.match(result.stdout, /test_store_metro_bundle_unavailable/)
  assert.deepEqual(result.maestroArgs, [])
  for (const pid of result.pids)
    assert.equal(await goneWithin(pid), true, `stub process ${pid} is gone`)
})

for (const [step, options, missing] of [
  ['install', { fail: 'startup-install' }, ['preflight', 'startup']],
  ['preflight', { bundleFails: true }, ['startup']],
]) {
  test(`startup-only ${step} failure leaves a closed report and never launches`, async (t) => {
    const result = await runDriver(t, 'crash', 'android', {
      ...options,
      build: 'minifiedDebuggable',
      extraArgs: ['--startup-only'],
    })
    const code = `test_store_startup_${step}_failed`
    const reportJson = fs.readFileSync(
      path.join(result.out, 'test-store-android-minifiedDebuggable-local-startup.json'),
      'utf8'
    )
    const report = JSON.parse(reportJson)
    assert.equal(result.code, 1)
    assert.equal(report.startupOnly, true)
    assert.deepEqual(report.steps, ['install', 'preflight', 'startup'])
    assert.deepEqual(report.verdict, { pass: false, failed: [step], missing })
    assert.deepEqual(report.records.at(-1), { step, pass: false, error: code })
    assert.match(result.stdout, new RegExp(code))
    assert.doesNotMatch(
      `${result.stdout}\n${result.stderr}\n${reportJson}`,
      /private-startup-install-output|stub bundle fails|private-probe-body/
    )
    assert.deepEqual(result.launches, [])
    assert.deepEqual(result.maestroArgs, [])
    assert.equal(fs.existsSync(path.join(`${result.out}.private`, 'device.log')), false)
  })
}

test('startup-only crash projects the launched app PID without exporting logcat', async (t) => {
  const result = await runDriver(t, 'startup-crash', 'android', {
    build: 'minifiedDebuggable',
    extraArgs: ['--startup-only'],
  })
  const reportJson = fs.readFileSync(
    path.join(result.out, 'test-store-android-minifiedDebuggable-local-startup.json'),
    'utf8'
  )
  const report = JSON.parse(reportJson)
  assert.equal(result.code, 1)
  assert.deepEqual(report.verdict, { pass: false, failed: ['startup'], missing: [] })
  const startup = report.records.at(-1)
  assert.equal(startup.step, 'startup')
  assert.equal(startup.startup.focusedActivity, 'launcher')
  assert.equal(startup.startup.exit.pid, 42)
  assert.equal(startup.startup.exit.reason, 4)
  assert.deepEqual(startup.signature, {
    exceptionClass: 'java.lang.NoSuchMethodException',
    frame: 'androidx.work.impl.WorkDatabase_Impl.<init>',
  })
  assert.deepEqual(result.launches, [
    '-s stub-device shell am start -W -n com.couturecast.app/.MainActivity',
  ])
  assert.deepEqual(result.logcat, [
    '-s stub-device logcat -b crash -d --pid=42 -v brief -t 200',
  ])
  assert.deepEqual(result.maestroArgs, [])
  assert.doesNotMatch(
    `${result.stdout}\n${result.stderr}\n${reportJson}`,
    /private-(wrong-pid|crash|cause)-output|Private\.java/
  )
  assert.equal(fs.existsSync(path.join(`${result.out}.private`, 'device.log')), false)
})

test('a failed flow leaves its Maestro tail and the screen in the uploaded evidence', async (t) => {
  const result = await runDriver(t, 'fail', 'android')
  assert.equal(result.code, 1, result.stderr)
  const report = JSON.parse(
    fs.readFileSync(
      path.join(result.out, 'test-store-android-debug-local-purchase.json'),
      'utf8'
    )
  )
  const open = report.records.find((record) => record.step === 'open')
  assert.equal(open.error, 'test_store_command_failed')
  assert.match(report.apiProbe.origin, /^http:\/\/127\.0\.0\.1:\d+$/)
  assert.deepEqual(report.apiProbe, {
    route: '/api/health',
    origin: report.apiProbe.origin,
    httpStatus: 200,
  })
  assert.doesNotMatch(JSON.stringify(report), /private-probe-body/)
  assert.equal(
    open.diagnostics.maestroTail.at(-1),
    '    Assert that id: tab-home is visible... FAILED'
  )
  assert.equal(open.diagnostics.maestroTail.length, 6)
  // Redacted like any message: the dotted version reads as a token.
  assert.deepEqual(open.diagnostics.screen.ids, [
    'live-font-env-root~<redacted>~light~ltr~3~en-US',
    'android:id/aerr_wait',
  ])
  assert.deepEqual(open.diagnostics.screen.labels, ['Wait'])
  // The report is written whether or not this checkout is clean enough for the build manifest;
  // a dirty one still fails the run, after the report.
  assert.ok(
    report.manifests.length === 1 ||
      report.manifestError === 'evidence_manifest_dirty_inputs',
    JSON.stringify(report.manifests)
  )
  // The screen was read after the flow failed.
  assert.match(result.maestroArgs.at(-1), / hierarchy /)
  assert.deepEqual(scanForLeaks(result.out, [result.member]), [])
})

test('a build manifest that cannot be written still leaves the report, and fails the run', async (t) => {
  // An over-install artifact that does not exist: its hash, and so its manifest, fails.
  const result = await runDriver(t, 'fail', 'android', {
    extraArgs: ['--over-install', path.join(os.tmpdir(), `missing-${randomUUID()}.apk`)],
  })
  assert.equal(result.code, 1, result.stderr)
  const report = JSON.parse(
    fs.readFileSync(
      path.join(result.out, 'test-store-android-debug-local-purchase.json'),
      'utf8'
    )
  )
  assert.match(report.manifestError, /^(ENOENT|evidence_manifest_dirty_inputs)$/)
  assert.deepEqual(report.verdict.failed, ['open'])
  assert.ok(report.records.find((record) => record.step === 'open').diagnostics)
  assert.match(result.stderr, /ENOENT|evidence_manifest_dirty_inputs/)
})
