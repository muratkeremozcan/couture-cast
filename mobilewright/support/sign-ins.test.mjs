// Learning path Step 133: Real sign-in and first launch.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-133-real-sign-in-and-first-launch
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { diagnosedFailures, readSignIns, startSignIn } from './sign-ins.mjs'
import { testsIn, verifyReport } from './tests.mjs'

const spec = (id, ...errors) => ({
  id,
  file: 'auth/signin.spec.ts',
  title: 'signs in',
  tests: [
    {
      status: errors.length ? 'unexpected' : 'expected',
      expectedStatus: 'passed',
      // Playwright names the first error twice.
      results: [
        { status: errors.length ? 'failed' : 'passed', error: errors[0], errors },
      ],
    },
  ],
})
const STALE = { message: 'Error: stale_session' }
const LEAK = { message: 'Error: member_leak' }

/** What a run of these specs reports when the tests in `started` tried to sign in. */
function run(t, specs, started, finished = []) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-sign-in-'))
  t.after(() => fs.rmSync(directory, { recursive: true }))
  for (const testId of started) {
    const signedIn = startSignIn(directory, { testId, retry: 0 })
    if (finished.includes(testId)) signedIn()
  }
  const report = { suites: [{ specs }], errors: [] }
  const attempts = readSignIns(directory, testsIn(report))
  const allowed = diagnosedFailures(attempts, testsIn(report))
  return { attempts, verify: () => verifyReport(report, testsIn(report), allowed) }
}

test('lists a sign-in that worked with its time, and one that failed with its cause', (t) => {
  const { attempts, verify } = run(t, [spec('a'), spec('b', STALE)], ['a', 'b'], ['a'])
  assert.equal(typeof attempts[0].seconds, 'number')
  assert.deepEqual(attempts, [
    { id: 'a', retry: 0, outcome: 'passed', seconds: attempts[0].seconds },
    { id: 'b', retry: 0, outcome: 'failed', cause: 'Error: stale_session' },
  ])
  verify()
})

test('a diagnosed sign-in failure cannot excuse a test marked to fail', (t) => {
  const marked = spec('a', STALE)
  Object.assign(marked.tests[0], { status: 'expected', expectedStatus: 'failed' })
  assert.throws(run(t, [marked], ['a']).verify, /tests_failed: Error: stale_session/)
})

for (const [title, specs, started, finished, error] of [
  ['a test that failed before its sign-in', [spec('a', STALE)], [], [], /stale_session/],
  [
    'a test that failed after its sign-in',
    [spec('a', STALE)],
    ['a'],
    ['a'],
    /stale_session/,
  ],
  [
    'a failed sign-in beside a leak',
    [spec('a', STALE, LEAK)],
    ['a'],
    [],
    /stale_session/,
  ],
  ['a failure without a message', [spec('a', {})], ['a'], [], /unknown/],
])
  test(`a run does not pass with ${title}`, (t) => {
    assert.throws(run(t, specs, started, finished).verify, error)
  })
