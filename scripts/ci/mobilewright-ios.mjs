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
// summary.json and, when a test failed, the public evidence. Everything there is safe to publish.
//
// A fault breaks the backend once the app has asked for its sign-in code, so the test has read a
// correct database and a healthy API first. Then the command passes only when the specs went red at
// the step the fault belongs to, and left complete evidence.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFile, spawn } from 'node:child_process'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { parseArgs, promisify } from 'node:util'
import { readOwned } from '../../mobilewright/support/owned.mjs'
import { privateFindings } from '../../mobilewright/support/public-text.mjs'
import { compressorMB, projectMemory } from './native-host-evidence.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))

export const SUITES = Object.freeze({
  specs: Object.freeze([
    'auth/signin.spec',
    'navigation/sanity.spec',
    'wardrobe/garment-detail-tag-edit-flow.spec',
  ]),
  // Ten fills per test.
  fills: Object.freeze(['ios/fill.spec', '--repeat-each=10']),
})
/** The spec a fault breaks. It reads its garments first, then signs in and opens them. */
const FAULT_SPEC = SUITES.specs.slice(-1)
/** A run with fewer tests than this lost one. */
const LEAST_TESTS = Object.freeze({ specs: 3, fills: 10 })

/** What each fault breaks, and the failed step and message that prove the specs saw it. */
export const FAULTS = Object.freeze({
  'wrong-material': Object.freeze({
    async plant({ directory }) {
      const { default: pg } = await import('pg')
      const { DATABASE_URL } = readJson(directory, 'owned-env')
      const member = readOwned(directory).find((row) => row.kind === 'user')
      const db = new pg.Client({ connectionString: DATABASE_URL })
      await db.connect()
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
  }),
  'stopped-api': Object.freeze({
    async plant({ directory }) {
      const { apiPid } = readJson(directory, 'owned-processes')
      process.kill(apiPid, 'SIGKILL')
    },
    // The app asks the API who signed in before it leaves the sign-in screen.
    step: /sign-in\.ts:\d+: .*notification-settings-screen/,
    message: /Expected element to be visible, but it was not/,
  }),
})

const readJson = (directory, name) =>
  JSON.parse(fs.readFileSync(path.join(directory, `${name}.json`), 'utf8'))

/** Whether the app of this run has been sent a sign-in code. */
export function codeRequested(directory) {
  try {
    return readJson(directory, 'auth-observations').some(
      (row) => row.path === '/auth/v1/otp' && row.status === 200
    )
  } catch {
    return false // The run has not started its auth proxy, or is writing the file.
  }
}

/** Plants the fault once the app has asked for its code. False when the run ended before that. */
async function plantWhenReady(fault, runs, known, running) {
  while (!running.ended) {
    const directory = fs
      .readdirSync(runs)
      .filter((name) => name.startsWith('private-') && !known.has(name))
      .map((name) => path.join(runs, name))[0]
    if (directory && codeRequested(directory)) {
      await FAULTS[fault].plant({ directory })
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

const SECTIONS = [
  ['step at failure', /no step/],
  ['screen at failure', /no picture/],
  ['element tree at failure', /no element tree/],
  ['device at failure', /no device log|unavailable: /],
]
/** What is missing from the public evidence of a failed test, or should not be in it. */
export function evidenceProblems(text) {
  const problems = SECTIONS.filter(([name, empty]) => {
    const start = text.indexOf(`===== ${name} =====\n`)
    if (start < 0) return true
    const body = text.slice(start).split('\n').slice(1).join('\n').split('\n=====')[0]
    return !body.trim() || empty.test(body.trim().split('\n').at(-1) ?? '')
  }).map(([name]) => `missing: ${name}`)
  problems.push(...privateFindings(text).map((kind) => `not public: ${kind}`))
  return problems
}

function greenProblems({ report, suite }) {
  if (!report.passed) return [`the run failed: ${report.error}`]
  const { expected, selected } = report.tests ?? {}
  return expected === selected && expected >= LEAST_TESTS[suite]
    ? []
    : [`${expected} of ${selected} tests passed, at least ${LEAST_TESTS[suite]} expected`]
}

function faultProblems({ report, fault, planted, evidence }) {
  const { step, message } = FAULTS[fault]
  const failed = evidence.match(/===== step at failure =====\n([\s\S]*?)\n\n/)?.[1] ?? ''
  return [
    !planted && 'the fault was never planted',
    report.passed && 'the specs passed with the fault in place',
    !step.test(failed) && `failed at another step: ${failed}`,
    !message.test(report.error ?? '') && `failed for another reason: ${report.error}`,
  ].filter(Boolean)
}

/**
 * The problems of a finished run, empty when it did what was asked. Without a fault every test
 * passed. With one, the specs failed at its step and the evidence shows it.
 */
export function judge(run) {
  if (!run.report) return ['the run ended without a report']
  return [
    ...(run.report.cleanup ? [] : ['the run left something behind']),
    ...(run.fault === 'none' ? greenProblems(run) : faultProblems(run)),
    ...(run.report.passed ? [] : evidenceProblems(run.evidence)),
  ]
}

/** Starts run.mjs with these tests. `ended` turns true once it has closed its output. */
function launch(app, out, tests) {
  const child = spawn(
    process.execPath,
    [
      path.join(root, 'mobilewright/run.mjs'),
      'ios',
      path.resolve(app, 'story68-ios-simulator.zip'),
      fs.readFileSync(path.join(app, 'artifact.sha256'), 'utf8').trim(),
      ...tests,
    ],
    {
      cwd: root,
      env: { ...process.env, MW_FAILURE_DIR: path.resolve(out) },
      stdio: ['ignore', 'pipe', 'inherit'],
    }
  )
  const running = { output: '', ended: false }
  child.stdout.on('data', (chunk) => {
    running.output += chunk
    process.stdout.write(chunk)
  })
  running.finished = once(child, 'close').then(() => (running.ended = true))
  return running
}

async function sampleUntilEnd(running, started) {
  const samples = []
  while (!running.ended) {
    samples.push(await sampleHost(started))
    await Promise.race([running.finished, delay(5000)])
  }
  return samples
}

/** Writes summary.json and shows it, without the single samples, in the log and the job page. */
function publish(out, summary, samples) {
  const text = JSON.stringify(summary, null, 2)
  // The launcher may delete the folder when its evidence holds something private.
  fs.mkdirSync(out, { recursive: true })
  fs.writeFileSync(
    path.join(out, 'summary.json'),
    JSON.stringify({ ...summary, samples }, null, 2) + '\n'
  )
  console.log(text)
  if (process.env.GITHUB_STEP_SUMMARY)
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, '```json\n' + text + '\n```\n')
}

function readEvidence(out) {
  if (!fs.existsSync(out)) return ''
  return fs
    .readdirSync(out)
    .filter((name) => name.endsWith('.log'))
    .map((name) => fs.readFileSync(path.join(out, name), 'utf8'))
    .join('\n')
}

async function run({ app, out, suite, fault }) {
  if (!(suite in SUITES) || (fault !== 'none' && !(fault in FAULTS)) || !app || !out)
    throw new Error('usage: run --app <folder> --out <folder> [--suite] [--fault]')
  fs.mkdirSync(out, { recursive: true })
  if (fs.readdirSync(out).length) throw new Error('the output folder must be empty')
  const runs = path.join(root, 'test-results/mobilewright')
  fs.mkdirSync(runs, { recursive: true })
  const known = new Set(fs.readdirSync(runs))
  const started = Date.now()
  const running = launch(app, out, fault === 'none' ? SUITES[suite] : FAULT_SPEC)
  const [samples, planting] = await Promise.all([
    sampleUntilEnd(running, started),
    fault === 'none'
      ? { planted: false }
      : plantWhenReady(fault, runs, known, running).then(
          (planted) => ({ planted }),
          (error) => ({ planted: false, error: `planting failed: ${error.message}` })
        ),
  ])
  await running.finished

  const report = lastReport(running.output)
  const evidence = readEvidence(out)
  const problems = judge({ report, suite, fault, planted: planting.planted, evidence })
  if (planting.error) problems.unshift(planting.error)
  const { simulator, setupMs, steps, tests, error } = report ?? {}
  publish(
    out,
    {
      suite,
      fault,
      ok: problems.length === 0,
      problems,
      seconds: Math.round((Date.now() - started) / 1000),
      cpus: os.cpus().length,
      memoryGB: Math.round(os.totalmem() / 2 ** 30),
      simulator,
      setupMs,
      steps,
      tests,
      error,
      host: hostPeaks(samples),
    },
    samples
  )
  if (problems.length) process.exitCode = 1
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
      suite: { type: 'string', default: 'specs' },
      fault: { type: 'string', default: 'none' },
    },
  })
  if (positionals.join() !== 'run') throw new Error('usage: mobilewright-ios.mjs run ...')
  await run(values)
}
