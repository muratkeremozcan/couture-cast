// Learning path Step 133: Real sign-in and first launch.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-133-real-sign-in-and-first-launch
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { recordCode } from './owned.mjs'
import { publicLine } from './public-report.mjs'

const EMAIL = 'someone@synthetic.test'
const report = (rest) => ({
  platform: 'android',
  testArgs: [],
  steps: [{ step: 'tests', ms: 112233 }],
  failures: [],
  signIns: [{ id: 'a', retry: 0, outcome: 'passed', seconds: 9.5 }],
  passed: true,
  cleanup: true,
  durationMs: 706891.98,
  ...rest,
})
function run(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-report-'))
  t.after(() => fs.rmSync(directory, { recursive: true }))
  recordCode(directory, '112233')
  return directory
}

test('publishes the times in seconds, so none of them looks like a code', (t) => {
  const { line, passed } = publicLine(report(), run(t))
  assert.equal(passed, true)
  const { seconds, steps, signIns } = JSON.parse(line)
  assert.deepEqual(
    { seconds, steps, signIns },
    {
      seconds: 706.892,
      steps: [{ step: 'tests', seconds: 112.233 }],
      signIns: [{ id: 'a', retry: 0, outcome: 'passed', seconds: 9.5 }],
    }
  )
})

for (const [title, planted] of [
  ['a dialog title', { answeredDialogs: [`Mail to ${EMAIL}`] }],
  ['the test arguments', { testArgs: ['--grep', EMAIL] }],
  ['the cause of a failed sign-in', { signIns: [{ id: 'a', cause: EMAIL }] }],
  ['an error', { error: `112233 for ${EMAIL}` }],
])
  test(`takes an address out of ${title}`, (t) => {
    const { line } = publicLine(report(planted), run(t))
    assert.doesNotMatch(line, /someone|112233 for/)
    assert.match(line, /\[redacted-email\]/)
  })

test('publishes which tests ran and where one failed, without an address', (t) => {
  const { line } = publicLine(
    report({
      passed: false,
      tests: {
        selected: 2,
        expected: 1,
        unexpected: 1,
        flaky: 0,
        skipped: 0,
        duration: 1234,
        passed: [`b.spec.ts › confirms ${EMAIL}`],
      },
      ran: [
        { id: 'a-1', status: 'unexpected', title: 'not needed' },
        { id: 'b-1', status: 'expected' },
      ],
      failures: [
        {
          id: 'a-1',
          test: 'auth/signin.spec.ts:8 signs in',
          step: `fill ${EMAIL}`,
          reason: 'Error: 112233 is wrong',
          screen: 'not needed',
        },
      ],
    }),
    run(t)
  )
  const { passed, tests, ran, failures } = JSON.parse(line)
  assert.equal(passed, false)
  assert.deepEqual(tests, {
    selected: 2,
    expected: 1,
    unexpected: 1,
    flaky: 0,
    skipped: 0,
    seconds: 1.234,
    passed: ['b.spec.ts › confirms [redacted-email]'],
  })
  assert.deepEqual(ran, [
    { id: 'a-1', status: 'unexpected' },
    { id: 'b-1', status: 'expected' },
  ])
  assert.deepEqual(failures, [
    {
      id: 'a-1',
      test: 'auth/signin.spec.ts:8 signs in',
      step: 'fill [redacted-email]',
      reason: 'Error: [redacted-code] is wrong',
    },
  ])
})

test('names the tests that passed, and how the simulator got ready', (t) => {
  const settled = { outcome: 'settled', startLoad1: 187, load1: 74, waitedSeconds: 75 }
  const { line } = publicLine(
    report({
      tests: { selected: 1, passed: ['a.spec.ts › a test'] },
      evidenceError: `no log for ${EMAIL}`,
      simulator: {
        runtime: 'iOS-27-3',
        bootMs: 117420,
        readyMs: 206810,
        agentDownloads: 1,
        settled: {
          afterBoot: { ...settled, quietError: `ps ${EMAIL}` },
          afterInstall: null,
        },
      },
    }),
    run(t)
  )
  const { tests, simulator, evidenceError } = JSON.parse(line)
  assert.deepEqual(tests.passed, ['a.spec.ts › a test'])
  assert.equal(evidenceError, 'no log for [redacted-email]')
  assert.deepEqual(simulator, {
    runtime: 'iOS-27-3',
    bootSeconds: 117.42,
    readySeconds: 206.81,
    agentDownloads: 1,
    afterBoot: { ...settled, quietError: 'ps [redacted-email]' },
    afterInstall: null,
  })
})

test('leaves out a field nobody allowed', (t) => {
  assert.doesNotMatch(publicLine(report({ surprise: 'hello' }), run(t)).line, /hello/)
})

test('fails the run instead of printing a private value', (t) => {
  assert.deepEqual(publicLine(report({ stage: EMAIL }), run(t)), {
    line: JSON.stringify({
      platform: 'android',
      passed: false,
      cleanup: false,
      error: 'private_value_in_report: run report (email) at $.stage',
    }),
    passed: false,
  })
})
