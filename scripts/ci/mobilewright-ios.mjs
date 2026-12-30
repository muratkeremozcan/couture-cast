#!/usr/bin/env node
// Learning path Step 135: Mobilewright on a hosted Mac.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-135-mobilewright-on-a-hosted-mac
//
// Runs the Mobilewright iOS specs once on this Mac, measures the host meanwhile, and judges the run.
//
//   node scripts/ci/mobilewright-ios.mjs run --app <folder> --out <folder>
//        [--suite specs|fills] [--fault none|wrong-material|stopped-api]
//
// <folder> of --app is what `standalone-app.mjs prepare --platform ios` made. --out receives
// summary.json and, when a test failed, the evidence. The launcher writes its evidence to a private
// folder first, and only files that public-text.mjs finds clean are copied to --out.
//
// A fault breaks the backend once the app has asked for its sign-in code, so the test has read a
// correct database and a healthy API first. Then the command passes only when the garment edit went
// red at the step and on the screen the fault belongs to, and left complete evidence.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFile, spawn } from 'node:child_process'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { parseArgs, promisify } from 'node:util'
import { readOwned } from '../../mobilewright/support/owned.mjs'
import { privateFindings, redact } from '../../mobilewright/support/public-text.mjs'
import { compressorMB, projectMemory } from './native-host-evidence.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))

const GARMENT_EDIT =
  'wardrobe/garment-detail-tag-edit-flow.spec.ts › a garment tag edit survives a relaunch'
const FILLS =
  'ios/fill.spec.ts › the email field takes 10 fills in a row with the keyboard open'

/** The arguments of each suite, and the tests that have to pass, once per run of each. */
export const SUITES = Object.freeze({
  specs: Object.freeze({
    args: Object.freeze([
      'auth/signin.spec',
      'navigation/sanity.spec',
      'wardrobe/garment-detail-tag-edit-flow.spec',
    ]),
    tests: Object.freeze([
      'auth/signin.spec.ts › a signed-out member signs in with an emailed code',
      'auth/signin.spec.ts › a cleared app starts signed out while its last member still has a session',
      'navigation/sanity.spec.ts › a signed-in member reopens the app and reaches Profile',
      GARMENT_EDIT,
    ]),
  }),
  fills: Object.freeze({
    args: Object.freeze(['ios/fill.spec', '--repeat-each=10']),
    tests: Object.freeze(Array(10).fill(FILLS)),
  }),
  // The spec a fault breaks. It reads its garments first, then signs in and opens them.
  fault: Object.freeze({
    args: Object.freeze(['wardrobe/garment-detail-tag-edit-flow.spec']),
    tests: Object.freeze([GARMENT_EDIT]),
  }),
})

async function connect(connectionString) {
  const { default: pg } = await import('pg')
  const client = new pg.Client({ connectionString })
  await client.connect()
  return client
}

/** What each fault breaks, and the failed step, message and screen that prove the spec saw it. */
export const FAULTS = Object.freeze({
  'wrong-material': Object.freeze({
    async plant(directory, open = connect) {
      const member = readOwned(directory).find((row) => row.kind === 'user')
      const db = await open(readJson(directory, 'owned-env').DATABASE_URL)
      try {
        const { rowCount } = await db.query(
          "UPDATE \"GarmentItem\" SET material = 'wool' WHERE user_id = $1 AND category = 'shoes' AND material = 'cotton'",
          [member?.id]
        )
        if (rowCount !== 1) throw new Error(`fault_rows:${rowCount}`)
      } finally {
        await db.end()
      }
    },
    step: /garment-detail-material/,
    message: /text "Cotton", but got "Wool"/,
    screen: /"Wool"/,
  }),
  'stopped-api': Object.freeze({
    async plant(directory) {
      process.kill(readJson(directory, 'owned-processes').apiPid, 'SIGKILL')
    },
    // The app asks the API who signed in before it leaves the sign-in screen, and says that it cannot.
    step: /sign-in\.ts:\d+: .*notification-settings-screen/,
    message: /Expected element to be visible, but it was not/,
    screen: /"Sign-in is down\. Try again soon\."/,
  }),
})

const readJson = (directory, name) =>
  JSON.parse(fs.readFileSync(path.join(directory, `${name}.json`), 'utf8'))

/** Whether local Auth has answered this request of the run with 200. */
export function authAnswered(directory, request) {
  try {
    return readJson(directory, 'auth-observations').some(
      (row) => row.path === request && row.status === 200
    )
  } catch {
    return false // The run has not started its auth proxy, or is writing the file.
  }
}

/** Plants the fault once the app has asked for its code. False when the run ended before that. */
async function plantWhenReady(fault, running) {
  while (!running.ended) {
    const directory = running.directory()
    if (directory && authAnswered(directory, '/auth/v1/otp')) {
      await FAULTS[fault].plant(directory)
      return true
    }
    await delay(100)
  }
  return false
}

