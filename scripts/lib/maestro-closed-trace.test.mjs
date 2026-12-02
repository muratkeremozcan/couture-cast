// Learning path Step 117: Epic 8 closeout.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-117-epic-8-closeout
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { closedMaestroTrace, privateFlowFailure } from './maestro-closed-trace.mjs'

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
