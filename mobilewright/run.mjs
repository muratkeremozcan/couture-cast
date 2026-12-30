// Starts one private local backend, installs the app, runs the specs against both, then removes
// everything it made.
import fs from 'node:fs'
import { join, resolve } from 'node:path'
import { once } from 'node:events'
import { spawn, execFileSync } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import { cleanup } from '../scripts/e2e-share-card/cleanup.mjs'
import { localSupabaseApiUrl } from '../scripts/lib/local-supabase-ports.mjs'
import { androidDevice, iosDevice, digest } from './support/device.mjs'
import { openBackend } from './support/local-backend.mjs'
import { attemptAll } from './support/attempts.mjs'
import { readOwned } from './support/owned.mjs'
import { hostPorts } from './support/ports.mjs'
import { redact as redactFor } from './support/public-text.mjs'
import { keepProxyCodes, scanReports } from './support/report-scan.mjs'
import { readSignIns } from './support/sign-in-times.mjs'
import { failuresIn, listTests, testsIn, verifyReport } from './support/tests.mjs'

const framework = import.meta.dirname
const root = resolve(framework, '..')
process.chdir(root)
process.umask(0o077)
const [target, artifact, hash, ...testArgs] = process.argv.slice(2)
const platform = target === 'ios' ? 'ios' : 'android'
if (
  !/^emulator-\d{4}$|^ios$/.test(target) ||
  !/^[a-f0-9]{64}$/.test(hash ?? '') ||
  !fs.statSync(artifact, { throwIfNoEntry: false })?.isFile()
) {
  throw new Error(
    'Usage: node mobilewright/run.mjs <emulator-NNNN|ios> <apk|zip> <sha256> [Playwright arguments]'
  )
}
if (
  process.env.EXPO_PUBLIC_E2E_ACCESS_TOKEN ||
  process.env.EXPO_PUBLIC_E2E_ACCESS_TOKEN_BY_DEVICE ||
  process.env.REDIS_URL ||
  (process.env.SUPABASE_URL && process.env.SUPABASE_URL !== localSupabaseApiUrl())
)
  throw new Error('Run with a clean local environment')
const output = join(root, 'test-results', 'mobilewright')
fs.mkdirSync(output, { recursive: true })
const directory = fs.mkdtempSync(join(output, 'private-'))
const ports = hostPorts(target)
// Twelve minutes fit the CI step. Give a local burn-in more.
const runTimeout = Number(process.env.MW_RUN_TIMEOUT_MS ?? 720_000)
const env = {
  ...process.env,
  CC68_HARNESS_DIR: directory,
  DO_NOT_TRACK: '1',
  CC68_MEMBERS: 'per-test',
  CC68_API_PORT: String(ports.api),
  CC68_WEATHER_PORT: String(ports.weather),
  CC68_AUTH_PROXY_PORT: String(ports.auth),
  MW_TARGET: target,
  MW_RUN_TIMEOUT_MS: String(runTimeout),
}
const native = 'scripts/run-story68-native.mjs'
const bin = (name) => join(framework, 'node_modules/.bin', name)
const started = Date.now()
const report = {
  platform,
  testArgs,
  hash,
  revision: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
  start: new Date(started).toISOString(),
  steps: [],
  passed: false,
  cleanup: false,
}
const services = []
const read = (name) =>
  JSON.parse(fs.readFileSync(join(directory, name + '.json'), 'utf8'))
const active = new Set()
let device,
  backend,
  deadline,
  interrupted = false
const mark = (step) => report.steps.push({ step, ms: Date.now() - started })
function stop(child) {
  if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM')
}
/** Ends a child with everything it started. Each child leads its own process group. */
function kill(child) {
  try {
    process.kill(-child.pid, 'SIGKILL')
  } catch {
    // The whole group has already ended.
  }
}
for (const signal of ['SIGINT', 'SIGTERM'])
  process.once(signal, () => {
    interrupted = true
    // Playwright cleans up its member on SIGINT, and needs the services for that.
    // An interrupt during device setup can leave it waiting, so it gets 30 seconds.
    for (const child of active)
      if (!services.includes(child)) {
        child.kill('SIGINT')
        setTimeout(() => kill(child), 30_000).unref()
      }
  })
function start(name, command, args, { cwd = root, childEnv = env } = {}) {
  if (interrupted) throw new Error('interrupted')
  const fd = fs.openSync(join(directory, name + '.log'), 'wx')
  const child = spawn(command, args, {
    env: childEnv,
    cwd,
    stdio: ['ignore', fd, fd],
    detached: true,
  })
  fs.closeSync(fd)
  active.add(child)
  child.once('exit', () => active.delete(child))
  return child
}
async function run(name, command, args, options) {
  report.stage = name
  const remaining = deadline ? deadline - Date.now() : 180_000
  if (remaining <= 0) throw new Error('deadline')
  const child = start(name, command, args, options)
  const timer = setTimeout(() => stop(child), remaining)
  const force = setTimeout(() => kill(child), remaining + 5000)
  try {
    const [code, signal] = await once(child, 'exit')
    if (code !== 0 || interrupted) {
      report.exit = code ?? signal
      throw new Error(name)
    }
    mark(name)
  } finally {
    clearTimeout(timer)
    clearTimeout(force)
    kill(child)
  }
}
const logged = (name, text) =>
  fs.existsSync(join(directory, name)) &&
  fs.readFileSync(join(directory, name), 'utf8').includes(text)

