// The tests Playwright selects, and whether its report shows that each of them ran and passed.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { stripVTControlCharacters } from 'node:util'

/**
 * The arguments that choose tests, without the ones that choose reporters. An added reporter
 * stays: the one that balances the shards decides which tests this shard gets.
 */
export function selection(args) {
  const chosen = []
  for (let index = 0; index < args.length; index++) {
    if (args[index] === '--reporter') index++
    else if (!args[index].startsWith('--reporter=')) chosen.push(args[index])
  }
  return chosen
}

const oneLine = (text) => stripVTControlCharacters(text).replace(/\s+/g, ' ').trim()

/** log.step writes a heading and a completed step beside the actions it names. */
function failedStep({ steps = [], stdout = [], errors = [] }) {
  const index = steps.findLastIndex(({ error }) => error)
  if (index < 0 && !errors.length) return
  const output = oneLine(stdout.map(({ text }) => text).join(''))
  const heading = steps
    .slice(0, index < 0 ? steps.length : index)
    .findLast(({ title }) => output.includes(`==== ${oneLine(title)} ====`))
  if (heading) return oneLine(heading.title)
  const step = steps[index]
  return step && (failedStep(step) ?? oneLine(step.title))
}

/** Playwright calls a failed assertion under test.fail() an expected outcome. */
function outcome({ status, expectedStatus, results = [] }) {
  if (status !== 'expected') return status
  return expectedStatus === 'passed' &&
    results.length === 1 &&
    results[0].status === 'passed'
    ? 'expected'
    : 'unexpected'
}

/** Every test in a Playwright JSON report. Each repeat of a test has its own id. */
export const testsIn = (report) => {
  const inside = (suite) => [
    ...(suite.specs ?? []).flatMap((spec) =>
      spec.tests.map((test) => ({
        id: spec.id,
        file: spec.file,
        line: spec.line,
        title: spec.title,
        annotations: test.annotations ?? [],
        status: outcome(test),
        failedOnce:
          test.status === 'unexpected' &&
          test.expectedStatus === 'passed' &&
          test.results?.length === 1 &&
          test.results[0].status === 'failed',
        errors: (test.results ?? []).flatMap((result) =>
          [result.error, ...(result.errors ?? [])].filter(Boolean)
        ),
        steps: (test.results ?? []).flatMap((result) => result.steps ?? []),
        attachments: (test.results ?? []).flatMap((result) => result.attachments ?? []),
        // Every error by its own message, without the source lines Playwright adds below it.
        causes: (test.results ?? [])
          .flatMap((result) => result.errors ?? [])
          .map((error) => oneLine((error.message ?? '').split('\n\n')[0])),
        step: (test.results ?? []).map(failedStep).find(Boolean),
      }))
    ),
    ...(suite.suites ?? []).flatMap(inside),
  ]
  return (report.suites ?? []).flatMap(inside)
}

/** What `playwright test` would run in a folder with these arguments. Needs no device. */
export function listTests(framework, args = []) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-list-'))
  const output = path.join(directory, 'list.json')
  try {
    const { stdout, stderr } = spawnSync(
      path.join(import.meta.dirname, '../node_modules/.bin/playwright'),
      [
        'test',
        '--config=mobilewright.config.ts',
        ...selection(args),
        '--list',
        '--reporter=json',
      ],
      {
        cwd: framework,
        encoding: 'utf8',
        env: {
          ...process.env,
          PLAYWRIGHT_JSON_OUTPUT_FILE: output,
          // The config refuses to load without a run. Listing only reads the specs.
          CC68_HARNESS_DIR: path.join(directory, 'mobilewright/private-list'),
          MW_DEVICE: 'list',
          MW_TARGET: 'emulator-5554',
          MW_RUN_TIMEOUT_MS: '60000',
          // The balancing reporter keeps its run record for the run itself.
          PSP_RECORD: '',
        },
      }
    )
    if (!fs.existsSync(output))
      throw new Error(`test_list_failed: ${(stderr || stdout).slice(-500)}`)
    const report = JSON.parse(fs.readFileSync(output, 'utf8'))
    const errors = (report.errors ?? []).map((error) => error.message)
    if (errors.some((message) => !/No tests found/.test(message)))
      throw new Error(`test_list_failed: ${errors.join(' ')}`)
    return testsIn(report)
  } finally {
    fs.rmSync(directory, { recursive: true })
  }
}

const failedIn = (tests) =>
  tests.filter((test) => ['unexpected', 'flaky'].includes(test.status))

/** Each failed test with the step it failed at and its errors. */
export const failuresIn = (report) =>
  failedIn(testsIn(report)).map(({ id, file, line, title, step, causes }) => ({
    id,
    test: `${file}:${line} ${title}`,
    step,
    reason: causes.join('; ') || 'unknown',
  }))

/**
 * The tests a run has to run. One shard of a run may have none, because Playwright splits by test
 * count and keeps a file whole. A run whose filters choose nothing throws.
 */
export function selectTests(framework, args) {
  const selected = listTests(framework, args)
  if (!selected.length) {
    const whole = args.filter((arg) => !/^--(?:shard|add-reporter)=/.test(arg))
    if (whole.length === args.length || !listTests(framework, whole).length)
      throw new Error('no_tests_ran')
  }
  return selected
}

/**
 * Throws unless every selected test ran once and passed. Playwright's exit code alone could hide
 * a test that never started.
 * @param {object} report the JSON report of the run
 * @param {{ id: string, file: string, title: string }[]} selected from `selectTests`
 * @param {Set<string>} [allowed] the ids of tests that may have failed
 */
export function verifyReport(report, selected, allowed = new Set()) {
  const ran = testsIn(report)
  if (selected.length && !ran.length) throw new Error('no_tests_ran')
  const diagnosed = (test) => test.failedOnce && allowed.has(test.id)
  const failed = failedIn(ran).filter((test) => !diagnosed(test))
  if (failed.length)
    throw new Error(
      `tests_failed: ${failed.flatMap((test) => test.causes)[0] || 'unknown'}`
    )
  // An error outside any test, such as a run that took too long.
  if (report.errors?.length)
    throw new Error(`run_failed: ${oneLine(report.errors[0].message ?? 'unknown')}`)
  const done = new Set(
    ran
      .filter((test) => test.status === 'expected' || diagnosed(test))
      .map((test) => test.id)
  )
  const missing = selected.filter((test) => !done.has(test.id))
  if (missing.length)
    throw new Error(
      `tests_missing: ${missing.map((test) => `${test.file} › ${test.title}`).join(', ')}`
    )
  if (ran.length !== selected.length) throw new Error('tests_unselected')
}
