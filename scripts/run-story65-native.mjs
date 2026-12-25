#!/usr/bin/env node
// Learning path Step 119: Expo SDK 56 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-119-expo-sdk-56-upgrade
// Story 6.5 owner: N1/N2 native acceptance runner for the isolated com.couturecast.story65 build.

/**
 * Drives real native identity and OS notification taps against an owned harness.
 *
 * The harness directory (for example repairs/c-doc) supplies the isolated API, UUID
 * database, local Auth proxy and public build environment. Commands:
 *
 *   prepare                       provision accounts and community targets
 *   open                          point a freshly installed dev client at the owned Metro
 *   signin  --account <label>     real sign-in UI with real verifyNativeOtp
 *   tap     --case <case>         present an OS notification and tap it in the OS UI
 *   permission --case <case>      denied | granted | revoked through the OS
 *
 * Boundaries:
 * - The local Auth Admin credential stays in this Node process. It never reaches Metro, the
 *   app, Maestro or an artifact.
 * - Each OTP reaches Maestro only as MAESTRO_OTP in the child environment. That Maestro run's
 *   debug output goes to a private 0700 directory, is redacted into the evidence log and is
 *   then deleted.
 * - Android presents notifications through the debug-only fixture deep link, and iOS through
 *   `simctl push`. Both only schedule. The proof is the Maestro tap on the presented OS
 *   notification, followed by the destination assertion.
 */
import { spawn, spawnSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { launchLogLines } from './lib/story65-launch-log.mjs'
import { fileURLToPath } from 'node:url'
import { createClient } from '@supabase/supabase-js'
import { config as loadEnv } from 'dotenv'
import pg from 'pg'
import {
  MAESTRO_PINNED_VERSION,
  resolveAdb,
  resolveMaestroBin,
} from './maestro-version.mjs'
import { runPrivateFlow } from './lib/maestro-closed-trace.mjs'
import { tapRequestRecord, tapRequestsFile } from './lib/story65-tap-requests.mjs'
import { OPEN_FAILURE_FILE, openFailure } from './lib/story65-open-failure.mjs'
import { finishSignupWithRetry } from './lib/story65-signup-retry.mjs'
import { syntheticEmail } from './lib/synthetic-account.mjs'
import { androidReversePorts } from './lib/story68-native-safety.mjs'
import {
  androidLifecycleHolds,
  resumedActivityPackage,
} from './lib/story65-android-lifecycle.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const flows = path.join(root, 'maestro', 'story65')
const appId = 'com.couturecast.story65'
const notificationBody = 'Your post has new engagement.'

const args = parseArgs(process.argv.slice(2))
const harness = path.resolve(requireArg('harness'))
const platform = requireArg('platform')
if (!['android', 'ios'].includes(platform))
  throw new Error('--platform must be android or ios')
// Story 8.8: the tools come from the environment or PATH (scripts/maestro-version.mjs), so the
// runner works on a hosted runner as well as a developer machine. adb is Android-only.
const adbPath = platform === 'android' ? resolveAdb(process.env) : null
const maestroPath = resolveMaestroBin(process.env)
const device =
  platform === 'android'
    ? (args.device ?? 'emulator-5580')
    : readJson(path.join(harness, 'ios-simulator.json')).udid
const evidence = path.join(harness, 'native', platform)
fs.mkdirSync(evidence, { recursive: true })
const statePath = path.join(evidence, 'state.json')

const owned = readJson(path.join(harness, 'owned-env.json'))
const publicEnv = readJson(path.join(harness, 'public-build-env.json'))
const authHarness = readJson(path.join(harness, 'auth-harness.json'))
if (!/^\/tea_community_[a-f0-9]{32}$/.test(new URL(owned.DATABASE_URL).pathname))
  throw new Error('An isolated UUID database is required.')
// The owned API is the one the build was made against, and Metro is the harness's own: the
// Story 6.5 harness used 4077 and 8088, the CI runtime (scripts/ci/story65-native-journeys.mjs)
// reuses the Story 6.8 services on 4088 and 8089. Both stay on loopback.
const api = loopbackOrigin(publicEnv.EXPO_PUBLIC_API_BASE_URL ?? 'http://127.0.0.1:4077')
const metroUrl = loopbackOrigin(
  args.metro ?? process.env.STORY65_METRO_URL ?? 'http://127.0.0.1:8088'
)
const devClientUrl = `exp+couture-cast://expo-development-client/?url=${encodeURIComponent(metroUrl)}`
const authProxyPort = Number(new URL(authHarness.proxyUrl).port)

const strings = Object.fromEntries(
  ['en-US', 'es-419', 'fr-FR'].map((locale) => {
    const json = readJson(path.join(root, 'apps/mobile/assets/locales', `${locale}.json`))
    return [locale, json]
  })
)

function parseArgs(argv) {
  const parsed = { _: [] }
  for (let index = 0; index < argv.length; index++) {
    const value = argv[index]
    if (value.startsWith('--')) parsed[value.slice(2)] = argv[++index]
    else parsed._.push(value)
  }
  return parsed
}

function loopbackOrigin(value) {
  const url = new URL(value)
  if (!['127.0.0.1', 'localhost'].includes(url.hostname))
    throw new Error(`The native harness needs loopback origins, got ${url.origin}`)
  return url.origin
}

function requireArg(name) {
  if (!args[name]) throw new Error(`--${name} is required`)
  return args[name]
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'))
}

function writeJson(file, value) {
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`)
}

function log(event, detail = {}) {
  console.log(
    JSON.stringify({ at: new Date().toISOString(), platform, event, ...detail })
  )
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function waitFor(description, probe, { timeout = 30_000, interval = 500 } = {}) {
  const deadline = Date.now() + timeout
  for (;;) {
    const value = await probe()
    if (value) return value
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${description}`)
    await sleep(interval)
  }
}

/**
 * `--invert outcome` expects the opposite of every claim a case asserts, and `--invert
 * dialog` skips the reset that makes the OS ask for notification permission. Either run
 * must exit red: it is the proof that the case's assertions can fail at all.
 */
const invert = args.invert ?? null
if (invert && !['outcome', 'dialog'].includes(invert))
  throw new Error('--invert must be outcome or dialog')
const caseSuffix = invert ? `-inverted-${invert}` : ''

/**
 * Asserts one claim a case makes, or its opposite on an `--invert outcome` run. Every
 * claim is logged and returned so the evidence JSON lists what the case proved.
 */
function claim(claims, name, holds, detail = {}) {
  const inverted = invert === 'outcome'
  claims.push({ name, holds, ...detail })
  log('claim', { name, holds, inverted, ...detail })
  if (holds === inverted)
    throw new Error(
      `${inverted ? 'Inverted claim still held' : 'Claim failed'}: ${name} ${JSON.stringify(detail)}`
    )
}

/**
 * A claim this build cannot exercise is recorded as not provable rather than passed: the
 * Android build has no FCM configuration, so it never obtains a push token and never
 * holds a server binding to create, move or remove.
 */
