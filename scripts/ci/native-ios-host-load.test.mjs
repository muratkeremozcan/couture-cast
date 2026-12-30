import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { settleHostedSimulator } from './native-ios-host-load.mjs'

test('only a hosted Mac is settled, quiet services first', async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-settle-'))
  t.after(() => fs.rmSync(directory, { recursive: true }))
  const calls = []
  const steps = {
    quiet: (device) => calls.push(`quiet ${device}`),
    settle: async () => (calls.push('settle'), { outcome: 'settled' }),
  }
  const settled = (env) => settleHostedSimulator('sim', directory, { env, ...steps })
  assert.equal(await settled({}), null)
  assert.deepEqual(calls, [])
  const hosted = { RUNNER_ENVIRONMENT: 'github-hosted' }
  assert.deepEqual(await settled(hosted), { outcome: 'settled', quietError: null })
  assert.deepEqual(calls, ['quiet sim', 'settle'])
  steps.quiet = () => {
    throw new Error('ps timed out')
  }
  assert.deepEqual(await settled(hosted), {
    outcome: 'settled',
    quietError: 'ps timed out',
  })
})
