import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { QUIET_PASS_MS, settleHostedSimulator } from './native-ios-host-load.mjs'

/**
 * A folder with stand-ins for the Mac's own `xcrun`, `ps` and `kill`, first on the PATH. The
 * simulator runs one service the tests do not need. Each call of `xcrun` is written down.
 */
function mac(t, { ps }) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-settle-'))
  const searchPath = process.env.PATH
  t.after(() => {
    process.env.PATH = searchPath
    fs.rmSync(directory, { recursive: true })
  })
  const calls = path.join(directory, 'calls')
  const tool = (name, body) =>
    fs.writeFileSync(path.join(directory, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 })
  tool(
    'xcrun',
    `echo "$*" >> '${calls}'
     printf '101\\t0\\tcom.apple.SpringBoard\\n102\\t0\\tcom.apple.chronod\\n'`
  )
  tool('ps', ps)
  tool('kill', '')
  process.env.PATH = `${directory}${path.delimiter}${searchPath}`
  return {
    directory,
    calls: () => (fs.existsSync(calls) ? fs.readFileSync(calls, 'utf8') : ''),
  }
}
const PROCESSES =
  "printf '100 1 0.0 /x/launchd_sim\\n101 100 0.0 /x/SpringBoard\\n102 100 9.0 /x/chronod\\n'"
const HOSTED = { RUNNER_ENVIRONMENT: 'github-hosted' }
/** A host whose load falls below the limit at the third reading. */
const falling = () => {
  const loads = [300, 120, 60, 60]
  const waits = []
  return {
    waits,
    clock: {
      loadavg: () => loads.shift(),
      sleep: async (ms) => waits.push(ms),
      now: () => 0,
    },
  }
}

test('on a hosted Mac the unused services stop, and the run waits for the load', async (t) => {
  const { directory, calls } = mac(t, { ps: PROCESSES })
  const { clock, waits } = falling()
  const record = await settleHostedSimulator('sim', directory, { env: HOSTED, clock })
  assert.match(
    calls(),
    /^simctl spawn sim launchctl bootout system\/com\.apple\.chronod$/m
  )
  assert.deepEqual(
    [record.outcome, record.startLoad1, record.load1, record.quietError],
    ['settled', 300, 60, null]
  )
  assert.equal(waits.length, 3)
})

test('a host too busy to list its processes still waits, and the record says it', async (t) => {
  const { directory } = mac(t, { ps: 'exit 1' })
  const { clock, waits } = falling()
  const record = await settleHostedSimulator('sim', directory, { env: HOSTED, clock })
  assert.equal(record.quietError, 'owned_simulator_command_failed:simulator-processes:1')
  assert.deepEqual([record.outcome, waits.length], ['settled', 3])
})

test('a pass whose commands take too long stops quieting, and the run goes on', async (t) => {
  const { directory, calls } = mac(t, { ps: PROCESSES })
  let at = 0
  // Every look at the clock finds that a command took the whole pass.
  const clock = { ...falling().clock, now: () => (at += QUIET_PASS_MS) }
  const record = await settleHostedSimulator('sim', directory, { env: HOSTED, clock })
  assert.equal(record.quietError, 'quiet_pass_budget_spent')
  assert.equal(calls(), '')
})

test("a developer's Mac is left alone", async (t) => {
  const { directory, calls } = mac(t, { ps: PROCESSES })
  assert.equal(await settleHostedSimulator('sim', directory, { env: {} }), null)
  assert.equal(calls(), '')
})
