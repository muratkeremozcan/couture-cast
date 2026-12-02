// Learning path Step 118: GitHub Actions cache budget (CC-8.15 native dispatch triage).
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-118-github-actions-cache-budget
//
// ios-native 46929113975 lost ios-story65 in prepare: the API's signup finish answered 503 when
// Auth's `PUT /user` took 5.87 s on a loaded macOS runner. The harness retries that finish once.
// These cases hold the bound: exactly one retry, only on 503, recorded with closed values.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { describe, test } from 'node:test'
import { SIGNUP_RETRY_PAUSE_MS, finishSignupWithRetry } from './story65-signup-retry.mjs'

/** A signup finish that answers `statuses` in turn, and the pauses and records it saw. */
function harness(statuses) {
  const answers = [...statuses]
  const calls = []
  const pauses = []
  const records = []
  return {
    calls,
    pauses,
    records,
    options: {
      label: 'recipient',
      request: async () => {
        calls.push(calls.length + 1)
        return { status: answers.shift(), body: { userId: 'app-user' } }
      },
      pause: async (ms) => pauses.push(ms),
      record: (retry) => records.push(retry),
    },
  }
}

describe('the story65 signup finish retries a 503 once', () => {
  test('a 201 is returned at once, with no pause and no record', async () => {
    const run = harness([201])
    assert.equal((await finishSignupWithRetry(run.options)).status, 201)
    assert.deepEqual([run.calls, run.pauses, run.records], [[1], [], []])
  })

  test('a 503 then a 201: one pause, one retry, recorded with the label and statuses', async () => {
    const run = harness([503, 201])
    assert.equal((await finishSignupWithRetry(run.options)).status, 201)
    assert.deepEqual(run.calls, [1, 2])
    assert.deepEqual(run.pauses, [SIGNUP_RETRY_PAUSE_MS])
    assert.deepEqual(run.records, [
      { label: 'recipient', statuses: [503, 201], pauseMs: SIGNUP_RETRY_PAUSE_MS },
    ])
  })

  test('a second 503 is returned, never a third request', async () => {
    const run = harness([503, 503, 201])
    assert.equal((await finishSignupWithRetry(run.options)).status, 503)
    assert.deepEqual(run.calls, [1, 2])
    assert.deepEqual(run.records[0].statuses, [503, 503])
  })

  test('any other failure is returned as it came, without a retry', async () => {
    for (const status of [400, 401, 409, 500, 502]) {
      const run = harness([status, 201])
      assert.equal((await finishSignupWithRetry(run.options)).status, status)
      assert.deepEqual(
        [run.calls, run.pauses, run.records],
        [[1], [], []],
        String(status)
      )
    }
  })

  test('the pause is a few seconds, short of a step bound', () => {
    assert.ok(SIGNUP_RETRY_PAUSE_MS >= 1_000 && SIGNUP_RETRY_PAUSE_MS <= 10_000)
  })

  test('run-story65-native.mjs finishes every owned signup through it and records the retry', () => {
    const runner = fs.readFileSync(
      new URL('../run-story65-native.mjs', import.meta.url),
      'utf8'
    )
    const signups = runner.match(/'\/api\/v1\/auth\/signup\/federated'/g) ?? []
    assert.equal(signups.length, 1, 'one federated signup call site')
    assert.match(
      runner,
      /finishSignupWithRetry\(\{\s*label,\s*request: \(\) =>\s*apiJson\('POST', '\/api\/v1\/auth\/signup\/federated'/
    )
    assert.match(runner, /record: recordSignupRetry,/)
    // The record carries the label and statuses only: no address, bearer or user id.
    const recorder = runner.slice(
      runner.indexOf('function recordSignupRetry'),
      runner.indexOf('function recordIdentity')
    )
    assert.doesNotMatch(recorder, /email|bearer|userId|authUserId/)
  })
})