const execute = promisify(execFile)
const probe = (command, args) =>
  execute(command, args, { timeout: 10_000 }).then(
    ({ stdout }) => stdout,
    () => ''
  )
async function sampleHost(started) {
  const [swap, pressure, vm] = await Promise.all([
    probe('sysctl', ['vm.swapusage']),
    probe('memory_pressure', ['-Q']),
    probe('vm_stat', []),
  ])
  return {
    second: Math.round((Date.now() - started) / 1000),
    load1: Math.round(os.loadavg()[0]),
    ...projectMemory(swap, pressure),
    compressorMB: compressorMB(vm),
  }
}

/** The worst reading of each measure, and null for one no sample could read. */
export function hostPeaks(samples) {
  const worst = (key, pick) => {
    const values = samples.map((sample) => sample[key]).filter(Number.isFinite)
    return values.length ? pick(...values) : null
  }
  return {
    samples: samples.length,
    maxLoad1: worst('load1', Math.max),
    maxSwapUsedMB: worst('swapUsedMB', Math.max),
    maxCompressorMB: worst('compressorMB', Math.max),
    minMemoryFreePercent: worst('memoryPressureFreePercent', Math.min),
  }
}

/** The report run.mjs prints last, or null when it died before that. */
export function lastReport(output) {
  const line = output.trim().split('\n').at(-1) ?? ''
  try {
    const report = JSON.parse(line)
    return typeof report?.passed === 'boolean' ? report : null
  } catch {
    return null
  }
}

/** The text of one section of the evidence, or an empty one. */
export function section(evidence, name) {
  const [, after = ''] = evidence.split(`===== ${name} =====\n`)
  return after.split('\n\n=====')[0].trim()
}

