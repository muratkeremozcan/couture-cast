// Learning path Step 133: Real sign-in and first launch.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-133-real-sign-in-and-first-launch
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { judge, p95 } from './sign-in-result.mjs'

const runner = ({ passed = 100, failures = [], ms = 20_000, ...rest } = {}) => ({
  passed: failures.length === 0,
  tests: { expected: passed, unexpected: failures.length },
  failures,
  signInMs: Array(passed).fill(ms),
  ...rest,
})

/** The problems of a 300 sign-in proof with these runners. */
function problemsOf(t, runners) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-sign-ins-'))
  t.after(() => fs.rmSync(folder, { recursive: true }))
  runners.forEach((report, index) => {
    fs.mkdirSync(path.join(folder, `runner-${index + 1}`))
    fs.writeFileSync(
      path.join(folder, `runner-${index + 1}`, 'attempts.jsonl'),
      `{"an":"earlier run"}\n${JSON.stringify(report)}\n`
    )
  })
  return judge(folder, 300).problems
}

const oneFailure = runner({ passed: 99, failures: ['signs in: stale_session'] })
for (const [title, runners] of [
  ['300 good sign-ins', [runner(), runner(), runner()]],
  ['one failure with a cause', [runner(), runner(), oneFailure]],
])
  test(`accepts ${title}`, (t) => assert.deepEqual(problemsOf(t, runners), []))

for (const [title, runners, problem] of [
  ['two failures', [runner(), oneFailure, oneFailure], '2 of 300 sign-ins failed'],
  ['a runner that never reported', [runner(), runner()], '200 of 300 sign-ins ran'],
  [
    'two runners',
    [runner({ passed: 150 }), runner({ passed: 150 })],
    'only 2 runners reported',
  ],
  [
    'sixteen slow sign-ins',
    [
      runner(),
      runner(),
      runner({ signInMs: [...Array(84).fill(1), ...Array(16).fill(25_001)] }),
    ],
    'p95 is 25001 ms, over 25000 ms',
  ],
  [
    'a failure without a cause',
    [runner(), runner(), runner({ passed: 99, failures: ['signs in: unknown'] })],
    'a failure has no cause',
  ],
  [
    'a time that was not recorded',
    [runner(), runner(), runner({ signInMs: [] })],
    'only 200 of 300 times were recorded',
  ],
  [
    'a run that failed after its tests',
    [runner(), runner(), runner({ passed: 100, error: 'member_leak' })].map(
      (report, index) => (index === 2 ? { ...report, passed: false } : report)
    ),
    'runner-3 failed: member_leak',
  ],
])
  test(`refuses ${title}`, (t) => {
    assert.ok(problemsOf(t, runners).includes(problem), problemsOf(t, runners).join('; '))
  })

test('p95 is the time that 95 of 100 sign-ins do not exceed', () => {
  const times = Array.from({ length: 100 }, (_, index) => 100 - index)
  assert.equal(p95(times), 95)
  assert.equal(p95([]), Infinity)
})
