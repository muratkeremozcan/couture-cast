// Learning path Step 133: Real sign-in and first launch.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-133-real-sign-in-and-first-launch
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { judge, p95 } from './sign-in-result.mjs'

/** Twenty runners with 15 good sign-ins each. */
const proof = () =>
  Array.from({ length: 20 }, () => ({
    passed: true,
    cleanup: true,
    signIns: Array.from({ length: 15 }, (_, index) => ({
      id: `test-${index}`,
      retry: 0,
      outcome: 'passed',
      seconds: 21,
    })),
  }))
const failure = { outcome: 'failed', seconds: undefined, cause: 'stale_session' }

function problemsOf(t, plant) {
  const runners = proof()
  plant(runners)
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

for (const [title, plant] of [
  ['300 good sign-ins', () => undefined],
  ['one failure with a cause', ([first]) => Object.assign(first.signIns[0], failure)],
])
  test(`accepts ${title}`, (t) => assert.deepEqual(problemsOf(t, plant), []))

for (const [title, plant, problem] of [
  [
    'a second failure',
    ([first, second]) => {
      Object.assign(first.signIns[0], failure)
      Object.assign(second.signIns[0], failure)
    },
    '2 of 300 sign-ins failed',
  ],
  [
    'a member that was never seeded',
    ([first]) => {
      first.signIns.pop()
      Object.assign(first, { passed: false, error: 'member_seed_failed' })
    },
    '299 of 300 sign-ins started, in 299 attempts',
  ],
  [
    'an allowed failure beside a leak',
    ([first]) => {
      Object.assign(first.signIns[0], failure)
      Object.assign(first, { passed: false, cleanup: false, error: 'member_leak' })
    },
    'runner-1 failed: member_leak',
  ],
  [
    'a runner that never reported',
    (runners) => runners.pop(),
    '285 of 300 sign-ins started, in 285 attempts',
  ],
  [
    'a retried sign-in that fills the gap of a missing one',
    ([first]) => (first.signIns[1] = { ...first.signIns[0], retry: 1 }),
    '299 of 300 sign-ins started, in 300 attempts',
  ],
  ['a retry', ([first]) => (first.signIns[0].retry = 1), 'a sign-in was retried'],
  [
    'a failure without a cause',
    ([first]) => Object.assign(first.signIns[0], failure, { cause: '' }),
    'a failed sign-in has no cause',
  ],
  [
    'a missing time',
    ([first]) => delete first.signIns[0].seconds,
    'a sign-in has no time',
  ],
  [
    'sixteen slow sign-ins',
    ([first, second]) =>
      [...first.signIns, second.signIns[0]].forEach(
        (attempt) => (attempt.seconds = 25.1)
      ),
    'p95 is 25.1 s, over 25 s',
  ],
  ['two runners', (runners) => runners.splice(2), 'only 2 runners reported'],
])
  test(`refuses ${title}`, (t) => {
    const problems = problemsOf(t, plant)
    assert.ok(problems.includes(problem), problems.join('; '))
  })

test('p95 is the time that 95 of 100 sign-ins do not exceed', () => {
  assert.equal(p95(Array.from({ length: 100 }, (_, index) => 100 - index)), 95)
  assert.equal(p95([]), Infinity)
})
