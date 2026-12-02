// Learning path Step 117: Epic 8 closeout.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-117-epic-8-closeout
// Learning path Step 118: GitHub Actions cache budget (runPrivateFlow, CodeRabbit r4769483540).
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-118-github-actions-cache-budget
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, test } from 'node:test'
import {
  PRIVATE_FLOW_FAILURE_FILE,
  closedMaestroTrace,
  privateFlowFailure,
  runPrivateFlow,
} from './maestro-closed-trace.mjs'

const OTP = '482913'
const EMAIL = 'cc-story65-recipient-7f3a@example.test'
const row = (command, status, extra = {}) => ({
  command,
  metadata: { status, timestamp: 1, duration: 12, sequenceNumber: 0, depth: 1, ...extra },
})
// The shape signin-verify.yaml writes: its variables, the typed code and the text taps.
const verifyRows = [
  row(
    { defineVariablesCommand: { env: { MAESTRO_OTP: OTP, MAESTRO_EMAIL: EMAIL } } },
    'COMPLETED'
  ),
  row(
    { tapOnElement: { selector: { idRegex: 'signin-code-input', optional: false } } },
    'COMPLETED'
  ),
  row({ inputTextCommand: { text: OTP, label: `typed ${EMAIL}` } }, 'COMPLETED'),
  row(
    { assertConditionCommand: { condition: { visible: { textRegex: OTP } } } },
    'COMPLETED'
  ),
  row({ tapOnElement: { selector: { textRegex: 'Verify code' } } }, 'COMPLETED'),
  row(
    {
      assertConditionCommand: {
        condition: { visible: { idRegex: 'notification-settings-retry' } },
      },
    },
    'FAILED'
  ),
]

test('the trace keeps command types, statuses and targeted testIDs, and no value', () => {
  const trace = closedMaestroTrace(verifyRows)
  assert.deepEqual(
    trace.map(({ command, status, id }) => [command, status, id]),
    [
      ['defineVariablesCommand', 'COMPLETED', null],
      ['tapOnElement', 'COMPLETED', 'signin-code-input'],
      ['inputTextCommand', 'COMPLETED', null],
      ['assertConditionCommand', 'COMPLETED', null],
      ['tapOnElement', 'COMPLETED', null],
      ['assertConditionCommand', 'FAILED', 'notification-settings-retry'],
    ]
  )
  const text = JSON.stringify(trace)
  for (const secret of [OTP, EMAIL, 'Verify code', 'MAESTRO_OTP'])
    assert.ok(!text.includes(secret))
})

test('a selector id that is not a plain identifier is dropped', () => {
  for (const [id, kept] of [
    ['signin-code-input', 'signin-code-input'],
    ['android:id/aerr_wait', 'android:id/aerr_wait'],
    [OTP, null],
    [`.*${EMAIL}`, null],
    [EMAIL, null],
    ['a'.repeat(81), null],
    ['x y', null],
  ])
    assert.equal(
      closedMaestroTrace([
        row({ tapOnElement: { selector: { idRegex: id } } }, 'FAILED'),
      ])[0].id,
      kept,
      id
    )
  assert.deepEqual(closedMaestroTrace('not rows'), [])
  assert.deepEqual(closedMaestroTrace([{ command: { 'bad key': {} } }]), [])
})

test('the failure record reads every commands JSON under the private output', () => {
  const output = fs.mkdtempSync(path.join(os.tmpdir(), 'cc117-trace-'))
  try {
    fs.mkdirSync(path.join(output, 'signin-verify'), { recursive: true })
    fs.writeFileSync(
      path.join(output, 'signin-verify', 'commands-signin-verify.json'),
      JSON.stringify(verifyRows)
    )
    fs.writeFileSync(path.join(output, 'maestro.log'), `typed ${OTP} for ${EMAIL}`)
    const record = privateFlowFailure({
      flow: '/repo/maestro/story65/signin-verify.yaml',
      label: 'signin-verify-recipient',
      status: 1,
      output,
    })
    assert.equal(record.flow, 'signin-verify.yaml')
    assert.equal(record.label, 'signin-verify-recipient')
    assert.equal(record.exitStatus, 1)
    assert.deepEqual(
      record.failed.map(({ command, id }) => [command, id]),
      [['assertConditionCommand', 'notification-settings-retry']]
    )
    assert.equal(record.recent.length, verifyRows.length)
    const text = JSON.stringify(record)
    assert.ok(!text.includes(OTP) && !text.includes(EMAIL))
  } finally {
    fs.rmSync(output, { recursive: true, force: true })
  }
})