async function ready() {
  for (let i = 0; i < 200; i++) {
    if (interrupted || services.some((child) => !active.has(child)))
      throw new Error('service_exit')
    if (
      fs.existsSync(join(directory, 'auth-harness.json')) &&
      read('auth-harness').pid === services[0].pid &&
      logged('api.log', 'owned_database_verified') &&
      logged('wardrobe-worker.log', 'Dedicated wardrobe worker started') &&
      logged('community-worker.log', 'Dedicated community worker started') &&
      (await fetch(`http://127.0.0.1:${ports.api}/api/health`, {
        signal: AbortSignal.timeout(1000),
      })
        .then((response) => response.status === 200)
        .catch(() => false))
    )
      return
    await delay(300)
  }
  throw new Error('health')
}

/** Starts the auth proxy, the API with its weather double, and the two workers, once per run. */
async function startServices() {
  const childEnv = { ...env, ...read('owned-env') }
  const service = (name, args, options) =>
    services.push(start(name, process.execPath, args, options))
  service('auth', ['scripts/e2e-share-card/auth.mjs'])
  service('api-server', [native, 'serve', '--harness', directory])
  for (const worker of ['wardrobe', 'community'])
    service(`${worker}-worker`, [`apps/api/dist/src/workers/${worker}.bootstrap.js`], {
      childEnv,
    })
  report.stage = 'health'
  await ready()
}

async function exercise() {
  await run('prepare', process.execPath, ['scripts/e2e-share-card/prepare.mjs'])
  backend = openBackend(directory)
  report.stage = 'artifact-device'
  const publicEnv = read('public-build-env')
  device =
    platform === 'android'
      ? androidDevice(target, artifact, hash, publicEnv, ports)
      : iosDevice(artifact, hash, publicEnv, directory)
  report.abi = device.abi
  report.device = digest(device.id)
  device.install()
  env.MW_DEVICE = device.id
  mark('installed')
  await run('doctor', bin('mobilewright'), ['doctor'], { cwd: framework })
  await startServices()
  report.stage = 'settle'
  report.notRespondingDialogs = (await device.settle?.()) ?? 0
  mark('ready')
  report.setupMs = Date.now() - started
  deadline = Date.now() + runTimeout
  // Playwright's own command accepts every reporter and shard argument; Mobilewright's does not.
  const args = testArgs.some((arg) => arg.startsWith('--project'))
    ? testArgs
    : [`--project=${platform}`, ...testArgs]
  const selected = listTests(framework, args)
  if (!selected.length) throw new Error('no_tests_ran')
  try {
    await run(
      'tests',
      bin('playwright'),
      ['test', '--config=mobilewright.config.ts', ...args],
      { cwd: framework }
    )
  } catch (error) {
    if (!interrupted) checkReport(selected)
    throw error
  }
  checkReport(selected)
  report.passed = true
}

/** Checks Playwright's report against the tests these arguments select. */
function checkReport(selected) {
  const file = join(directory, 'report.json')
  if (!fs.existsSync(file)) throw new Error('no_test_report')
  const parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
  report.tests = { selected: selected.length, ...parsed.stats }
  report.answeredDialogs = testsIn(parsed)
    .flatMap((test) => test.annotations)
    .filter((annotation) => annotation.type === 'answered-dialog')
    .map((annotation) => annotation.description)
  report.failures = failuresIn(parsed).map(sanitizePublicError)
  verifyReport(parsed, selected)
}

const redact = (raw) => redactFor(raw, directory)
const sanitizePublicError = (raw) => redact(raw).slice(0, 200)

/** The element tree Mobilewright attached to its JSON report when the test failed. */
function screenAtFailure() {
  const file = join(directory, 'report.json')
  if (!fs.existsSync(file)) return 'no report'
  const trees = []
  JSON.parse(fs.readFileSync(file, 'utf8'), (key, value) => {
    if (value?.name === 'view-tree-on-failure' && value.body)
      trees.push(Buffer.from(value.body, 'base64').toString('utf8'))
    return value
  })
  return trees.join('\n') || 'no element tree'
}