function notProvable(claims, name, reason) {
  claims.push({ name, provable: false, reason })
  log('claim', { name, provable: false, reason })
}

const pushProvider =
  platform === 'ios' || Boolean(publicEnv.FIREBASE_GOOGLE_SERVICES_FILE)
const noProviderReason =
  'this Android build has no FCM configuration (N3 prerequisite), so it never holds a push binding'

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Every text and accessibility label on screen now, from a captured hierarchy. */
function visibleTexts(label) {
  captureHierarchy(label)
  const raw = fs.readFileSync(path.join(evidence, `hierarchy-${label}.json`), 'utf8')
  const texts = []
  const walk = (node) => {
    const attributes = node.attributes ?? {}
    for (const key of ['text', 'accessibilityText', 'hintText'])
      if (attributes[key]) texts.push(attributes[key])
    for (const child of node.children ?? []) walk(child)
  }
  walk(JSON.parse(raw.slice(raw.indexOf('{'))))
  return texts
}

// ---------------------------------------------------------------------------------------
// Accounts and local Auth

function adminClient() {
  // Load the local Admin credential into this process only; children get explicit envs. The
  // owned runtime records its own stack's credentials (scripts/e2e-share-card/prepare.mjs); a
  // harness without them falls back to the developer's .env.local.
  const local = {}
  loadEnv({ path: path.join(root, '.env.local'), processEnv: local, quiet: true })
  if (owned.SUPABASE_URL && owned.SUPABASE_SERVICE_ROLE_KEY) {
    local.SUPABASE_URL = owned.SUPABASE_URL
    local.SUPABASE_SERVICE_ROLE_KEY = owned.SUPABASE_SERVICE_ROLE_KEY
  }
  const origin = new URL(local.SUPABASE_URL ?? '')
  if (!['localhost', '127.0.0.1'].includes(origin.hostname))
    throw new Error('Native fixtures require local Supabase Auth.')
  if (!local.SUPABASE_SERVICE_ROLE_KEY)
    throw new Error('Local Auth Admin is unavailable.')
  return createClient(origin.href, local.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

async function apiJson(method, pathname, { body, bearer, headers = {} } = {}) {
  const response = await fetch(`${api}${pathname}`, {
    method,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  const text = await response.text()
  return { status: response.status, body: text ? JSON.parse(text) : null }
}

/** Appends a signup retry (label and statuses only) to the evidence, and says so in the log. */
function recordSignupRetry(retry) {
  const file = path.join(evidence, 'signup-retries.json')
  const rows = fs.existsSync(file) ? readJson(file) : []
  fs.writeFileSync(file, `${JSON.stringify([...rows, retry], null, 2)}\n`)
  console.log(
    `::warning::The app signup finish for ${retry.label} answered ${retry.statuses[0]}; one retry after ${retry.pauseMs} ms answered ${retry.statuses[1]}.`
  )
}

/** Writes the account's row, replacing an earlier row for the same address. */
function recordIdentity(account) {
  const file = path.join(harness, 'created-identities.json')
  const rows = fs.existsSync(file) ? readJson(file) : []
  const kept = rows.filter((row) => row.email !== account.email)
  fs.writeFileSync(file, `${JSON.stringify([...kept, account], null, 2)}\n`, {
    mode: 0o600,
  })
}

/**
 * Story 8.1: an app account exists only after a verified session finishes signup. The Auth user
 * is created and recorded first, so the owned proxy issues its code (nodeBearer) and cleanup
 * finds it even if the finish fails; the finish then binds the new app user to it.
 */
async function provisionAccount(admin, { mapping, label }) {
  const email = syntheticEmail('story65-real-')
  const { data, error } = await admin.auth.admin.createUser({
    email,
    email_confirm: true,
  })
  if (error || !data.user) throw new Error('Owned local Auth account creation failed.')
  const account = {
    appUserId: null,
    authUserId: data.user.id,
    email,
    mapping,
    issueMode: 'generated',
    label,
  }
  recordIdentity(account)
  // A 503 is the API giving up on Auth's password change under runner load (GoTrue PUT /user
  // 500 after 5.87 s, ios-native 46929113975): retried once, recorded (story65-signup-retry.mjs).
  const bearer = await nodeBearer(account)
  const signup = await finishSignupWithRetry({
    label,
    request: () =>
      apiJson('POST', '/api/v1/auth/signup/federated', {
        bearer,
        body: { birthdate: '1990-06-15' },
      }),
    record: recordSignupRetry,
  })
  if (signup.status !== 201) throw new Error(`Owned app signup failed: ${signup.status}`)
  const appUserId = signup.body.userId
  if (appUserId === account.authUserId)
    throw new Error('The auth/app identity mismatch is required.')
  if (mapping === 'metadata') {
    const updated = await admin.auth.admin.updateUserById(account.authUserId, {
      app_metadata: { app_user_id: appUserId, app_role: 'guardian' },
    })
    if (updated.error) throw new Error('Owned local Auth metadata mapping failed.')
  }
  account.appUserId = appUserId
  recordIdentity(account)
  return account
}

function otpFile(email) {
  const name = `${createHash('sha256').update(email).digest('hex')}.json`
  return path.join(authHarness.otpDir, name)
}

/** Reads a code the owned proxy issued after `since`; the value never leaves memory. */
async function freshCode(email, since) {
  return waitFor(
    'an owned OTP',
    () => {
      try {
        const value = readJson(otpFile(email))
        return value.issuedAt >= since && /^\d{6,10}$/.test(value.code)
          ? value.code
          : null
      } catch {
        return null
      }
    },
    { timeout: 30_000 }
  )
}

async function nodeBearer(account) {
  const auth = createClient(
    authHarness.proxyUrl,
    publicEnv.EXPO_PUBLIC_SUPABASE_ANON_KEY,
    {
      auth: { persistSession: false, autoRefreshToken: false },
    }
  ).auth
  const since = Date.now()
  const issued = await auth.signInWithOtp({
    email: account.email,
    options: { shouldCreateUser: false },
  })
  if (issued.error) throw new Error('Owned OTP issuance failed.')
  const { data, error } = await auth.verifyOtp({
    email: account.email,
    token: await freshCode(account.email, since),
    type: 'email',
  })
  if (error || !data.session) throw new Error('Owned OTP verification failed.')
  return data.session.access_token
}

// ---------------------------------------------------------------------------------------
// Community targets

async function withDb(work) {
  const client = new pg.Client({
    connectionString: owned.DATABASE_URL.replace(/\?.*$/, ''),
  })
  await client.connect()
  try {
    return await work(client)
  } finally {
    await client.end()
  }
}

async function createComment(bearer, postId, body, parentId = null) {
  const response = await apiJson('POST', `/api/v1/community/posts/${postId}/comments`, {
    bearer,
    headers: { 'x-couture-platform': 'mobile' },
    body: { mutationId: randomUUID(), body, locale: 'en-US', parentId },
  })
  if (response.status !== 200)
    throw new Error(`Comment creation failed: ${response.status}`)
  return response.body.data.id
}

async function waitPublished(ids) {
  await withDb((client) =>
    waitFor(
      `${ids.length} published comments`,
      async () => {
        const { rows } = await client.query(
          'select count(*)::int as n from "CommunityComment" where id = any($1) and status = $2',
          [ids, 'published']
        )
        return rows[0].n === ids.length
      },
      { timeout: 120_000, interval: 1_000 }
    )
  )
}

async function prepare() {
  const admin = adminClient()
  const recipient = await provisionAccount(admin, {
    mapping: 'metadata',
    label: `${platform}-recipient-metadata`,
  })
  const second = await provisionAccount(admin, {
    mapping: 'email',
    label: `${platform}-second-email`,
  })
  const author = await provisionAccount(admin, {
    mapping: 'metadata',
    label: `${platform}-comment-author`,
  })
  const bearer = await nodeBearer(author)
  const stamp = Date.now()
  const root = await createComment(
    bearer,
    'lookbook-1',
    `Story65 ${platform} root ${stamp}`
  )
  await waitPublished([root])
  // 21 replies: the last one sits on the second reply page (page size 20).
  const replies = []
  for (let index = 1; index <= 21; index++)
    replies.push(
      await createComment(bearer, 'lookbook-1', `Story65 reply ${index} ${stamp}`, root)
    )
  await waitPublished(replies)
  const lateRoot = await createComment(
    bearer,
    'lookbook-2',
    `Story65 ${platform} card ${stamp}`
  )
  await waitPublished([lateRoot])
  const state = {
    preparedAt: new Date().toISOString(),
    accounts: { recipient, second, author },
    targets: {
      offPageReply: { cardId: 'lookbook-1', commentId: replies[20], parentId: root },
      rootComment: { cardId: 'lookbook-2', commentId: lateRoot },
      card: { cardId: 'lookbook-3' },
      unavailable: { cardId: `missing-${randomUUID()}` },
    },
  }
  writeJson(statePath, state)
  log('prepared', {
    accounts: Object.fromEntries(
      Object.entries(state.accounts).map(([key, value]) => [key, value.authUserId])
    ),
    targets: state.targets,
  })
  await locate()
}

// ---------------------------------------------------------------------------------------
// Devices

function run(command, commandArgs, { allowFail = false, env, maxBuffer } = {}) {
  const result = spawnSync(command, commandArgs, { encoding: 'utf8', env, maxBuffer })
  if (!allowFail && result.status !== 0)
    throw new Error(
      `${command} ${commandArgs.join(' ')} failed: ${result.stderr || result.stdout}`
    )
  return result
}

const adb = (...rest) => run(adbPath, ['-s', device, ...rest])
const simctl = (...rest) => run('xcrun', ['simctl', ...rest])

/** The emulator reaches the owned API, Metro and Auth proxy over loopback reverses. */
function ensureAndroidReverses() {
  // An adb transport reset (the emulator briefly goes offline under host load) drops
  // reverses, so wait for the device and re-assert the owned ones before each use.
  run(adbPath, ['-s', device, 'wait-for-device'])
  // Signed community image URLs point at the local Supabase API port.
  for (const port of androidReversePorts([
    Number(new URL(api).port),
    Number(new URL(metroUrl).port),
    authProxyPort,
  ]))
    adb('reverse', `tcp:${port}`, `tcp:${port}`)
}

function openApp() {
  if (platform === 'android') {
    ensureAndroidReverses()
    // Launch like the home-screen icon (ACTION_MAIN). The dev client then loads its most
    // recent bundle, our Metro. Launching with the dev-client VIEW URL instead makes that
    // URL the activity's intent, and expo-notifications' forwarder re-delivers it on a
    // notification tap, so the dev launcher reloads the bundle mid-routing.
    adb(
      'shell',
      'am',
      'start',
      '-a',
      'android.intent.action.MAIN',
      '-c',
      'android.intent.category.LAUNCHER',
      '-n',
      `${appId}/.MainActivity`
    )
  } else openIosApp()
}

/**
 * simctl openurl intermittently fails (LSApplicationWorkspace error 115) right after the
 * app was terminated; launching the app first and retrying the URL makes it deterministic.
 */
function openIosApp() {
  run('xcrun', ['simctl', 'launch', device, appId], { allowFail: true })
  for (let attempt = 1; ; attempt++) {
    const result = run(
      'xcrun',
      ['simctl', 'openurl', device, `${devClientUrl}&__expo_disable_auto_launch=1`],
      {
        allowFail: true,
      }
    )
    if (result.status === 0) return
    if (attempt === 3) throw new Error(`simctl openurl failed: ${result.stderr}`)
    spawnSync('sleep', ['2'])
  }
}

function stopApp() {
  // Setup only. Force-stop also cancels presented notifications, so cold cases never use it.
  if (platform === 'android') adb('shell', 'am', 'force-stop', appId)
  // simctl terminate exits non-zero (ESRCH) when the app is not running.
  else run('xcrun', ['simctl', 'terminate', device, appId], { allowFail: true })
}

function appRunning() {
  if (platform === 'android')
    return (
      run(adbPath, ['-s', device, 'shell', 'pidof', appId], { allowFail: true })
        .status === 0
    )
  const out = run('xcrun', ['simctl', 'spawn', device, 'launchctl', 'list'], {
    allowFail: true,
  })
  return out.stdout.includes(`UIKitApplication:${appId}`)
}

/** The package of the resumed activity, from `dumpsys activity activities`. */
function androidForegroundPackage() {
  return resumedActivityPackage(
    run(adbPath, ['-s', device, 'shell', 'dumpsys', 'activity', 'activities'], {
      allowFail: true,
    }).stdout
  )
}

/**
 * Story 8.8: the app is in the state the case names just before the OS tap: warm in the
 * foreground, background running behind another activity, cold not running.
 */
async function assertAndroidLifecycle(lifecycle) {
  const state = () => ({
    lifecycle,
    running: appRunning(),
    foreground: androidForegroundPackage(),
    appId,
  })
  const holds = await waitFor(
    `the app to be ${lifecycle}`,
    () => androidLifecycleHolds(state()),
    { timeout: 10_000 }
  ).catch(() => false)
  const observed = state()
  if (!holds)
    throw new Error(
      `The app is not ${lifecycle} before the tap (running ${observed.running}, foreground ${observed.foreground})`
    )
  log('lifecycle', { lifecycle, foreground: observed.foreground })
}

function goHome() {
  if (platform === 'android') adb('shell', 'input', 'keyevent', 'KEYCODE_HOME')
  else run('xcrun', ['simctl', 'ui', device, 'home'], { allowFail: true })
}

/** Ends only the owned app process while keeping its presented notification. */
async function terminateKeepingNotification() {
  goHome()
  await sleep(1_500)
  if (platform === 'android') adb('shell', 'am', 'kill', appId)
  else simctl('terminate', device, appId)
  await waitFor('the app process to end', () => !appRunning(), { timeout: 15_000 })
}

// From the SDK 55 merge a cold Android tap landed on the dev launcher home, and the artifact held
// no device log to say why (apps/mobile/plugins/with-dev-launcher-main-intent.js has the cause and
// the fix); scripts/lib/story65-launch-log.mjs keeps only the launch-path tags.
/** The filtered device log of one tap case, written beside its evidence (Android only). */
// CodeRabbit (PR 350): a whole-buffer dump (a failed open runs no logcat -c first) can pass
// spawnSync's 1 MiB default, which kills adb and leaves a cut dump. The limit sits far above the
// emulator's ring buffers, and a capture that still fails says so in place of a partial log.
const LAUNCH_LOG_MAX_BUFFER = 256 * 1024 * 1024

function saveLaunchLog(label) {
  if (platform !== 'android') return
  const file = path.join(evidence, `logcat-${label}.txt`)
  const dump = run(adbPath, ['-s', device, 'logcat', '-d', '-v', 'threadtime'], {
    allowFail: true,
    maxBuffer: LAUNCH_LOG_MAX_BUFFER,
  })
  if (dump.error || dump.status !== 0) {
    const reason = dump.error?.code ?? `adb exited ${dump.status}`
    fs.writeFileSync(file, `launch log capture failed: ${reason}\n`)
    log('launch_log_capture_failed', { label, reason })
    return
  }
  const lines = launchLogLines(dump.stdout)
  fs.writeFileSync(file, `${lines.join('\n')}\n`)
}

function androidNotificationCount() {
  // dumpsys can fail transiently while the emulator is loaded; callers poll, so count 0.
  const out = run(
    adbPath,
    ['-s', device, 'shell', 'dumpsys', 'notification', '--noredact'],
    {
      allowFail: true,
    }
  ).stdout
  return out
    .split('\n')
    .filter(
      (line) => line.includes(`pkg=${appId}`) && line.includes('NotificationRecord')
    ).length
}

function notificationData(target, { expired = false } = {}) {
  return {
    version: 1,
    notificationId: randomUUID(),
    source: 'notification',
    type: 'community',
    ...target,
    // The app judges expiry on the device clock (packages/utils deep-link.ts), and the fixture
    // is made on the host's. A day either way keeps every case independent of how far the two
    // clocks sit apart; each case records the measured offset (clockOffsetMs, -153 ms in Story
    // 8.8's CI run, so a minute was already enough there).
    expiresAt: new Date(Date.now() + (expired ? -DAY_MS : DAY_MS)).toISOString(),
  }
}

const DAY_MS = 24 * 60 * 60 * 1000

/** Device clock minus host clock in ms (Android; an iOS simulator reads the host clock). */
function deviceClockOffsetMs() {
  if (platform !== 'android') return 0
  const before = Date.now()
  const out = run(adbPath, ['-s', device, 'shell', 'date', '+%s%3N'], { allowFail: true })
  const after = Date.now()
  const deviceMs = Number(String(out.stdout).trim())
  return Number.isFinite(deviceMs) && deviceMs > 0
    ? Math.round(deviceMs - (before + after) / 2)
    : null
}

/** Schedules the OS notification. This is input only; it is never the tap proof. */
async function present(data) {
  if (platform === 'android') {
    const before = androidNotificationCount()
    const url = `couturecast-story65://__story65__/notification?data=${encodeURIComponent(JSON.stringify(data))}`
    adb(
      'shell',
      'am',
      'start',
      '-a',
      'android.intent.action.VIEW',
      '-d',
      `'${url}'`,
      appId
    )
    await waitFor(
      'the OS to present the notification',
      () => androidNotificationCount() > before,
      {
        timeout: 20_000,
      }
    )
    return
  }
  // expo-notifications serializes remote notification data from userInfo.body.
  const payload = path.join(evidence, `push-${data.notificationId}.apns`)
  writeJson(payload, {
    'Simulator Target Bundle': appId,
    aps: { alert: { title: 'CoutureCast', body: notificationBody }, sound: 'default' },
    body: data,
  })
  return startIosPushTrigger(payload)
}

/**
 * A one-shot local trigger that delivers the prepared simctl push when the Maestro flow asks
 * for it (maestro/story65/push-trigger.js), so the banner appears while the flow watches. It
 * runs as a child process because Maestro runs synchronously in this process.
 */
async function startIosPushTrigger(payload) {
  // Answers every request (the warm iOS case may re-fire a missed banner); exits when the
  // runner ends it after the flow, or on its own after ten minutes.
  const source = `
    const http = require('node:http'), { spawnSync } = require('node:child_process')
    const [device, appId, payload] = process.argv.slice(1)
    let pushed = 0
    const server = http.createServer((req, res) => {
      const result = spawnSync('xcrun', ['simctl', 'push', device, appId, payload])
      // simctl returns on delivery; give SpringBoard time to animate the banner in.
      spawnSync('sleep', ['1.5'])
      if (result.status === 0) pushed++
      res.writeHead(result.status === 0 ? 200 : 500).end()
    })
    server.listen(0, '127.0.0.1', () => console.log(server.address().port))
    process.on('SIGTERM', () => process.exit(pushed > 0 ? 0 : 1))
    setTimeout(() => process.exit(pushed > 0 ? 0 : 2), 600000).unref()`
  const child = spawn(process.execPath, ['-e', source, device, appId, payload], {
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  const port = await new Promise((resolve, reject) => {
    child.stdout.once('data', (chunk) => resolve(Number(String(chunk).trim())))
    child.once('exit', (code) => reject(new Error(`push trigger exited ${code}`)))
  })
  const delivered = new Promise((resolve, reject) => {
    child.once('exit', (code) =>
      code === 0 ? resolve() : reject(new Error(`simctl push trigger exited ${code}`))
    )
  })
  // The runner calls finish() after the flow; the trigger reports whether any push landed.
  const finish = () => {
    child.kill('SIGTERM')
    return delivered
  }
  return { url: `http://127.0.0.1:${port}/push`, finish }
}

// ---------------------------------------------------------------------------------------
// Maestro

function checkMaestro() {
  const version = run(maestroPath, ['--version']).stdout.trim().split('\n').pop()
  if (version !== MAESTRO_PINNED_VERSION)
    throw new Error(
      `Maestro ${version} does not match the pinned ${MAESTRO_PINNED_VERSION}`
    )
}

function localeEnv(locale) {
  const json = strings[locale]
  const n = json.community.notifications
  return {
    MAESTRO_TITLE: n.title,
    MAESTRO_SIGNIN: n.signin,
    MAESTRO_SEND: n.sendCode,
    MAESTRO_VERIFY: n.verify,
    MAESTRO_CODE_SENT: n.codeSent,
    MAESTRO_EMAIL_LABEL: n.email,
    MAESTRO_CODE_LABEL: n.code,
    MAESTRO_ENABLED: n.enabled,
    MAESTRO_SAVE: n.save,
    MAESTRO_PERMISSION: n.permission,
    MAESTRO_DEVICE_SETTINGS: n.deviceSettings,
    MAESTRO_SIGNOUT: n.signout,
    MAESTRO_COMMUNITY_TITLE: json.community.title,
    MAESTRO_COMMENTS_TITLE: json.community.comments.title,
    MAESTRO_INVALID: json.community.deepLink.invalid,
    MAESTRO_LOCALE: locale,
    MAESTRO_BACK: json.common.back,
  }
}

/**
 * Runs one Maestro flow. Secret values are redacted from the captured output, and private
 * runs keep Maestro's own debug output out of the evidence tree.
 */
function maestro(flow, label, env, { secrets = [], privateOutput = false } = {}) {
  const childEnv = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    JAVA_HOME:
      process.env.JAVA_HOME ??
      '/Library/Java/JavaVirtualMachines/temurin-21.jdk/Contents/Home',
    MAESTRO_APP_ID: appId,
    MAESTRO_CLI_NO_ANALYTICS: '1',
    MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED: 'true',
    ...env,
  }
  // Maestro's Android driver shutdown can drop adb reverses, so re-assert them around runs.
  if (platform === 'android') ensureAndroidReverses()
  const runFlow = (output) => {
    const result = spawnSync(
      maestroPath,
      [
        '--device',
        device,
        'test',
        '--test-output-dir',
        output,
        '--flatten-debug-output',
        '--debug-output',
        output,
        path.join(flows, flow),
      ],
      { encoding: 'utf8', env: childEnv, maxBuffer: 50 * 1024 * 1024 }
    )
    let text = `${result.stdout}\n${result.stderr}`
    for (const secret of secrets) text = text.split(secret).join('[REDACTED]')
    fs.writeFileSync(path.join(evidence, `maestro-${label}.log`), text)
    return result
  }
  // A private flow's output is deleted on every exit path; on failure its closed command trace
  // (types, statuses, targeted testIDs, no values) is kept for the published evidence
  // (ios-native 46848384939). A trace write that throws is logged and the flow's own failure
  // is what this run reports (CodeRabbit r4769483540).
  let result
  if (privateOutput) {
    result = runPrivateFlow({ flow, label, evidence, run: runFlow })
  } else {
    const output = path.join(evidence, 'maestro', label)
    fs.mkdirSync(output, { recursive: true })
    result = runFlow(output)
  }
  if (platform === 'android') ensureAndroidReverses()
  log('maestro', { flow, label, status: result.status })
  if (result.status !== 0) {
    // Story 6.15c: a failed open (the dev launcher left on its home screen) needs the same
    // launch-path log as a failed tap; the tag filter keeps app output out of it.
    saveLaunchLog(label)
    if (flow === 'open-app.yaml') saveOpenFailure({ flow, label, status: result.status })
    throw new Error(`Maestro flow ${flow} failed (${label})`)
  }
}

/** The closed summary of a failed open; its own failure never replaces the flow's. */
function saveOpenFailure({ flow, label, status }) {
  try {
    writeJson(
      path.join(evidence, OPEN_FAILURE_FILE),
      openFailure({
        flow,
        label,
        status,
        output: path.join(evidence, 'maestro', label),
        appRunning: appRunning(),
        load1: os.loadavg()[0],
      })
    )
  } catch (error) {
    log('open_failure_summary_failed', { label, reason: error.code ?? error.name })
  }
}

function captureHierarchy(label) {
  const out = run(maestroPath, ['--device', device, 'hierarchy'], { allowFail: true })
  fs.writeFileSync(path.join(evidence, `hierarchy-${label}.json`), out.stdout)
}

// ---------------------------------------------------------------------------------------
// Commands

function state() {
  if (!fs.existsSync(statePath)) throw new Error('Run prepare first.')
  return readJson(statePath)
}

async function freshApp() {
  stopApp()
  openApp()
  maestro('open-app.yaml', `open-${Date.now()}`, localeEnv('en-US'))
}

/**
 * First open of a freshly installed dev client: it has no recent bundle yet, so it is pointed at
 * the owned Metro by URL. Later opens launch like the home-screen icon (openApp).
 */
async function open() {
  if (platform === 'android') {
    ensureAndroidReverses()
    adb(
      'shell',
      'am',
      'start',
      '-a',
      'android.intent.action.VIEW',
      '-d',
      `'${devClientUrl}'`,
      appId
    )
  } else openIosApp()
  maestro('open-app.yaml', `open-dev-client-${Date.now()}`, localeEnv('en-US'))
}

async function signin() {
  await signInAccount(requireArg('account'), args.locale ?? 'en-US', { fresh: true })
}

/** Real sign-in UI and real verifyNativeOtp; the OTP reaches Maestro only through env. */
async function signInAccount(label, locale, { fresh }) {
  const account = state().accounts[label]
  if (!account) throw new Error(`Unknown account ${label}`)
  if (fresh) await freshApp()
  else maestro('open-app.yaml', `open-${label}-${Date.now()}`, localeEnv(locale))
  const since = Date.now()
  maestro('signin-request.yaml', `signin-request-${label}`, {
    ...localeEnv(locale),
    MAESTRO_EMAIL: account.email,
  })
  const code = await freshCode(account.email, since)
  maestro(
    'signin-verify.yaml',
    `signin-verify-${label}`,
    { ...localeEnv(locale), MAESTRO_OTP: code },
    { secrets: [code], privateOutput: true }
  )
  writeJson(memberPath, { account: label, at: new Date().toISOString() })
  log('signed-in', {
    account: label,
    authUserId: account.authUserId,
    appUserId: account.appUserId,
  })
}

/** Which account this device is signed in as: recorded by the runner's own sign-ins. */
const memberPath = path.join(evidence, 'signed-in-member.json')
function signedInMember() {
  if (args.member) return args.member
  if (!fs.existsSync(memberPath))
    throw new Error('No sign-in recorded on this device; pass --member recipient|second')
  return readJson(memberPath).account
}

const tapCases = {
  // Off-page reply: needs reply pagination before the exact focus.
  warm: { target: 'offPageReply', lifecycle: 'warm' },
  background: { target: 'rootComment', lifecycle: 'background' },
  cold: { target: 'card', lifecycle: 'cold' },
  expired: { target: 'card', lifecycle: 'warm', expired: true },
  unavailable: { target: 'unavailable', lifecycle: 'warm' },
}

/** Presents a tap case's notification in its lifecycle; iOS returns its push trigger. */
async function presentCase(spec, data) {
  if (platform === 'android') {
    if (spec.lifecycle === 'background') goHome()
    await present(data)
    // present() schedules through the app's own VIEW intent, which brings it to the front, so a
    // background case sends it back after scheduling.
    if (spec.lifecycle === 'background') goHome()
    if (spec.lifecycle === 'cold') await terminateKeepingNotification()
    await assertAndroidLifecycle(spec.lifecycle)
    return { finish: () => Promise.resolve(), iosEnv: {} }
  }
  // iOS delivers remote pushes to a terminated app, so end it before the push. The flow
  // itself backgrounds the app and triggers the push.
  if (spec.lifecycle === 'cold') await terminateKeepingNotification()
  const trigger = await present(data)
  return {
    finish: trigger.finish,
    iosEnv: { MAESTRO_PUSH_URL: trigger.url, MAESTRO_LIFECYCLE: spec.lifecycle },
  }
}

/** Where a tap case must land: the fallback, a comment or a highlighted card. */
function tapDestination(spec, target) {
  if (spec.expired || spec.target === 'unavailable') return { MAESTRO_EXPECT: 'fallback' }
  if (target.commentId)
    return { MAESTRO_EXPECT: 'comment', MAESTRO_TARGET_ID: `comment-${target.commentId}` }
  return {
    MAESTRO_EXPECT: 'card',
    MAESTRO_TARGET_ID: `highlighted-community-card-${target.cardId}`,
  }
}

const apiLogPath = path.join(harness, 'api.log')
const apiLogSize = () => (fs.existsSync(apiLogPath) ? fs.statSync(apiLogPath).size : 0)

/** The closed API requests of one tap flow; a failure to write them never replaces the case's. */
function saveTapRequests(label, from) {
  try {
    writeJson(
      path.join(evidence, tapRequestsFile(label)),
      tapRequestRecord(apiLogPath, from)
    )
  } catch (error) {
    log('tap_requests_failed', { label, reason: error.code ?? error.name })
  }
}

async function tap() {
  const name = requireArg('case')
  const spec = tapCases[name]
  if (!spec) throw new Error(`Unknown case ${name}`)
  const locale = args.locale ?? 'en-US'
  const label = `${name}-${locale}`
  const target = state().targets[spec.target]
  const data = notificationData(target, { expired: spec.expired })
  if (platform === 'android') {
    ensureAndroidReverses()
    // Tap cases need presentable notifications; the permission states have their own cases.
    if (!androidPermissionGranted())
      adb('shell', 'pm', 'grant', appId, 'android.permission.POST_NOTIFICATIONS')
  }
  // Every case starts from a stopped app: force-stop also clears earlier notifications, so
  // the shade holds exactly this case's notification and never a group summary.
  stopApp()
  if (platform === 'android')
    run(adbPath, ['-s', device, 'logcat', '-c'], { allowFail: true })
  // CodeRabbit (PR 350): the launch log is kept for every failure from the open on (the dev
  // launcher left on its home, a presentation or lifecycle step), not only a failed tap; the push
  // trigger is always ended; and a failure while collecting the log never replaces the original.
  let finishPush = () => Promise.resolve()
  let iosEnv
  let clockOffsetMs
  let destination
  let apiLogFrom = null
  try {
    openApp()
    maestro('open-app.yaml', `ready-${label}`, localeEnv('en-US'))
    maestro('set-locale.yaml', `locale-${label}`, localeEnv(locale))
    ;({ finish: finishPush, iosEnv } = await presentCase(spec, data))
    clockOffsetMs = deviceClockOffsetMs()
    log('presented', {
      case: name,
      lifecycle: spec.lifecycle,
      notificationId: data.notificationId,
      running: appRunning(),
      clockOffsetMs,
    })
    destination = tapDestination(spec, target)
    apiLogFrom = apiLogSize()
    maestro('community-notification-tap.yaml', label, {
      ...localeEnv(locale),
      ...destination,
      ...iosEnv,
      MAESTRO_PLATFORM: platform,
      MAESTRO_CASE: label,
      MAESTRO_NOTIFICATION_BODY: notificationBody,
    })
    // Ended once: a failure while ending it is not retried by the catch below.
    const finish = finishPush
    finishPush = () => Promise.resolve()
    await finish()
  } catch (error) {
    await finishPush().catch(() => undefined)
    throw error
  } finally {
    try {
      saveLaunchLog(label)
    } catch (logError) {
      log('launch_log_failed', { label, error: String(logError?.message ?? logError) })
    }
    if (apiLogFrom !== null) saveTapRequests(label, apiLogFrom)
  }
  captureHierarchy(label)
  const result = {
    case: name,
    locale,
    lifecycle: spec.lifecycle,
    data,
    destination,
    clockOffsetMs,
    passedAt: new Date().toISOString(),
  }
  writeJson(path.join(evidence, `tap-${label}.json`), result)
  log('tapped', result)
}

async function bindings(appUserId) {
  return withDb(async (client) => {
    const { rows } = await client.query(
      'select id, platform, permission, binding_generation from "PushToken" where user_id = $1',
      [appUserId]
    )
    return rows
  })
}

function androidPermissionGranted() {
  const out = adb('shell', 'dumpsys', 'package', appId).stdout
  const line = out
    .split('\n')
    .find((row) => row.includes('android.permission.POST_NOTIFICATIONS: granted='))
  return line?.includes('granted=true') ?? false
}

/** Server bindings this platform's device holds for one member. */
const devicePlatformBindings = (rows) => rows.filter((row) => row.platform === platform)

function resetAndroidPermission() {
  // Back to "ask": clear the user decision so the OS dialog is shown again.
  adb('shell', 'pm', 'revoke', appId, 'android.permission.POST_NOTIFICATIONS')
  adb(
    'shell',
    'pm',
    'clear-permission-flags',
    appId,
    'android.permission.POST_NOTIFICATIONS',
    'user-set',
    'user-fixed'
  )
}

/**
 * OS permission states, answered in the real OS dialog, which every denied and granted run
 * requires (the flow fails when no dialog appears):
 * - denied: permission reset to ask, the dialog is answered "Don't allow". The screen asks
 *   for device settings, the OS stays denied and no binding is created.
 * - granted: the dialog is answered "Allow". With a push provider the screen saves and the
 *   member gains exactly one binding; the Android build has no FCM, so it reports push as
 *   unavailable and creates none.
 * - revoked (Android): the OS revokes a granted permission and ends the app; after reopening,
 *   the OS is denied and no granted binding remains.
 * iOS asks once per install, so its denied and granted runs start from a fresh install.
 */
async function permission() {
  const name = requireArg('case')
  const owner = state().accounts.recipient
  const locale = args.locale ?? 'en-US'
  const label = `permission-${name}-${locale}${caseSuffix}`
  const answered = name === 'denied' || name === 'granted'
  if (!answered && name !== 'revoked') throw new Error(`Unknown permission case ${name}`)
  if (platform === 'ios' && !answered)
    throw new Error(`iOS permission case ${name} is not scriptable`)
  if (platform === 'android') ensureAndroidReverses()
  if (answered) await disableEngagementNotifications(owner)
  const ctx = {
    name,
    owner,
    locale,
    label,
    n: strings[locale].community.notifications,
    before: devicePlatformBindings(await bindings(owner.appUserId)),
    claims: [],
  }
  const after = answered ? await permissionAnswered(ctx) : await permissionRevoked(ctx)
  writeCaseEvidence('permission', label, {
    case: name,
    locale,
    claims: ctx.claims,
    bindingsBefore: ctx.before,
    bindingsAfter: after,
  })
}

/** Exactly one outcome message is on screen, and it is the expected one. */
function claimOnlyMessage(claims, texts, outcomes, expected) {
  const shown = outcomes.filter((text) => texts.includes(text))
  claim(
    claims,
    `the screen reports "${expected}" and nothing else`,
    shown.length === 1 && shown[0] === expected,
    { shown }
  )
}

async function permissionAnswered({ name, owner, locale, label, n, before, claims }) {
  if (platform === 'android') {
    // `--invert dialog` keeps the current decision, so the OS has nothing to ask.
    if (invert !== 'dialog') resetAndroidPermission()
    openApp()
  }
  const choice = {
    android: { denied: 'Don.t allow', granted: 'Allow' },
    ios: { denied: 'Don.t Allow', granted: '^Allow$' },
  }[platform][name]
  const outcomes = [n.saved, n.failed, n.permission, n.pushUnavailable, n.bindingConflict]
  maestro('notification-permission.yaml', label, {
    ...localeEnv(locale),
    MAESTRO_DIALOG_CHOICE: choice,
    MAESTRO_OUTCOME: outcomes.map(escapeRegex).join('|'),
    MAESTRO_CASE: label,
  })
  const texts = visibleTexts(label)
  const after = devicePlatformBindings(await bindings(owner.appUserId))
  const granted = name === 'granted'
  claimOnlyMessage(
    claims,
    texts,
    outcomes,
    !granted ? n.permission : pushProvider ? n.saved : n.pushUnavailable
  )
  if (platform === 'android')
    claim(claims, `the OS permission is ${name}`, androidPermissionGranted() === granted)
  const delta = granted && pushProvider ? 1 : 0
  claim(
    claims,
    delta ? 'the member gains exactly one binding' : 'no binding is created',
    after.length === before.length + delta,
    { before: before.length, after: after.length }
  )
  return after
}

async function permissionRevoked({ owner, locale, label, before, claims }) {
  if (!androidPermissionGranted())
    throw new Error('Revocation needs a granted permission first')
  adb('shell', 'pm', 'revoke', appId, 'android.permission.POST_NOTIFICATIONS')
  const ended = await waitFor(
    'the OS to end the app after revocation',
    () => !appRunning(),
    { timeout: 15_000 }
  ).catch(() => false)
  claim(claims, 'the OS ends the app on revocation', Boolean(ended))
  openApp()
  maestro('open-app.yaml', label, localeEnv(locale))
  await sleep(5_000)
  captureHierarchy(label)
  const after = devicePlatformBindings(await bindings(owner.appUserId))
  claim(
    claims,
    'the OS permission is revoked after reopening',
    !androidPermissionGranted()
  )
  if (before.some((row) => row.permission === 'granted'))
    claim(
      claims,
      'no granted binding remains after the foreground reconcile',
      after.every((row) => row.permission !== 'granted'),
      { before, after }
    )
  else
    notProvable(
      claims,
      'the foreground reconcile retires a granted binding',
      noProviderReason
    )
  return after
}

function writeCaseEvidence(kind, label, result) {
  const full = { ...result, invert, at: new Date().toISOString() }
  writeJson(path.join(evidence, `${label}.json`), full)
  log(kind, full)
}

/** App user ids the API authenticated after `since`, from its request log. */
function authenticatedUsersSince(since) {
  return [
    ...new Set(
      fs
        .readFileSync(path.join(harness, 'api.log'), 'utf8')
        .split('\n')
        .filter((line) => line.includes('"message":"request_completed"'))
        .map((line) => JSON.parse(line))
        .filter((row) => row.timestamp > since && row.userId)
        .map((row) => row.userId)
    ),
  ]
}

/** API request log lines (method, path, status) recorded after `since`, in order. */
function apiCallsSince(since) {
  return fs
    .readFileSync(path.join(harness, 'api.log'), 'utf8')
    .split('\n')
    .filter((line) => line.includes('"message":"request_completed"'))
    .map((line) => JSON.parse(line))
    .filter((row) => row.timestamp > since)
    .map((row) => ({
      at: row.timestamp,
      method: row.method,
      path: row.path,
      status: row.statusCode,
    }))
}

/**
 * Native session cases (N1):
 * - restore: end the app process, reopen; the secure session restores, Home loads (P2) and
 *   the member's settings render. On iOS the back label is localized (P3).
 * - logout: sign out in the UI; the binding the member held is removed.
 * - switch: sign the second account in over the first; the first member's binding goes.
 * - logout-offline: sign out while the owned API is paused (SIGSTOP on this harness's own
 *   API process), resume it, and record what the pending unbind does on the next start.
 */
async function session() {
  const name = requireArg('case')
  const run = sessionCases[name]
  if (!run) throw new Error(`Unknown session case ${name}`)
  const locale = args.locale ?? 'en-US'
  const label = `session-${name}-${locale}${caseSuffix}`
  const { recipient, second } = state().accounts
  if (platform === 'android') ensureAndroidReverses()
  const since = new Date().toISOString()
  const owners = async () => ({
    recipient: devicePlatformBindings(await bindings(recipient.appUserId)),
    second: devicePlatformBindings(await bindings(second.appUserId)),
  })
  const ctx = {
    locale,
    label,
    since,
    owners,
    n: strings[locale].community.notifications,
    before: await owners(),
    member: name === 'restore' ? null : signedInMember(),
    env: { ...localeEnv(locale), MAESTRO_PLATFORM: platform, MAESTRO_CASE: label },
    claims: [],
  }
  // The locale syncs to the profile and persists on the device; select it explicitly.
  if (!appRunning()) openApp()
  maestro('open-app.yaml', `ready-${label}`, localeEnv('en-US'))
  maestro('set-locale.yaml', `locale-${label}`, localeEnv(locale))
  const detail = (await run(ctx)) ?? {}
  writeCaseEvidence('session', label, {
    case: name,
    locale,
    member: ctx.member,
    claims: ctx.claims,
    bindingsBefore: ctx.before,
    bindingsAfter: await owners(),
    ...detail,
    apiCalls: apiCallsSince(since).filter((c) =>
      /profile|ritual|push|notification-preferences|tokens/.test(c.path)
    ),
  })
}

/** A member's binding claim, or why this build cannot exercise it. */
function claimMemberBinding(ctx, name, holds, detail) {
  if (ctx.before[ctx.member].length > 0) claim(ctx.claims, name, holds, detail)
  else
    notProvable(
      ctx.claims,
      name,
      pushProvider ? `${ctx.member} held no binding beforehand` : noProviderReason
    )
}

const sessionCases = {
  /**
   * End the app process and reopen it: the secure session restores, the profile loads
   * and Home renders (P2); on iOS the back label is localized (P3).
   */
  async restore({ label, env, claims }) {
    // Anchored at the restart: the profile read must come from the restored session, and
    // Home's first load can run (and answer 401) before the stored session is restored;
    // the restored identity re-runs it (from the member's cache or the network).
    const restartedAt = new Date().toISOString()
    stopApp()
    openApp()
    maestro('session-restore.yaml', label, env)
    captureHierarchy(label)
    const calls = apiCallsSince(restartedAt)
    const profile = calls.findIndex(
      (c) => c.path === '/api/v1/user/profile' && c.status < 400
    )
    const ritualAfter = calls.slice(profile + 1).find((c) => c.path === '/api/v1/ritual')
    claim(claims, 'the restored session reads the profile successfully', profile >= 0)
    // The flow already proved Home rendered without its error state (P2). Home may render
    // from the ritual cache; any network reload after restore must succeed.
    claim(
      claims,
      'any Home reload after restore succeeds',
      !ritualAfter || ritualAfter.status < 400,
      { ritualAfter: ritualAfter ?? null }
    )
    return {
      profile: calls[profile] ?? null,
      homeSource: ritualAfter ? 'network' : 'ritual cache',
    }
  },

  /** Sign out in the UI once preferences loaded: the member's binding leaves the server. */
  async logout(ctx) {
    maestro('session-logout.yaml', ctx.label, ctx.env)
    fs.rmSync(memberPath, { force: true })
    claim(
      ctx.claims,
      'the reopened screen holds no member preferences',
      !visibleTexts(ctx.label).includes(ctx.n.enabled)
    )
    const after = await ctx.owners()
    claimMemberBinding(
      ctx,
      `logout removes ${ctx.member}'s binding server-side`,
      after[ctx.member].length === 0,
      { before: ctx.before[ctx.member].length, after: after[ctx.member].length }
    )
  },

  /** Sign the other account in over the current one: the binding changes owner. */
  async switch(ctx) {
    const next = ctx.member === 'recipient' ? 'second' : 'recipient'
    await signInAccount(next, ctx.locale, { fresh: false })
    // Every member request after the sign-in completes is the new member's.
    const signedInAt = new Date().toISOString()
    maestro('notification-settings-loaded.yaml', `${ctx.label}-as-${next}`, ctx.env)
    captureHierarchy(ctx.label)
    const actingAs = authenticatedUsersSince(signedInAt)
    claim(
      ctx.claims,
      `the device acts only as ${next} after the switch`,
      actingAs.length > 0 &&
        actingAs.every((id) => id === state().accounts[next].appUserId),
      { actingAs }
    )
    const after = await ctx.owners()
    claimMemberBinding(
      ctx,
      `${ctx.member}'s binding leaves the device on switch`,
      after[ctx.member].length === 0,
      { before: ctx.before[ctx.member].length, after: after[ctx.member].length }
    )
    if (pushProvider)
      claim(
        ctx.claims,
        `${next} holds the device binding after the switch`,
        after[next].length === 1,
        { after: after[next].length }
      )
    else
      notProvable(ctx.claims, 'the new member gains the device binding', noProviderReason)
  },

  /**
   * Sign out while this harness's own API is paused (SIGSTOP), resume it and reopen. D5:
   * the unreachable unbind leaves the server binding for owner reauthentication, transfer
   * on the next sign-in or inactive expiry, and a signed-out reopen must not drop it.
   */
  async 'logout-offline'(ctx) {
    const apiPid = readJson(path.join(harness, 'api-process.json')).pid
    const command = run('ps', ['-p', String(apiPid), '-o', 'command=']).stdout
    if (!command.includes('c-doc/workspace/apps/api/dist/src/main.js'))
      throw new Error('The recorded API process is not this harness API')
    // Preferences load while the API is up; only the sign-out runs against a paused API.
    maestro('notification-settings-loaded.yaml', `${ctx.label}-loaded`, ctx.env)
    process.kill(apiPid, 'SIGSTOP')
    try {
      maestro('session-signout.yaml', ctx.label, ctx.env)
    } finally {
      process.kill(apiPid, 'SIGCONT')
    }
    fs.rmSync(memberPath, { force: true })
    claim(
      ctx.claims,
      'the device signs out while the API is unreachable',
      !visibleTexts(ctx.label).includes(ctx.n.enabled)
    )
    const afterOffline = await ctx.owners()
    stopApp()
    openApp()
    maestro('open-app.yaml', `${ctx.label}-reopen`, ctx.env)
    await sleep(5_000)
    const afterReopen = await ctx.owners()
    const held = ctx.before[ctx.member].length
    claimMemberBinding(
      ctx,
      `${ctx.member}'s binding is kept for D5 cleanup after an offline logout`,
      afterOffline[ctx.member].length === held && afterReopen[ctx.member].length === held,
      {
        before: held,
        afterOffline: afterOffline[ctx.member].length,
        afterReopen: afterReopen[ctx.member].length,
      }
    )
    return { pausedApi: apiPid, bindingsAfterOfflineLogout: afterOffline }
  },
}

/**
 * Home needs a saved location: without one /ritual answers 400 "No location preferences
 * found" and Home shows its error state. Give the signed-in accounts a location through
 * the product API (as onboarding would) and confirm the ritual loads.
 */
async function locate() {
  const { recipient, second } = state().accounts
  const results = {}
  for (const [label, account] of Object.entries({ recipient, second })) {
    const bearer = await nodeBearer(account)
    const saved = await apiJson('POST', '/api/v1/locations', {
      bearer,
      body: {
        label: 'Chicago',
        locationKey: 'chicago-il',
        latitude: 41.878,
        longitude: -87.63,
        timezone: 'America/Chicago',
        city: 'Chicago',
        region: 'Illinois',
        country: 'United States',
      },
    })
    if (![201, 409].includes(saved.status))
      throw new Error(`Saving a location failed for ${label}: ${saved.status}`)
    const ritual = await apiJson('GET', '/api/v1/ritual?locale=en-US', { bearer })
    if (ritual.status !== 200)
      throw new Error(`Ritual for ${label} answered ${ritual.status}`)
    results[label] = { location: saved.status, ritual: ritual.status }
  }
  log('located', results)
}

/**
 * Permission cases start from engagement notifications off on the server. Turning them on in
 * the UI is what makes the app ask the OS. A preference left on by an earlier case would
 * save without any OS request.
 */
async function disableEngagementNotifications(account) {
  const bearer = await nodeBearer(account)
  const headers = { 'x-couture-platform': 'mobile' }
  const current = await apiJson('GET', '/api/v1/community/notification-preferences', {
    bearer,
    headers,
  })
  if (current.status !== 200)
    throw new Error(`Preferences read answered ${current.status}`)
  if (!current.body.data.enabled) return
  const patched = await apiJson('PATCH', '/api/v1/community/notification-preferences', {
    bearer,
    headers,
    body: { baseRevision: current.body.data.revision, enabled: false },
  })
  if (patched.status !== 200)
    throw new Error(`Preferences update answered ${patched.status}`)
}

const command = args._[0]
checkMaestro()
if (command === 'prepare') await prepare()
else if (command === 'open') await open()
else if (command === 'signin') await signin()
else if (command === 'tap') await tap()
else if (command === 'permission') await permission()
else if (command === 'session') await session()
else if (command === 'locate') await locate()
else
  throw new Error(
    'Command must be prepare, open, locate, signin, tap, permission or session'
  )
