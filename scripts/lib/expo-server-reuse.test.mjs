// Learning path Step 115: CI coverage gaps.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-115-ci-coverage-gaps
// Review (CodeRabbit, PR 344): a member bundle bakes its access token in when Metro starts, so a
// run that provisions its own member must never reuse a running dev server, or every flow runs
// as an earlier run's member and this run's flow-state hooks act on the wrong one.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, test } from 'node:test'
import { expoServerReusePolicy } from './expo-server-reuse.mjs'

const policy = (signedOut, startServer, provisionsIdentity) =>
  expoServerReusePolicy({ signedOut, startServer, provisionsIdentity })

describe('Expo dev server reuse', () => {
  test('signed-out starts its own server on its own port, never a running one', () => {
    assert.deepEqual(policy(true, true, false), {
      mayReuseRunning: false,
      ownPortOnly: true,
    })
    assert.deepEqual(policy(true, true, true), {
      mayReuseRunning: false,
      ownPortOnly: true,
    })
  })

  test('signed-out with MOBILE_E2E_SKIP_SERVER=1 is refused', () => {
    assert.throws(() => policy(true, false, false), /Signed-out mode starts its own Expo/)
  })

  test('a member run that provisions its own member never reuses a running server', () => {
    assert.deepEqual(policy(false, true, true), {
      mayReuseRunning: false,
      ownPortOnly: true,
    })
  })

  test('a provisioning member run with MOBILE_E2E_SKIP_SERVER=1 is refused', () => {
    assert.throws(() => policy(false, false, true), /provisions its own member/)
  })

  test('a member run with an external identity may reuse, as before', () => {
    assert.deepEqual(policy(false, true, false), {
      mayReuseRunning: true,
      ownPortOnly: false,
    })
    assert.deepEqual(policy(false, false, false), {
      mayReuseRunning: false,
      ownPortOnly: false,
    })
  })

  test('the runner derives "provisions its own member" from MOBILE_E2E_SKIP_API', () => {
    // The policy is only as right as its input: provisioning is the default, skipped only when
    // the identity comes from outside (MOBILE_E2E_SKIP_API=1).
    const runner = readRunner()
    assert.match(
      runner,
      /const PROVISIONS_MOBILE_IDENTITY = process\.env\.MOBILE_E2E_SKIP_API !== '1'/
    )
  })
})

function readRunner() {
  return readFileSync(new URL('../run-maestro.mjs', import.meta.url), 'utf8')
}
