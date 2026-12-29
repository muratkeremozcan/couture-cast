// Local feasibility only. Each invocation owns a new Story 6.8 database and identity.
import fs from 'node:fs'
import { join, resolve } from 'node:path'
import { once } from 'node:events'
import { spawn, execFileSync } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import { cleanup } from '../../scripts/e2e-share-card/cleanup.mjs'
import {
  iosDriverGlobalArgs,
  iosDriverTestArgs,
} from '../../scripts/ci/native-ios-maestro-driver.mjs'
import { MAESTRO_BIN } from '../../scripts/maestro-version.mjs'
import { localSupabaseApiUrl } from '../../scripts/lib/local-supabase-ports.mjs'
import { loadFixture } from '../support/local-backend.mjs'
import { androidDevice, iosDevice, bundle, digest, DRIVER_PATTERN } from './device.mjs'

const framework = resolve(import.meta.dirname, '..')
const root = resolve(framework, '..')
process.chdir(root)
process.umask(0o077)
const [target, arm, scope, artifact, hash, ...rest] = process.argv.slice(2)
const platform = target === 'ios' ? 'ios' : 'android'
const faultArg =
  rest.length === 1 && rest[0].startsWith('--fault-witness=') ? rest[0] : null
const faultWitness = faultArg ? faultArg.slice('--fault-witness='.length) : null
const extraArgs = faultArg ? [] : rest
if (
  !/^emulator-\d{4}$|^ios$/.test(target) ||
  !['B', 'C'].includes(arm) ||
  !['signin', 'member'].includes(scope) ||
  extraArgs.length ||
  (faultWitness && (faultWitness !== 'persist-cotton' || scope !== 'member')) ||
  (faultWitness && process.env.MW_SCORED === '1') ||
  !/^[a-f0-9]{64}$/.test(hash ?? '') ||
  !fs.statSync(artifact, { throwIfNoEntry: false })?.isFile()
) {
  throw new Error(
    'Usage: node mobilewright/experiment/run.mjs <emulator-NNNN|ios> <B|C> <signin|member> <apk|zip> <sha256> [--fault-witness=persist-cotton]'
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
  MOBILEWRIGHT_FIRST_ATTEMPT: '1',
  MAESTRO_CLI_NO_ANALYTICS: '1',
  DO_NOT_TRACK: '1',
  MW_CASE: scope,
  MW_PLATFORM: platform,
  MAESTRO_SHOTS: directory,
  MAESTRO_APP_ID: bundle,
}
const cli = join(framework, 'node_modules/.bin/mobilewright')
const native = 'scripts/run-story68-native.mjs'
const started = Date.now()
const report = {
  platform,
  arm,
  scope,
  hash,
  revision: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
  start: new Date(started).toISOString(),
  scored: process.env.MW_SCORED === '1',
  cold: process.env.MW_COLD === '1',
  batch: process.env.MW_BATCH ? Number(process.env.MW_BATCH) : null,
  order: process.env.MW_ORDER ?? null,
  attempt: process.env.MW_ATTEMPT ? Number(process.env.MW_ATTEMPT) : null,
  ...(faultWitness ? { faultWitness } : {}),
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
    env.MAESTRO_SHOES_ID = env.MW_SHOES_ID
    await fixture.material(env.MW_SHOES_ID, 'cotton')
    if (faultWitness === 'persist-cotton') {
      await fixture.installPersistCottonFault()
      mark('fault-witness:' + faultWitness)
    }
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
  if (arm === 'C') await run('doctor', cli, ['doctor'], framework)
  services.push(start('auth', process.execPath, ['scripts/e2e-share-card/auth.mjs']))
  services.push(
    start('api-server', process.execPath, [native, 'serve', '--harness', directory])
  )
  report.stage = 'health'
  await ready()
  mark('ready')
  const since = Date.now()
  report.setupMs = since - started
  deadline = since + (scope === 'signin' ? 900_000 : 1_200_000)
  if (arm === 'B') {
    device.launch()
    await run('signin', process.execPath, [
      native,
      'signin',
      '--platform',
      platform,
      '--device',
      device.serial,
      '--harness',
      directory,
    ])
    await fixture.session(since)
    if (scope === 'member') {
      for (const [step, material] of [
        ['save', 'wool'],
        ['restore', 'cotton'],
      ]) {
        const name = 'member-' + step
        await run(name, fs.existsSync(MAESTRO_BIN) ? MAESTRO_BIN : 'maestro', [
          '--device',
          device.serial,
          ...iosDriverGlobalArgs(platform),
          'test',
          ...iosDriverTestArgs({ platform, directory, device: device.serial }),
          '--test-output-dir',
          join(directory, name),
          '--debug-output',
          join(directory, name),
          'mobilewright/experiment/maestro/' + name + '.yaml',
        ])
        await fixture.material(env.MW_SHOES_ID, material)
        mark('backend-' + material)
      }
    }
  } else {
    await run(
      'mobilewright',
      cli,
      ['test', '--workers=1', '--retries=0', '--forbid-only', '--grep', `@${scope}`],
      framework
    )
    verifyMobilewrightReport()
    await fixture.session(since)
  }
  report.uiMs = Date.now() - since
  report.stage = 'evidence'
  if (scope === 'member') await verifyMemberEvidence()
  mark('verified')
  report.passed = true
}

async function verifyMemberEvidence() {
  const expectedShots = [
    ['tab-navigation', 'member-save'],
    ['garment-detail-tag-edit-saved', 'member-save'],
    ['garment-detail-tag-edit-flow', 'member-restore'],
  ]
  for (const [name, maestroStep] of expectedShots) {
    const file = resolveEvidenceScreenshot(name, maestroStep)
    if (
      !fs.existsSync(file) ||
      fs.readFileSync(file).subarray(0, 8).toString('hex') !== '89504e470d0a1a0a'
    )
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

function resolveEvidenceScreenshot(name, maestroStep) {
  if (arm === 'C') return join(directory, `C-${platform}-${name}.png`)
  const stepDir = join(directory, maestroStep)
  const runs = fs.existsSync(stepDir)
    ? fs
        .readdirSync(stepDir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) =>
          join(stepDir, entry.name, maestroStep, 'takeScreenshot', `${name}.png`)
        )
        .filter((candidate) => fs.existsSync(candidate))
    : []
  if (runs.length !== 1) throw new Error(`missing_png:${name}`)
  return runs[0]
}

function walkFiles(dir) {
  if (!fs.existsSync(dir)) return []
  const found = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) found.push(...walkFiles(full))
    else if (entry.isFile()) found.push(full)
  }
  return found
}