/** Saves redacted driver log tails for CI. The service logs stay private. */
function saveFailureLogs() {
  const destination = process.env.MW_FAILURE_DIR
  if (!destination) return
  const names = fs
    .readdirSync(directory)
    .filter((name) => [`${report.stage}.log`, 'doctor.log', 'tests.log'].includes(name))
  const body = names.map((name) => {
    const text = fs.readFileSync(join(directory, name), 'utf8')
    return `===== ${name} =====\n${redact(text).split('\n').slice(-120).join('\n')}`
  })
  body.push(`===== screen at failure =====\n${redact(screenAtFailure())}`)
  if (platform === 'android')
    body.push(`===== device at failure =====\n${redact(device?.diagnose?.() ?? '')}`)
  fs.mkdirSync(destination, { recursive: true })
  fs.writeFileSync(
    join(destination, `${platform}-${started}.log`),
    [`stage=${report.stage} error=${report.error}`, ...body].join('\n\n') + '\n'
  )
}

/**
 * Looks for a code, an address or a token in what the run wrote: the reports of a run that passed,
 * the device log, and the failure logs CI would upload. A failed run's own report shows the screen
 * and stays in the private directory. A failure log with a finding is deleted.
 */
async function scanWritten() {
  const files = (names) => names.map((name) => join(directory, name))
  const published = process.env.MW_FAILURE_DIR
  const errors = await attemptAll([
    () => report.passed && scanReports(directory, files(['report.json', 'tests.log'])),
    () => {
      const log = device?.log?.()
      if (log === undefined) return
      fs.writeFileSync(join(directory, 'device.log'), log)
      scanReports(directory, files(['device.log']), { codes: false })
    },
    () => {
      if (!published || !fs.existsSync(published)) return
      try {
        scanReports(directory, [published])
      } catch (error) {
        fs.rmSync(published, { recursive: true })
        throw error
      }
    },
  ])
  if (errors.length) throw new Error(errors.map((error) => error.message).join('; '))
}

/** Each test deletes what it owns. Anything still here is named first, and deleted after that. */
async function removeOwned() {
  const owned = readOwned(directory)
  const errors = await attemptAll([
    async () => {
      const left = await backend.survivors(owned)
      if (left.length) throw new Error(`member_leak: ${left.join(', ')}`)
    },
    async () => owned.push(...(await backend.findFiles(owned))),
    () => backend.removeOwned(owned),
    async () => {
      if (!read('resources').cleanedAt) await cleanup(directory)
    },
    async () => {
      const left = await backend.survivors(owned)
      if (left.length) throw new Error(`not_removed: ${left.join(', ')}`)
      if (await backend.databaseExists()) throw new Error('database_leak')
    },
  ])
  if (errors.length)
    throw new AggregateError(errors, errors.map((error) => error.message).join('; '))
}

async function stopServices() {
  await Promise.all(
    services.map(async (child) => {
      if (!active.has(child)) return
      const exited = once(child, 'exit')
      stop(child)
      const timer = setTimeout(() => kill(child), 10_000)
      try {
        await exited
      } finally {
        clearTimeout(timer)
      }
    })
  )
  if (
    fs.existsSync(join(directory, 'auth-harness.json')) &&
    fs.existsSync(read('auth-harness').otpDir)
  )
    throw new Error('otp_cleanup')
}

try {
  await exercise()
} catch (error) {
  process.exitCode = 1
  const rawMessage = error instanceof Error ? error.message : String(error)
  report.error = interrupted ? 'interrupted' : sanitizePublicError(rawMessage)
  try {
    saveFailureLogs()
  } catch {
    // Diagnostics must preserve the original failure.
  }
} finally {
  const teardownStart = Date.now()
  const errors = await attemptAll([
    // Before the auth proxy deletes its codes and the device is cleaned.
    () => keepProxyCodes(directory),
    scanWritten,
    () => device?.close(),
    stopServices,
    // A run that failed inside `prepare` still owns its database and Redis.
    async () => {
      if (backend) await removeOwned()
      else if (fs.existsSync(join(directory, 'resources.json'))) await cleanup(directory)
    },
  ])
  report.teardownMs = Date.now() - teardownStart
  report.cleanup = errors.length === 0
  report.memberSetupMs = fs.existsSync(join(directory, 'member-setup.jsonl'))
    ? fs
        .readFileSync(join(directory, 'member-setup.jsonl'), 'utf8')
        .trim()
        .split('\n')
        .map(Number)
    : []
  report.signInMs = readSignIns(directory)
  if (errors.length) {
    report.passed = false
    // The first failure stays first, and nothing the cleanup found hides behind it.
    report.error = [report.error, ...errors.map((error) => redact(error.message))]
      .filter(Boolean)
      .join('; ')
  }
  report.end = new Date().toISOString()
  report.durationMs = Date.now() - started
  if (!report.cleanup || interrupted) process.exitCode = 1
  if (!process.exitCode) fs.rmSync(directory, { recursive: true })
  else console.error('Private diagnostics:', directory)
  fs.appendFileSync(join(output, 'attempts.jsonl'), JSON.stringify(report) + '\n')
  console.log(JSON.stringify(report))
}
