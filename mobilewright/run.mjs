// Boots a private local backend and a clean app, runs the specs, then removes everything it made.
import fs from 'node:fs'
import { join, resolve } from 'node:path'
import { once } from 'node:events'
import { spawn, execFileSync } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import { cleanup } from '../scripts/e2e-share-card/cleanup.mjs'
import { localSupabaseApiUrl } from '../scripts/lib/local-supabase-ports.mjs'
import { loadFixture } from './support/local-backend.mjs'
import { androidDevice, iosDevice, digest } from './support/device.mjs'

const framework = import.meta.dirname
const root = resolve(framework, '..')
process.chdir(root)
process.umask(0o077)
const [target, scope, artifact, hash, ...rest] = process.argv.slice(2)
const platform = target === 'ios' ? 'ios' : 'android'
if (
  !/^emulator-\d{4}$|^ios$/.test(target) ||
  !['signin', 'member'].includes(scope) ||
  rest.length ||
  !/^[a-f0-9]{64}$/.test(hash ?? '') ||
  !fs.statSync(artifact, { throwIfNoEntry: false })?.isFile()
) {
  throw new Error(
    'Usage: node mobilewright/run.mjs <emulator-NNNN|ios> <signin|member> <apk|zip> <sha256>'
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
const env = {
  ...process.env,
  CC68_HARNESS_DIR: directory,
  DO_NOT_TRACK: '1',
  MW_CASE: scope,
  MW_PLATFORM: platform,
}
const cli = join(framework, 'node_modules/.bin/mobilewright')
const native = 'scripts/run-story68-native.mjs'
const started = Date.now()
const report = {
  platform,
  scope,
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
  fixture,
  deadline,
  interrupted = false
const mark = (step) => report.steps.push({ step, ms: Date.now() - started })
function stop(child) {
  if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM')
}
for (const signal of ['SIGINT', 'SIGTERM'])
  process.once(signal, () => {
    interrupted = true
    for (const child of active) stop(child)
  })
function start(name, command, args, cwd = root) {
  if (interrupted) throw new Error('interrupted')
  const fd = fs.openSync(join(directory, name + '.log'), 'wx')
  const child = spawn(command, args, { env, cwd, stdio: ['ignore', fd, fd] })
  fs.closeSync(fd)
  active.add(child)
  child.once('exit', () => active.delete(child))
  return child
}
async function run(name, command, args, cwd = root) {
  report.stage = name
  const remaining = deadline ? deadline - Date.now() : 180_000
  if (remaining <= 0) throw new Error('deadline')
  const child = start(name, command, args, cwd)
  const timer = setTimeout(() => stop(child), remaining)
  const force = setTimeout(() => child.kill('SIGKILL'), remaining + 5000)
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
  }
}
async function ready() {
  for (let i = 0; i < 100; i++) {
    if (interrupted || services.some((child) => !active.has(child)))
      throw new Error('service_exit')
    if (
      fs.existsSync(join(directory, 'auth-harness.json')) &&
      fs.existsSync(join(directory, 'owned-processes.json')) &&
      read('auth-harness').pid === services[0].pid &&
      read('owned-processes').harnessPid === services[1].pid &&
      fs
        .readFileSync(join(directory, 'api.log'), 'utf8')
        .includes('owned_database_verified') &&
      (await fetch('http://127.0.0.1:4088/api/health', {
        signal: AbortSignal.timeout(1000),
      })
        .then((res) => res.ok)
        .catch(() => false))
    )
      return
    await delay(300)
  }
  throw new Error('health')
}

async function exercise() {
  await run('prepare', process.execPath, ['scripts/e2e-share-card/prepare.mjs'])
  report.stage = 'fixture'
  fixture = loadFixture(directory)
  await fixture.session()
  if (scope === 'member') {
    env.MW_SHOES_ID = await fixture.seedShoes()
    await fixture.material(env.MW_SHOES_ID, 'cotton')
  }
  report.stage = 'artifact-device'
  const publicEnv = read('public-build-env')
  device =
    platform === 'android'
      ? androidDevice(target, artifact, hash, publicEnv)
      : iosDevice(artifact, hash, publicEnv, directory)
  report.abi = device.abi
  report.device = digest(device.id)
  device.install()
  env.MW_DEVICE = device.id
  mark('installed')
  await run('doctor', cli, ['doctor'], framework)
  services.push(start('auth', process.execPath, ['scripts/e2e-share-card/auth.mjs']))
  services.push(
    start('api-server', process.execPath, [native, 'serve', '--harness', directory])
  )
  report.stage = 'health'
  await ready()
  report.stage = 'settle'
  report.notRespondingDialogs = (await device.settle?.()) ?? 0
  mark('ready')
  const since = Date.now()
  report.setupMs = since - started
  deadline = since + (scope === 'signin' ? 240_000 : 420_000)
  await run(
    'mobilewright',
    cli,
    ['test', '--workers=1', '--retries=0', '--forbid-only', '--grep', `@${scope}`],
    framework
  )
  verifyMobilewrightReport()
  await fixture.session(since)
  report.uiMs = Date.now() - since
  report.stage = 'evidence'
  if (scope === 'member') await verifyMemberEvidence()
  mark('verified')
  report.passed = true
}

async function verifyMemberEvidence() {
  for (const name of [
    'tab-navigation',
    'garment-detail-tag-edit-saved',
    'garment-detail-tag-edit-flow',
  ]) {
    const file = join(directory, `${platform}-${name}.png`)
    if (!fs.existsSync(file)) throw new Error(`missing_png:${name}`)
    if (fs.readFileSync(file).subarray(0, 8).toString('hex') !== '89504e470d0a1a0a')
      throw new Error(`invalid_png:${name}`)
  }
  await fixture.material(env.MW_SHOES_ID, 'cotton')
}

function verifyMobilewrightReport() {
  const reportFile = join(directory, 'results', 'report.json')
  if (!fs.existsSync(reportFile)) throw new Error('missing_report')
  const parsed = JSON.parse(fs.readFileSync(reportFile, 'utf8'))
  const stats = parsed?.stats ?? {}
  const titles = []
  const collect = (suites = []) => {
    for (const suite of suites) {
      for (const spec of suite.specs ?? [])
        if (typeof spec.title === 'string') titles.push(spec.title)
      collect(suite.suites)
    }
  }
  collect(parsed?.suites)
  const expectedTag = scope === 'member' ? 'MW-MEMBER' : 'MW-SIGNIN'
  if (
    stats.expected !== 1 ||
    stats.unexpected !== 0 ||
    stats.skipped !== 0 ||
    stats.flaky !== 0 ||
    !titles.some((title) => title.includes(expectedTag))
  )
    throw new Error('missing_case')
}

function redact(raw) {
  let text = String(raw ?? 'unknown')
  const ownedPath = join(directory, 'owned-env.json')
  if (fs.existsSync(ownedPath)) {
    try {
      const owned = JSON.parse(fs.readFileSync(ownedPath, 'utf8'))
      for (const value of Object.values(owned)) {
        if (typeof value === 'string' && value.length >= 12)
          text = text.split(value).join('[redacted]')
      }
    } catch {
      // Fall through to pattern scrubbing if owned-env is unreadable.
    }
  }
  return text
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[redacted-jwt]')
    .replace(/(?:postgres(?:ql)?|rediss?):\/\/\S+/gi, '[redacted-url]')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[redacted-email]')
    .replace(/\/[^\s"']+\/private-[A-Za-z0-9]+[^\s"']*/g, '[private-dir]')
    .replace(/\b\d{6,10}\b/g, '[redacted-code]')
}

const sanitizePublicError = (raw) => redact(raw).slice(0, 200)

/** The element tree Mobilewright attached to its JSON report when the test failed. */
function screenAtFailure() {
  const file = join(directory, 'results', 'report.json')
  if (!fs.existsSync(file)) return 'no report'
  const trees = []
  JSON.parse(fs.readFileSync(file, 'utf8'), (key, value) => {
    if (value?.name === 'view-tree-on-failure' && value.body)
      trees.push(Buffer.from(value.body, 'base64').toString('utf8'))
    return value
  })
  return trees.join('\n') || 'no element tree'
}

/** Saves redacted driver log tails for CI. The auth and API service logs stay private. */
function saveFailureLogs() {
  const destination = process.env.MW_FAILURE_DIR
  if (!destination) return
  const names = fs
    .readdirSync(directory)
    .filter((name) =>
      [`${report.stage}.log`, 'doctor.log', 'mobilewright.log'].includes(name)
    )
    .filter((name) => !['auth.log', 'api-server.log', 'api.log'].includes(name))
  const body = names.map((name) => {
    const text = fs.readFileSync(join(directory, name), 'utf8')
    return `===== ${name} =====\n${redact(text).split('\n').slice(-120).join('\n')}`
  })
  body.push(`===== screen at failure =====\n${redact(screenAtFailure())}`)
  if (platform === 'android')
    body.push(`===== device at failure =====\n${redact(device?.diagnose?.() ?? '')}`)
  fs.mkdirSync(destination, { recursive: true })
  fs.writeFileSync(
    join(destination, `${platform}-${scope}-${started}.log`),
    [`stage=${report.stage} error=${report.error}`, ...body].join('\n\n') + '\n'
  )
}

try {
  await exercise()
} catch (error) {
  process.exitCode = 1
  const rawMessage = error instanceof Error ? error.message : String(error)
  report.error = sanitizePublicError(rawMessage)
  try {
    saveFailureLogs()
  } catch {
    // Diagnostics must preserve the original failure.
  }
} finally {
  const teardownStart = Date.now()
  const evidence = join(directory, 'candidate.jsonl')
  if (fs.existsSync(evidence))
    report.candidate = fs
      .readFileSync(evidence, 'utf8')
      .trim()
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line))
  const results = await Promise.allSettled([
    (async () => {
      device?.close()
    })(),
    (async () => {
      await Promise.all(
        services.map(async (child) => {
          if (!active.has(child)) return
          const exited = once(child, 'exit')
          stop(child)
          const timer = setTimeout(() => child.kill('SIGKILL'), 10000)
          try {
            await exited
          } finally {
            clearTimeout(timer)
          }
        })
      )
      if (
        fs.existsSync(join(directory, 'resources.json')) &&
        !read('resources').cleanedAt
      )
        await cleanup(directory)
      if (fixture) await fixture.verifyCleanup()
      if (
        fs.existsSync(join(directory, 'auth-harness.json')) &&
        fs.existsSync(read('auth-harness').otpDir)
      )
        throw new Error('otp_cleanup')
    })(),
  ])
  report.teardownMs = Date.now() - teardownStart
  report.cleanup = results.every((item) => item.status === 'fulfilled')
  if (!report.cleanup) {
    report.passed = false
    report.error ??= 'cleanup_failed'
    report.cleanupErrors = results
      .filter((item) => item.status === 'rejected')
      .map((item) =>
        sanitizePublicError(
          item.reason instanceof Error ? item.reason.message : String(item.reason)
        )
      )
  }
  report.end = new Date().toISOString()
  report.durationMs = Date.now() - started
  if (!report.cleanup || interrupted) process.exitCode = 1
  if (!process.exitCode) fs.rmSync(directory, { recursive: true })
  else console.error('Private diagnostics:', directory)
  fs.appendFileSync(join(output, 'attempts.jsonl'), JSON.stringify(report) + '\n')
  console.log(JSON.stringify(report))
}