function classifyArmC() {
  const log = join(directory, 'mobilewright.log')
  if (!fs.existsSync(log)) return 'unknown'
  const text = fs.readFileSync(log, 'utf8')
  if (DRIVER_PATTERN.test(text)) return 'driver_or_input'
  if (/ExpectError:|Timed out \d+ms waiting for expect/.test(text))
    return 'product_assertion'
  return 'unknown'
}

const INPUT_SIGNATURES = new Set([
  'driver-connection',
  'keyboard-slow',
  'keyboard-not-responding',
  'android-anr',
  'app-input-timeout',
])

function mapNativeDiagnostics(parsed) {
  const kind = parsed?.classification
  if (['driverconnection', 'snapshot', 'harnessstop', 'holddeadline'].includes(kind))
    return 'driver_or_input'
  if (kind === 'assertion') return 'product_assertion'
  if (kind === 'elementtimeout') {
    const signatures = Array.isArray(parsed.signatures) ? parsed.signatures : []
    return signatures.some((sig) => INPUT_SIGNATURES.has(sig))
      ? 'driver_or_input'
      : 'unknown'
  }
  return 'unknown'
}

function classifyArmB(stage) {
  const stepLog = join(directory, `${stage}.log`)
  if (fs.existsSync(stepLog)) {
    const text = fs.readFileSync(stepLog, 'utf8')
    if (DRIVER_PATTERN.test(text)) return 'driver_or_input'
    if (
      /Assertion is false/.test(text) &&
      /garment-detail-material|assertVisible|extendedWaitUntil/i.test(text)
    )
      return 'product_assertion'
  }
  const diag = join(directory, `native-flow-diagnostics-${platform}.json`)
  if (!fs.existsSync(diag)) return 'unknown'
  try {
    return mapNativeDiagnostics(JSON.parse(fs.readFileSync(diag, 'utf8')))
  } catch {
    return 'unknown'
  }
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

/** Saves redacted driver log tails for CI. The auth and API service logs stay private. */
function saveFailureLogs() {
  const destination = process.env.MW_FAILURE_DIR
  if (!destination) return
  const names = fs
    .readdirSync(directory)
    .filter(
      (name) =>
        [`${report.stage}.log`, 'doctor.log', 'mobilewright.log'].includes(name) ||
        /^maestro-.*\.log$|^native-flow-diagnostics-.*\.json$/.test(name)
    )
    .filter((name) => !['auth.log', 'api-server.log', 'api.log'].includes(name))
  const body = names.map((name) => {
    const text = fs.readFileSync(join(directory, name), 'utf8')
    return `===== ${name} =====\n${redact(text).split('\n').slice(-120).join('\n')}`
  })
  fs.mkdirSync(destination, { recursive: true })
  fs.writeFileSync(
    join(
      destination,
      `${arm}-${scope}-b${report.batch ?? 0}-a${report.attempt ?? 0}.log`
    ),
    [`stage=${report.stage} error=${report.error}`, ...body].join('\n\n') + '\n'
  )
}

function classifyFailure(stage, message) {
  if (['prepare', 'fixture', 'artifact-device', 'doctor', 'health'].includes(stage))
    return 'infra_or_setup'
  if (stage === 'evidence' || /missing_png|invalid_png|missing_case/.test(message))
    return 'evidence_missing'
  if (/material_mismatch|identity_unproven|stale_session/.test(message))
    return 'product_assertion'
  return arm === 'C' ? classifyArmC() : classifyArmB(stage)
}

function captureEvidenceStatus() {
  const files = walkFiles(directory)
  const screenshot = files.some((file) => file.endsWith('.png'))
  const viewTree = files.some(
    (file) =>
      file.endsWith('error-context.md') ||
      (file.endsWith('.json') &&
        (file.includes('view-tree') ||
          file.includes('viewTree') ||
          file.includes('hierarchy')))
  )
  const jsonReport = fs.existsSync(join(directory, 'results', 'report.json'))
  const logs = files.some((file) => file.endsWith('.log'))
  return {
    screenshot,
    viewTree,
    jsonReport,
    logs,
    status: logs && (screenshot || viewTree || jsonReport) ? 'captured' : 'partial',
  }
}

try {
  await exercise()
} catch (error) {
  process.exitCode = 1
  const rawMessage = error instanceof Error ? error.message : String(error)
  report.error = sanitizePublicError(rawMessage)
  report.failureClass = classifyFailure(report.stage, rawMessage)
  report.capture = captureEvidenceStatus()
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
    report.failureClass ??= 'cleanup_leak'
    report.capture ??= captureEvidenceStatus()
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
