// Learning path Step 109: Test data hygiene (concurrent integration runs).
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-109-test-data-hygiene
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  COMMERCE_CONCURRENCY_SPECS,
  roundProblems,
} from './commerce-concurrency-check.mjs'

function report({
  passed = 56,
  failed = 0,
  pending = 0,
  todo = 0,
  specs,
  failures = [],
} = {}) {
  return {
    numPassedTests: passed,
    numFailedTests: failed,
    numPendingTests: pending,
    numTodoTests: todo,
    testResults: (specs ?? COMMERCE_CONCURRENCY_SPECS).map((spec) => ({
      name: `/repo/apps/api/${spec}`,
      assertionResults: failures
        .filter((failure) => failure.spec === spec)
        .map((failure) => ({ status: 'failed', fullName: failure.title })),
    })),
  }
}

test('two runs that each passed every spec make a clean round', () => {
  assert.deepEqual(
    roundProblems([
      { exitCode: 0, report: report() },
      { exitCode: 0, report: report() },
    ]),
    []
  )
})

test('a failed test in either run names the run, the file and the test', () => {
  const clicks = COMMERCE_CONCURRENCY_SPECS[1]
  const problems = roundProblems([
    { exitCode: 0, report: report() },
    {
      exitCode: 1,
      report: report({
        passed: 55,
        failed: 1,
        failures: [
          { spec: clicks, title: 'emits exactly one pseudonymous analytics row' },
        ],
      }),
    },
  ])
  assert.ok(problems.includes('process 2 exited 1'))
  assert.ok(problems.includes('process 2 failed 1 tests'))
  assert.ok(
    problems.includes(
      'process 2: commerce-affiliate-clicks.integration.spec.ts > emits exactly one pseudonymous analytics row'
    )
  )
  assert.ok(problems.includes('processes passed different test counts: 56, 55'))
})

test('a run that skipped its tests fails the round even when it exited 0', () => {
  const problems = roundProblems([
    { exitCode: 0, report: report() },
    { exitCode: 0, report: report({ passed: 0, pending: 56 }) },
  ])
  assert.ok(problems.includes('process 2 skipped 56 tests'))
  assert.ok(problems.includes('process 2 passed no tests'))
})

test('todo tests count as not run', () => {
  assert.ok(
    roundProblems([
      { exitCode: 0, report: report({ todo: 1 }) },
      { exitCode: 0, report: report({ todo: 1 }) },
    ]).includes('process 1 skipped 1 tests')
  )
})

test('a run that wrote no report fails the round', () => {
  assert.deepEqual(
    roundProblems([
      { exitCode: 0, report: report() },
      { exitCode: 1, report: null },
    ]),
    ['process 2 exited 1', 'process 2 wrote no JSON report']
  )
})

test('a run that left out one of the three specs fails the round', () => {
  const problems = roundProblems([
    { exitCode: 0, report: report() },
    { exitCode: 0, report: report({ specs: COMMERCE_CONCURRENCY_SPECS.slice(0, 2) }) },
  ])
  assert.deepEqual(problems, [`process 2 did not run ${COMMERCE_CONCURRENCY_SPECS[2]}`])
})
