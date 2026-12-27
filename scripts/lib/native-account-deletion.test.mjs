// Learning path Step 129: Delete my account.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-129-delete-my-account
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { describe, test } from 'node:test'
import {
  ACCOUNT_DELETION_FLOWS,
  NEW_ACCOUNT_BIRTHDATE,
  runAccountDeletionJourney,
} from './native-account-deletion.mjs'
import { CHECKED_FLOWS } from '../ci/maestro-check-flows.mjs'

const account = { email: 'member@synthetic.test', appUserId: 'old' }

/** Answers the request read, then the address read before and after the new signup. */
function harness(answers) {
  const calls = []
  let codes = 0
  return {
    calls,
    run: () =>
      runAccountDeletionJourney({
        account,
        maestro: (flow, env, secret) => calls.push([flow, env, secret]),
        freshCode: async () => `00000${++codes}`,
        query: async () => answers.shift(),
        onDeleted: () => calls.push(['deleted']),
      }),
  }
}

describe('native account deletion journey (Story 8.17 AC17)', () => {
  test('deletes, checks both databases and signs up again', async () => {
    const { calls, run } = harness([[{ state: 'in_progress' }], [], [{ id: 'new' }]])
    await run()
    assert.deepEqual(calls, [
      ['maestro/story65/open-app.yaml', undefined, undefined],
      [ACCOUNT_DELETION_FLOWS[0], undefined, undefined],
      [ACCOUNT_DELETION_FLOWS[1], { MAESTRO_OTP: '000001' }, '000001'],
      ['deleted'],
      [ACCOUNT_DELETION_FLOWS[2], { MAESTRO_EMAIL: account.email }, account.email],
      [
        ACCOUNT_DELETION_FLOWS[3],
        { MAESTRO_OTP: '000002', MAESTRO_BIRTHDATE: NEW_ACCOUNT_BIRTHDATE },
        '000002',
      ],
    ])
  })

  for (const [what, answers, error] of [
    ['no request row', [[]], /request_missing/],
    ['the address still on an account', [[{}], [{ id: 'old' }]], /address_kept/],
    ['the old account back', [[{}], [], [{ id: 'old' }]], /new_account_required/],
    ['no new account', [[{}], [], []], /new_account_required/],
  ])
    test(`fails on ${what}`, async () => {
      await assert.rejects(harness(answers).run(), error)
    })

  test('every flow exists, and CI checks its syntax', () => {
    const files = fs
      .readdirSync('maestro/account-deletion')
      .map((name) => `maestro/account-deletion/${name}`)
    assert.deepEqual(files.sort(), [...ACCOUNT_DELETION_FLOWS].sort())
    for (const flow of ACCOUNT_DELETION_FLOWS) assert.ok(CHECKED_FLOWS.includes(flow))
  })
})