const COMPLETE = {
  'step at failure': (body) => /^> .+:\d+: /m.test(body),
  'screen at failure': (body) => /^picture (?:\d+|withheld: .+)$/.test(body),
  'element tree at failure': (body) => /^\[\s*\{/.test(body),
  // A line of our app's own process. An error, a header or an empty log has none.
  'device at failure': (body) => /\sCoutureCastStory68\[/.test(body),
}
/** The sections of a failed run's evidence that hold nothing to read. */
export const evidenceGaps = (evidence) =>
  Object.entries(COMPLETE)
    .filter(([name, complete]) => !complete(section(evidence, name)))
    .map(([name]) => `missing: ${name}`)

function greenProblems({ report, exit, suite }) {
  const left = [...(report.tests?.passed ?? [])]
  const missing = SUITES[suite].tests.filter((name) => {
    const at = left.indexOf(name)
    if (at >= 0) left.splice(at, 1)
    return at < 0
  })
  return [
    !report.passed && `the run failed: ${report.error}`,
    exit !== 0 && `the launcher ended with ${exit}`,
    ...missing.map((name) => `did not pass: ${name}`),
  ]
}

function faultProblems({ report, exit, fault, planted, verified, evidence }) {
  const expected = FAULTS[fault]
  const step = section(evidence, 'step at failure')
  const [, title] = GARMENT_EDIT.split(' › ')
  return [
    !planted && 'the fault was never planted',
    !verified && 'local Auth never accepted the code',
    report.passed && 'the spec passed with the fault in place',
    exit !== 1 && `the launcher ended with ${exit}`,
    !(step.startsWith(`${title}\n`) && expected.step.test(step)) &&
      `failed at another step: ${step}`,
    !expected.message.test(report.error ?? '') &&
      `failed for another reason: ${report.error}`,
    !expected.screen.test(section(evidence, 'element tree at failure')) &&
      'the screen does not show the fault',
  ]
}

/**
 * The problems of a finished run, empty when it did what was asked. Without a fault every named test
 * passed. With one, the garment edit failed at its step and the evidence shows it. `exit` is the
 * launcher's exit code, or the signal that ended it.
 */
export function judge(run) {
  if (!run.report) return [`the run ended with ${run.exit} and no report`]
  return [
    !run.report.cleanup && 'the run left something behind',
    ...(run.fault === 'none' ? greenProblems(run) : faultProblems(run)),
    ...(run.report.passed ? [] : evidenceGaps(run.evidence)),
  ].filter(Boolean)
}

/** Starts the launcher with these arguments. `ended` turns true once it has closed its output. */
function launch({ launcher, runs, app, staging, args }) {
  fs.mkdirSync(runs, { recursive: true })
  const known = new Set(fs.readdirSync(runs))
  const child = spawn(
    process.execPath,
    [
      launcher,
      'ios',
      path.resolve(app, 'story68-ios-simulator.zip'),
      fs.readFileSync(path.join(app, 'artifact.sha256'), 'utf8').trim(),
      ...args,
    ],
    {
      cwd: root,
      env: { ...process.env, MW_FAILURE_DIR: staging },
      stdio: ['ignore', 'pipe', 'pipe'],
    }
  )
  const running = {
    output: '',
    ended: false,
    exit: null,
    /** The private folder of this run, once the launcher has made it. */
    directory() {
      const name = fs
        .readdirSync(runs)
        .find((entry) => entry.startsWith('private-') && !known.has(entry))
      return name && path.join(runs, name)
    },
  }
  child.stdout.on('data', (chunk) => {
    running.output += chunk
    process.stdout.write(chunk)
  })
  createInterface({ input: child.stderr }).on('line', (line) =>
    console.error(redact(line, running.directory()))
  )
  running.finished = once(child, 'close').then(([code, signal]) => {
    running.exit = code ?? signal
    running.ended = true
  })
  return running
}

async function sampleUntilEnd(running, started) {
  const samples = []
  while (!running.ended) {
    samples.push(await sampleHost(started))
    // The last wait must not hold up the end of this process.
    await Promise.race([running.finished, delay(5000, undefined, { ref: false })])
  }
  return samples
}

/** The launcher's evidence as one text. */
const readEvidence = (staging) =>
  fs
    .readdirSync(staging)
    .filter((name) => name.endsWith('.log'))
    .map((name) => fs.readFileSync(path.join(staging, name), 'utf8'))
    .join('\n')

/** Copies the evidence to the public folder, all of it or none. Returns what kept it private. */
function publishEvidence(staging, out, evidence, directory) {
  const found = privateFindings(evidence, directory)
  if (found.length) return found.map((kind) => `kept private, it holds: ${kind}`)
  fs.cpSync(staging, out, { recursive: true })
  return []
}

/** Writes summary.json and shows it, without the single samples, in the log and the job page. */
function publishSummary(out, summary, directory) {
  // Only texts can hold something private. The rule for codes would take a duration for one.
  const clean = JSON.parse(
    JSON.stringify(summary, (_, value) =>
      typeof value === 'string' ? redact(value, directory) : value
    )
  )
  fs.writeFileSync(path.join(out, 'summary.json'), JSON.stringify(clean, null, 2) + '\n')
  const text = JSON.stringify({ ...clean, samples: undefined }, null, 2)
  console.log(text)
  if (process.env.GITHUB_STEP_SUMMARY)
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, '```json\n' + text + '\n```\n')
}

/** Runs the launcher once, judges it and publishes the result. Sets the exit code. */
export async function run(
  { app, out, suite = 'specs', fault = 'none' },
  {
    launcher = path.join(root, 'mobilewright/run.mjs'),
    runs = path.join(root, 'test-results/mobilewright'),
  } = {}
) {
  if (
    !['specs', 'fills'].includes(suite) ||
    !['none', ...Object.keys(FAULTS)].includes(fault) ||
    !app ||
    !out
  )
    throw new Error('usage: run --app <folder> --out <folder> [--suite] [--fault]')
  // Anything that ends this function early leaves the exit code of a failure.
  process.exitCode = 1
  fs.mkdirSync(out, { recursive: true })
  if (fs.readdirSync(out).length) throw new Error('the output folder must be empty')
  const staging = fs.mkdtempSync(path.join(os.tmpdir(), 'mobilewright-ios-'))
  try {
    const started = Date.now()
    const { args } = SUITES[fault === 'none' ? suite : 'fault']
    const running = launch({ launcher, runs, app, staging, args })
    const [samples, planting] = await Promise.all([
      sampleUntilEnd(running, started),
      fault === 'none'
        ? { planted: false }
        : plantWhenReady(fault, running).then(
            (planted) => ({ planted }),
            (error) => ({ planted: false, problem: `planting failed: ${error.message}` })
          ),
    ])
    await running.finished

    const directory = running.directory()
    const report = lastReport(running.output)
    // The launcher deletes the folder when its own scan finds something private there.
    fs.mkdirSync(staging, { recursive: true })
    const evidence = readEvidence(staging)
    const problems = [
      planting.problem,
      ...judge({
        report,
        exit: running.exit,
        suite,
        fault,
        planted: planting.planted,
        verified: Boolean(directory) && authAnswered(directory, '/auth/v1/verify'),
        evidence,
      }),
      ...publishEvidence(staging, out, evidence, directory),
    ].filter(Boolean)
    const { simulator, setupSeconds, steps, tests, error, evidenceError } = report ?? {}
    publishSummary(
      out,
      {
        suite,
        fault,
        ok: problems.length === 0,
        problems,
        exit: running.exit,
        seconds: Math.round((Date.now() - started) / 1000),
        cpus: os.cpus().length,
        memoryGB: Math.round(os.totalmem() / 2 ** 30),
        simulator,
        setupSeconds,
        steps,
        tests,
        error,
        evidenceError,
        host: hostPeaks(samples),
        samples,
      },
      directory
    )
    if (!problems.length) process.exitCode = 0
  } finally {
    fs.rmSync(staging, { recursive: true })
  }
}

if (
  process.argv[1] &&
  fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      app: { type: 'string' },
      out: { type: 'string' },
      suite: { type: 'string' },
      fault: { type: 'string' },
    },
  })
  if (positionals.join() !== 'run') throw new Error('usage: mobilewright-ios.mjs run ...')
  await run(values)
}
