// How long a hosted Mac may take to boot a simulator and to calm down after it. The iOS jobs and the
// Mobilewright run share these limits. This module starts nothing itself.
import os from 'node:os'
import { simulatorCommandRecorder } from './native-ios-command-evidence.mjs'
import { quietNotificationSimulator } from './native-ios-quiesce.mjs'

/**
 * A fresh iOS 27.2 simulator's first boot on the 3-CPU hosted runner. Over the eight nightly runs
 * of 2026-12-17 to 2026-12-24 the old 300 s budget ended 24 boots, while the 77 that finished
 * took 47 to 301 s with 11 of them past 200 s, on hosts whose load before the boot was 3 to 4. The
 * budget cut off the slow end of one distribution, so it is now twice the slowest finished boot.
 * One bounded attempt; no retry.
 */
export const BOOT_TIMEOUT_MS = 600000

/**
 * Runs 28 to 33 installed this 140 MB client in 24 to 33 s under host load 70 to 100. A fresh shard
 * host (load 312 to 516, 170 MB free) took longer than the 60 s command default and the install
 * was killed. One bounded attempt; no retry.
 */
export const INSTALL_CLIENT_TIMEOUT_MS = 300000

/**
 * How long a launched app may take to reach the front in a Mobilewright run. Mobilewright's own
 * 20 s ended launches of runs 52921466136 and 52921517414 on the 3-CPU hosted Mac. The first opens
 * of the native jobs took 47 to 118 s there, 28 to 59 s of that starting the driver, which
 * Mobilewright starts before this wait. One bounded attempt, inside the 210 s of a test.
 */
export const APP_LAUNCH_TIMEOUT_MS = 120_000

/**
 * The first native flow opens the app on a fixed deadline (IOS_FIRST_FLOW_TIMEOUT_MS in
 * native-ios-flow-budget.mjs, 120 s until story 6.15), so it must not start while the host is
 * saturated. The CPU gate of native-ios-quiesce.mjs settles three named simulator daemons, yet the
 * hosted VM can still carry a 1-minute load of 130 or more from boot, install and Metro work: every
 * failed first flow
 * on record started at load1 136 to 156 (runs 41297785476 and 41352898854, burn-in 41426869137),
 * the app never fetched its bundle and logged nothing, and load1 fell to 33 to 59 within two
 * minutes. First flows that started at 35 to 113 passed. So the flow waits until two load1
 * readings in a row are at most 80, and starts anyway after five minutes so a host that never
 * settles fails on its own evidence.
 */
export const HOST_LOAD_POLICY = Object.freeze({
  maxLoad1: 80,
  // load1 is a smoothed average, so one low reading can be a dip: two in a row, 5 s apart.
  settledSamples: 2,
  pollSeconds: 5,
  maxWaitSeconds: 300,
})
export async function settleHostLoad({
  loadavg = () => os.loadavg()[0],
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now = () => Date.now(),
  policy = HOST_LOAD_POLICY,
} = {}) {
  const started = now()
  const startLoad1 = loadavg()
  let load1 = startLoad1
  let below = load1 <= policy.maxLoad1 ? 1 : 0
  while (
    below < policy.settledSamples &&
    now() - started < policy.maxWaitSeconds * 1000
  ) {
    await sleep(policy.pollSeconds * 1000)
    load1 = loadavg()
    below = load1 <= policy.maxLoad1 ? below + 1 : 0
  }
  const record = {
    maxLoad1: policy.maxLoad1,
    startLoad1: Math.round(startLoad1),
    load1: Math.round(load1),
    waitedSeconds: Math.round((now() - started) / 1000),
    outcome: below >= policy.settledSamples ? 'settled' : 'cap',
  }
  console.log(JSON.stringify({ hostLoadGate: record }))
  return record
}

/** The driver agent: at most three downloads, each with its own limit, and the waits between them. */
export const DRIVER_AGENT = Object.freeze({
  downloads: 3,
  starts: 3,
  timeoutMs: 120_000,
  waitsMs: Object.freeze([10_000, 20_000]),
})

/**
 * How long one pass may spend on stopping services. Each boot-out has 60 s of its own and may fail,
 * so without this a starved host could spend twelve of them on each pass.
 */
export const QUIET_PASS_MS = 180_000

/** The recorder, with every command held inside what is left of the pass. */
function withinPass(record, now) {
  const end = now() + QUIET_PASS_MS
  const run = (operation, binary, args, options = {}) => {
    const left = end - now()
    if (left <= 0) throw new Error('quiet_pass_budget_spent')
    const timeout = Math.min(options.timeout ?? 60_000, left)
    return record(operation, binary, args, { ...options, timeout })
  }
  run.completed = record.completed
  return run
}

/**
 * Right after a boot or an install a hosted Mac carries a load of several hundred. The unused
 * simulator services stop, then the run waits for the load. A developer's Mac needs neither.
 */
export async function settleHostedSimulator(
  device,
  directory,
  { env = process.env, clock } = {}
) {
  if (env.RUNNER_ENVIRONMENT !== 'github-hosted') return null
  let quietError = null
  try {
    const now = clock?.now ?? (() => Date.now())
    quietNotificationSimulator(
      device,
      withinPass(simulatorCommandRecorder(directory), now)
    )
  } catch (error) {
    // On a starved host even `ps` can time out. The wait below still runs, and the summary says it.
    quietError = String(error.message).slice(0, 200)
  }
  return { ...(await settleHostLoad(clock)), quietError }
}
