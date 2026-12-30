// The tests Playwright selects, and whether its report shows that each of them ran and passed.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { stripVTControlCharacters } from 'node:util'

/** The arguments that choose tests, without the ones that choose reporters. */
export function selection(args) {
  const chosen = []
  for (let index = 0; index < args.length; index++) {
    if (/^--(?:add-)?reporter$/.test(args[index])) index++
    else if (!/^--(?:add-)?reporter=/.test(args[index])) chosen.push(args[index])
  }
  return chosen
}

/** Every test in a Playwright JSON report. Each repeat of a test has its own id. */
export const testsIn = (report) => {
  const inside = (suite) => [
    ...(suite.specs ?? []).flatMap((spec) =>
      spec.tests.map((test) => ({
        id: spec.id,
        file: spec.file,
        title: spec.title,
        annotations: test.annotations ?? [],
        status: test.status,
        errors: (test.results ?? []).flatMap((result) =>
          [result.error, ...(result.errors ?? [])].filter(Boolean)
        ),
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

const oneLine = (text) => stripVTControlCharacters(text).replace(/\s+/g, ' ')

const failedIn = (report) =>
  testsIn(report).filter((test) => ['unexpected', 'flaky'].includes(test.status))

/** One line per failed test, with its first error. */
export const failuresIn = (report) =>
  failedIn(report).map(
    ({ title, errors }) => `${title}: ${oneLine(errors[0]?.message ?? 'unknown')}`
  )

/**
 * Throws unless every selected test ran once and passed. Playwright's exit code alone could hide
 * a test that never started.
 * @param {object} report the JSON report of the run
 * @param {{ id: string, file: string, title: string }[]} selected from `listTests`
 */
export function verifyReport(report, selected) {
  const ran = testsIn(report)
  if (!selected.length || !ran.length) throw new Error('no_tests_ran')
  const failed = failedIn(report)
  if (failed.length) {
    const message = failed.flatMap((test) => test.errors)[0]?.message ?? 'unknown'
    throw new Error(`tests_failed: ${oneLine(message)}`)
  }
  const passed = new Set(
    ran.filter((test) => test.status === 'expected').map((test) => test.id)
  )
  const missing = selected.filter((test) => !passed.has(test.id))
  if (missing.length)
    throw new Error(
      `tests_missing: ${missing.map((test) => `${test.file} › ${test.title}`).join(', ')}`
    )
  if (ran.length !== selected.length) throw new Error('tests_unselected')
}