// Story CC-8.15 (CodeRabbit r4769483540 on PR 347): a private flow's output holds the typed code
// and the recipient's address. It was deleted only after the trace write, so a write that threw
// (full disk, read-only evidence) left it on the runner and replaced the flow's own failure.
describe('runPrivateFlow deletes the private output on every exit path', () => {
  /** A scratch root for the private directory and an evidence directory, both cleaned up. */
  function scratch(t) {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), 'cc815-private-'))
    t.after(() => fs.rmSync(base, { recursive: true, force: true }))
    const tmpRoot = path.join(base, 'tmp')
    const evidence = path.join(base, 'evidence')
    fs.mkdirSync(tmpRoot)
    fs.mkdirSync(evidence)
    return { tmpRoot, evidence }
  }
  /** A Maestro stand-in that leaves secret-bearing output, as signin-verify does, and exits `status`. */
  const maestroRun = (status, seen) => (output) => {
    seen.output = output
    seen.mode = fs.statSync(output).mode & 0o777
    fs.mkdirSync(path.join(output, 'signin-verify'), { recursive: true })
    fs.writeFileSync(
      path.join(output, 'signin-verify', 'commands-signin-verify.json'),
      JSON.stringify(verifyRows)
    )
    fs.writeFileSync(path.join(output, 'maestro.log'), `typed ${OTP} for ${EMAIL}`)
    return { status }
  }
  const flow = '/repo/maestro/story65/signin-verify.yaml'
  const label = 'signin-verify-recipient'

  test('a trace write that throws keeps the flow result and still deletes the output', (t) => {
    const { tmpRoot, evidence } = scratch(t)
    const seen = {}
    const errors = []
    const result = runPrivateFlow({
      flow,
      label,
      evidence,
      tmpRoot,
      run: maestroRun(1, seen),
      writeTrace: () => {
        throw Object.assign(new Error('ENOSPC: no space left on device'), {
          code: 'ENOSPC',
        })
      },
      onTraceError: (error) => errors.push(error),
    })
    assert.deepEqual(result, { status: 1 }, 'the Maestro failure is what the caller sees')
    assert.equal(errors.length, 1)
    assert.equal(errors[0].code, 'ENOSPC')
    assert.equal(fs.existsSync(seen.output), false, 'the private output is gone')
    assert.deepEqual(fs.readdirSync(tmpRoot), [])
  })

  test('the default writer failing on a missing evidence directory still deletes the output', (t) => {
    const { tmpRoot, evidence } = scratch(t)
    const seen = {}
    const errors = []
    const result = runPrivateFlow({
      flow,
      label,
      evidence: path.join(evidence, 'gone'),
      tmpRoot,
      run: maestroRun(1, seen),
      onTraceError: (error) => errors.push(error),
    })
    assert.equal(result.status, 1)
    assert.equal(errors[0]?.code, 'ENOENT')
    assert.equal(fs.existsSync(seen.output), false)
  })

  test('a run that throws (its log write failed) propagates and still deletes the output', (t) => {
    const { tmpRoot, evidence } = scratch(t)
    const seen = {}
    assert.throws(
      () =>
        runPrivateFlow({
          flow,
          label,
          evidence,
          tmpRoot,
          run: (output) => {
            maestroRun(1, seen)(output)
            throw new Error('EROFS: read-only file system')
          },
        }),
      /EROFS/
    )
    assert.equal(fs.existsSync(seen.output), false)
    assert.deepEqual(
      fs.readdirSync(evidence),
      [],
      'no trace for a run that never returned'
    )
  })

  test('a failed flow leaves only the closed record, and no value it received', (t) => {
    const { tmpRoot, evidence } = scratch(t)
    const seen = {}
    runPrivateFlow({ flow, label, evidence, tmpRoot, run: maestroRun(1, seen) })
    assert.equal(seen.mode, 0o700, 'the private output is owner-only while the flow runs')
    assert.deepEqual(fs.readdirSync(evidence), [PRIVATE_FLOW_FAILURE_FILE])
    const text = fs.readFileSync(path.join(evidence, PRIVATE_FLOW_FAILURE_FILE), 'utf8')
    const record = JSON.parse(text)
    assert.equal(record.exitStatus, 1)
    assert.equal(record.label, label)
    assert.ok(!text.includes(OTP) && !text.includes(EMAIL))
    assert.equal(fs.existsSync(seen.output), false)
  })

  test('a passing flow writes no record and deletes the output', (t) => {
    const { tmpRoot, evidence } = scratch(t)
    const seen = {}
    let wrote = false
    const result = runPrivateFlow({
      flow,
      label,
      evidence,
      tmpRoot,
      run: maestroRun(0, seen),
      writeTrace: () => {
        wrote = true
      },
    })
    assert.deepEqual(result, { status: 0 })
    assert.equal(wrote, false)
    assert.equal(fs.existsSync(seen.output), false)
  })

  test('a flow killed by a signal (status null) counts as failed and gets its record', (t) => {
    const { tmpRoot, evidence } = scratch(t)
    const seen = {}
    runPrivateFlow({ flow, label, evidence, tmpRoot, run: maestroRun(null, seen) })
    assert.deepEqual(fs.readdirSync(evidence), [PRIVATE_FLOW_FAILURE_FILE])
    assert.equal(fs.existsSync(seen.output), false)
  })
})

test('run-story65-native.mjs runs its private flows through runPrivateFlow', () => {
  const runner = fs.readFileSync(
    new URL('../run-story65-native.mjs', import.meta.url),
    'utf8'
  )
  assert.match(runner, /runPrivateFlow\(/)
  // The old inline path made its own private directory and deleted it after the write.
  assert.doesNotMatch(
    runner,
    /mkdtempSync\(path\.join\(os\.tmpdir\(\), 'story65-maestro-'\)\)/
  )
  assert.doesNotMatch(runner, /failed-private-flow\.json/)
})
