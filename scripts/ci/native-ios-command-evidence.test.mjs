import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import {
  simulatorCommandRecorder,
  simulatorJobs,
  simulatorManager,
  extractionService,
} from './native-ios-command-evidence.mjs'
import {
  probeSimulatorTuning,
  bootoutQuietServices,
  QUIET_SERVICES,
  bootoutOwnedEmitter,
  shouldEscalateEmitter,
  EMITTER_ESCALATION_SECONDS,
  EMITTER,
} from './native-ios-quiesce.mjs'

const ps =
  '100 1 0 /s/launchd_sim\n101 100 0 /s/SpringBoard\n102 100 70 /s/STExtractionService\n200 1 90 /host/STExtractionService'
const jobsText =
  'PID Status Label\n101 0 com.apple.SpringBoard\n102 0 com.apple.STExtractionService\n200 0 host.Service\n- 0 inactive'

test('all command outcomes retain full diagnostics and nonfatal tuning returns to its caller', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc68-command-record-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const run = simulatorCommandRecorder(dir, () => ({
    status: null,
    signal: 'SIGKILL',
    error: { code: 'ETIMEDOUT' },
    stdout: 'partial output',
    stderr: 'full failure detail',
  }))
  const r = run('log-level-off', 'xcrun', ['simctl', 'spawn', 'owned', 'log'], {
    fatal: false,
  })
  assert.equal(r.errorCode, 'ETIMEDOUT')
  assert.equal(r.stderr, 'full failure detail')
  assert.ok(r.durationMs >= 0)
  assert.throws(
    () => run('bootstatus', 'xcrun', ['simctl', 'bootstatus', 'owned']),
    /bootstatus:ETIMEDOUT/
  )
  assert.equal(
    JSON.parse(fs.readFileSync(path.join(dir, 'native-ios-startup-private.json')))
      .commands.length,
    2
  )
})

test('service selection uses the exact listed label and verified simulator parent', () => {
  const jobs = simulatorJobs(jobsText)
  assert.equal(simulatorManager(ps, jobs, 1), 100)
  assert.deepEqual(extractionService(ps, jobs, 100), {
    pid: 102,
    label: 'com.apple.STExtractionService',
  })
  assert.equal(
    extractionService(ps, [{ pid: 200, label: 'host.Service' }], 100),
    undefined
  )
  assert.throws(() => simulatorManager('', jobs, 1), /owned_simulator_manager_required/)
})

test('log-level and bootout failures remain nonfatal and the returned manager can enter the gate', () => {
  const calls = []
  const execute = (operation, binary, args, options) => {
    calls.push({ operation, binary, args, options })
    if (operation === 'list-services') return { exitCode: 0, stdout: jobsText }
    if (operation === 'simulator-processes') return { exitCode: 0, stdout: ps }
    if (operation === 'manager-pid') return { exitCode: 0, stdout: '100' }
    return { exitCode: 1, stdout: '', stderr: 'unsupported form' }
  }
  assert.equal(probeSimulatorTuning('owned-uuid', execute), 100)
  assert.equal(
    calls.some((c) => c.operation === 'log-level-off'),
    false
  )
  const bootout = calls.find((c) => c.operation === 'bootout-extraction-service')
  assert.equal(bootout.options.fatal, false)
  assert.deepEqual(bootout.args, [
    'simctl',
    'spawn',
    'owned-uuid',
    'launchctl',
    'bootout',
    'pid/100/com.apple.STExtractionService',
  ])
})

const apsdPs = ps + '\n103 100 80 /s/apsd\n300 1 80 /host/apsd'
const apsdJobs = jobsText + '\n103 0 com.apple.apsd\n300 0 com.apple.apsd'
const probe = (answer) => {
  const calls = []
  const execute = (operation, binary, args, options) => {
    calls.push({ operation, binary, args, options })
    if (operation === 'list-services') return { exitCode: 0, stdout: apsdJobs }
    if (operation === 'simulator-processes') return { exitCode: 0, stdout: apsdPs }
    if (operation === 'manager-pid') return { exitCode: 0, stdout: '100' }
    const result = answer(operation)
    return {
      exitCode: typeof result === 'number' ? result : null,
      errorCode: typeof result === 'string' ? result : null,
      stdout: '',
      stderr: 'recorded',
    }
  }
  const tuning = {}
  probeSimulatorTuning('owned-uuid', execute, tuning)
  return { calls, tuning }
}

test('an accepted process-scoped apsd log level change leaves the job running', () => {
  const { calls, tuning } = probe(() => 0)
  const level = calls.find((c) => c.operation === 'apsd-log-level')
  assert.deepEqual(level.args, [
    'simctl',
    'spawn',
    'owned-uuid',
    'log',
    'config',
    '--process',
    '103',
    '--mode',
    'level:off,persist:off',
  ])
  assert.equal(level.options.fatal, false)
  assert.equal(tuning.levelApplied, true)
  assert.equal(tuning.bootout, null)
  assert.deepEqual(tuning.emitter, { pid: 103, label: EMITTER.label })
  assert.equal(
    calls.some((c) => /apsd/.test(c.operation) && /bootout|remove/.test(c.operation)),
    false
  )
})

test('a rejected level change boots out the exact owned apsd label and stops at the first success', () => {
  const { calls, tuning } = probe((op) => (op === 'bootout-apsd-pid' ? 0 : 1))
  const names = calls.map((c) => c.operation).filter((o) => /apsd/.test(o))
  assert.deepEqual(names, [
    'apsd-log-level',
    'bootout-apsd-system',
    'bootout-apsd-pid',
    'list-services-after-apsd-stop',
  ])
  assert.equal(tuning.levelApplied, false)
  assert.equal(tuning.bootout, 'stopped')
  const pid = calls.find((c) => c.operation === 'bootout-apsd-pid')
  assert.equal(pid.args.at(-1), 'pid/100/com.apple.apsd')
  assert.equal(pid.options.fatal, false)
})

test('every bootout form is attempted and recorded before giving up', () => {
  const calls = []
  const outcome = bootoutOwnedEmitter(
    'owned-uuid',
    100,
    { pid: 103, label: EMITTER.label },
    (operation) => {
      calls.push(operation)
      return { exitCode: 1 }
    }
  )
  assert.equal(outcome, 'rejected')
  assert.deepEqual(calls, ['bootout-apsd-system', 'bootout-apsd-pid', 'remove-apsd'])
})

test('a host apsd outside the owned simulator is never targeted', () => {
  const { calls, tuning } = probe(() => 0)
  assert.equal(tuning.emitter.pid, 103)
  assert.equal(
    calls.some((c) => c.args.includes('300')),
    false
  )
})

test('an accepted level change can escalate once while diagnosticd remains busy', () => {
  const late = EMITTER_ESCALATION_SECONDS * 1000
  const busy = { diagnosticd: 40 }
  const applied = { emitter: { pid: 103, label: EMITTER.label }, levelApplied: true }
  assert.equal(shouldEscalateEmitter(applied, late, busy), true)
  assert.equal(shouldEscalateEmitter(applied, late - 1, busy), false)
  assert.equal(shouldEscalateEmitter(applied, late, { diagnosticd: 5 }), false)
  assert.equal(shouldEscalateEmitter({}, late, busy), false)
  assert.equal(
    shouldEscalateEmitter({ ...applied, bootout: 'stopped' }, late, busy),
    false
  )
  assert.equal(shouldEscalateEmitter({ ...applied, escalated: true }, late, busy), false)
})

test('a timed-out startup bootout can retry once after the simulator settles enough to sample', () => {
  const { tuning } = probe((operation) =>
    operation.startsWith('bootout-apsd-') || operation === 'remove-apsd'
      ? 'ETIMEDOUT'
      : 64
  )
  const late = EMITTER_ESCALATION_SECONDS * 1000
  const busy = { diagnosticd: 27.2 }
  assert.equal(tuning.levelApplied, false)
  assert.equal(tuning.bootout, 'timed_out')
  assert.equal(shouldEscalateEmitter(tuning, late - 1, busy), false)
  assert.equal(shouldEscalateEmitter(tuning, late, { diagnosticd: 3.8 }), false)
  assert.equal(shouldEscalateEmitter(tuning, late, busy), true)
  assert.equal(shouldEscalateEmitter({ ...tuning, escalated: true }, late, busy), false)
  assert.equal(
    shouldEscalateEmitter({ ...tuning, emitter: undefined }, late, busy),
    false
  )
  assert.equal(
    shouldEscalateEmitter({ ...tuning, bootout: 'rejected' }, late, busy),
    false
  )
})

test('quiet services are stopped by exact listed label: running ones only when owned by the simulator manager, idle ones always', () => {
  const quietPs =
    ps +
    '\n110 100 1 /s/chronod\n111 100 1 /s/healthd\n112 100 1 /s/tccd\n113 100 1 /s/searchd\n114 100 230 /s/mediaanalysisd\n300 1 1 /host/chronod\n301 1 1 /host/mediaanalysisd'
  const quietJobs = simulatorJobs(
    jobsText +
      '\n110 0 com.apple.chronod\n111 0 com.apple.healthd\n112 0 com.apple.tccd\n113 0 com.apple.searchd\n114 0 com.apple.mediaanalysisd\n300 0 host.chronod'
  )
  const calls = []
  const execute = (operation, binary, args, options) => {
    calls.push({ operation, binary, args, options })
    if (operation === 'recheck-processes-healthd') return { exitCode: 0, stdout: quietPs }
    if (operation === 'recheck-services-healthd')
      return { exitCode: 0, stdout: '111 0 com.apple.healthd' }
    return { exitCode: operation === 'bootout-quiet-healthd' ? 1 : 0 }
  }
  const listed = '110 0 com.apple.chronod\n- 0 com.apple.triald\n111 0 com.apple.healthd'
  const log = console.log
  const lines = []
  console.log = (line) => lines.push(line)
  let record
  try {
    record = bootoutQuietServices('owned-uuid', quietPs, quietJobs, 100, execute, listed)
  } finally {
    console.log = log
  }
  // triald is listed idle (no pid): it is booted out too, before launchd can start it later.
  // healthd refused its boot-out and runs owned, so it is frozen by pid.
  assert.deepEqual(record.stopped, ['chronod', 'healthd', 'triald', 'mediaanalysisd'])
  assert.deepEqual(record.policy, [
    'chronod',
    'healthd',
    'triald',
    'amsengagementd',
    'siriactionsd',
    'mediaanalysisd',
  ])
  assert.deepEqual(JSON.parse(lines.at(-1)).quietServices, record)
  assert.deepEqual(record.census.chronod, { state: 'running', bootoutExit: 0 })
  assert.deepEqual(record.census.healthd, {
    state: 'running',
    bootoutExit: 1,
    freezeExit: 0,
  })
  assert.deepEqual(record.census.triald, { state: 'idle', bootoutExit: 0 })
  assert.deepEqual(record.census.siriactionsd, { state: 'absent', bootoutExit: null })
  assert.deepEqual(
    calls.map((c) => c.operation),
    [
      'bootout-quiet-chronod',
      'bootout-quiet-healthd',
      'recheck-processes-healthd',
      'recheck-services-healthd',
      'freeze-quiet-healthd',
      'bootout-quiet-triald',
      'bootout-quiet-mediaanalysisd',
    ]
  )
  assert.deepEqual(calls[2].args, ['-A', '-o', 'pid=,ppid=,%cpu=,comm='])
  assert.deepEqual(calls[3].args, ['simctl', 'spawn', 'owned-uuid', 'launchctl', 'list'])
  assert.deepEqual(calls[4].args, ['-STOP', '111'])
  assert.equal(calls[5].args.at(-1), 'system/com.apple.triald')
  assert.equal(calls[5].options.fatal, false)
  assert.equal(calls[6].args.at(-1), 'system/com.apple.mediaanalysisd')
  assert.deepEqual(calls[0].args, [
    'simctl',
    'spawn',
    'owned-uuid',
    'launchctl',
    'bootout',
    'system/com.apple.chronod',
  ])
  assert.equal(calls[0].options.fatal, false)
  // searchd is running and owned in the fixture but is not on the list: it stays up (run 23 picker wait).
  assert.equal(
    calls.some((c) => c.operation === 'bootout-quiet-searchd'),
    false
  )
  for (const kept of [
    'SpringBoard',
    'tccd',
    'backboardd',
    'launchd_sim',
    'searchd',
    'suggestd',
    'siriknowledged',
    'assistantd',
    'assistant_cdmd',
  ])
    assert.equal(QUIET_SERVICES.includes(kept), false, kept)
})

// Dispatch 43973994370, community leg: the boot-out of a running mediaanalysisd timed out
// (SIGKILL after 11 s), the daemon kept 215 percent of a three-core host, and the app's sign-in
// stalled until the flow failed. A running quiet service whose boot-out fails is frozen by pid
// (SIGSTOP from the host: launchd sees it alive and starts no other); one with no pid has nothing
// to freeze.
test('a running quiet service whose boot-out fails is frozen by its pid', () => {
  const calls = []
  const execute = (operation, binary, args, options) => {
    calls.push({ operation, binary, args, options })
    if (operation === 'bootout-quiet-mediaanalysisd') return { exitCode: null }
    if (operation === 'bootout-quiet-triald') return { exitCode: 5 }
    if (operation === 'recheck-processes-mediaanalysisd')
      return { exitCode: 0, stdout: ps + '\n114 100 215 /s/mediaanalysisd' }
    if (operation === 'recheck-services-mediaanalysisd')
      return { exitCode: 0, stdout: jobsText + '\n114 0 com.apple.mediaanalysisd' }
    return { exitCode: 0 }
  }
  const log = console.log
  const lines = []
  console.log = (line) => lines.push(line)
  let record
  try {
    record = bootoutQuietServices(
      'owned-uuid',
      ps + '\n114 100 215 /s/mediaanalysisd',
      simulatorJobs(jobsText + '\n114 0 com.apple.mediaanalysisd'),
      100,
      execute,
      '- 0 com.apple.triald\n114 0 com.apple.mediaanalysisd'
    )
  } finally {
    console.log = log
  }
  assert.deepEqual(record.census.mediaanalysisd, {
    state: 'running',
    bootoutExit: null,
    freezeExit: 0,
  })
  assert.deepEqual(record.census.triald, { state: 'idle', bootoutExit: 5 })
  assert.deepEqual(record.stopped, ['mediaanalysisd'])
  assert.deepEqual(JSON.parse(lines.at(-1)).quietServices, record)
  assert.deepEqual(
    calls.find((call) => call.operation === 'freeze-quiet-mediaanalysisd'),
    {
      operation: 'freeze-quiet-mediaanalysisd',
      binary: 'kill',
      args: ['-STOP', '114'],
      options: { fatal: false },
    }
  )
  assert.equal(
    calls.some((call) => call.operation === 'freeze-quiet-triald'),
    false
  )
})

// CodeRabbit on PR 247: the ps and launchctl snapshots are read once, before every boot-out, so
// the pid a failed boot-out names may have exited and been reused by then. The freeze rereads both
// and suspends only a pid that still is that service under the simulator manager.
test('a quiet service is frozen only while its pid is still that service', () => {
  const freeze = (recheckPs, recheckList) => {
    const calls = []
    const execute = (operation, binary, args, options) => {
      calls.push({ operation, binary, args, options })
      if (operation === 'bootout-quiet-mediaanalysisd') return { exitCode: null }
      if (operation === 'recheck-processes-mediaanalysisd')
        return { exitCode: 0, stdout: recheckPs }
      if (operation === 'recheck-services-mediaanalysisd')
        return { exitCode: 0, stdout: recheckList }
      return { exitCode: 0 }
    }
    const log = console.log
    console.log = (line) => calls.push({ line })
    try {
      const record = bootoutQuietServices(
        'owned-uuid',
        ps + '\n114 100 215 /s/mediaanalysisd',
        simulatorJobs(jobsText + '\n114 0 com.apple.mediaanalysisd'),
        100,
        execute,
        '114 0 com.apple.mediaanalysisd'
      )
      return {
        record,
        froze: calls.some((call) => call.operation === 'freeze-quiet-mediaanalysisd'),
      }
    } finally {
      console.log = log
    }
  }
  const same = freeze(
    ps + '\n114 100 215 /s/mediaanalysisd',
    jobsText + '\n114 0 com.apple.mediaanalysisd'
  )
  assert.equal(same.froze, true)
  assert.deepEqual(same.record.census.mediaanalysisd, {
    state: 'running',
    bootoutExit: null,
    freezeExit: 0,
  })
  // The service restarted under a new pid, and pid 114 now belongs to something else.
  const moved = freeze(
    ps + '\n114 1 0 /usr/bin/other\n140 100 3 /s/mediaanalysisd',
    jobsText + '\n140 0 com.apple.mediaanalysisd'
  )
  assert.equal(moved.froze, false)
  assert.deepEqual(moved.record.census.mediaanalysisd, {
    state: 'running',
    bootoutExit: null,
    freezeSkipped: 'pid_changed',
  })
  assert.deepEqual(moved.record.stopped, [])
  // The service is gone, or the reread failed: nothing is frozen.
  const gone = freeze(ps, jobsText)
  assert.equal(gone.froze, false)
  assert.equal(gone.record.census.mediaanalysisd.freezeSkipped, 'not_owned')
})

// Dispatch 43393247650 shard 3: mediaanalysisd was listed idle at quiesce time, was left alone,
// and started later. An idle listed label is booted out; a listed pid the simulator manager does
// not own is not.
test('an idle mediaanalysisd is booted out, and a listed pid the manager does not own is not', () => {
  const calls = []
  const execute = (operation, binary, args, options) => {
    calls.push({ operation, binary, args, options })
    return { exitCode: operation === 'bootout-quiet-mediaanalysisd' ? 0 : 3 }
  }
  const listed = '- 0 com.apple.mediaanalysisd\n301 0 com.apple.chronod'
  const log = console.log
  const lines = []
  console.log = (line) => lines.push(line)
  let record
  try {
    record = bootoutQuietServices(
      'owned-uuid',
      ps + '\n301 1 1 /host/chronod',
      simulatorJobs(jobsText),
      100,
      execute,
      listed
    )
  } finally {
    console.log = log
  }
  assert.deepEqual(record.census.mediaanalysisd, { state: 'idle', bootoutExit: 0 })
  assert.deepEqual(record.stopped, ['mediaanalysisd'])
  assert.deepEqual(calls, [
    {
      operation: 'bootout-quiet-mediaanalysisd',
      binary: 'xcrun',
      args: [
        'simctl',
        'spawn',
        'owned-uuid',
        'launchctl',
        'bootout',
        'system/com.apple.mediaanalysisd',
      ],
      options: { fatal: false },
    },
  ])
  assert.deepEqual(record.census.chronod, { state: 'unowned', bootoutExit: null })
  assert.deepEqual(record.census.healthd, { state: 'absent', bootoutExit: null })
  assert.deepEqual(JSON.parse(lines.at(-1)).quietServices, record)
})

// Antigravity P3-1: launchctl list ran before ps, and a quiet service listed with a pid that
// exited in between is still loaded, so launchd can start it again during the flows. A listed pid
// ps no longer has counts as idle and is booted out; the census state matches what was done.
test('a quiet service whose listed pid exited before ps is booted out as idle', () => {
  const calls = []
  const execute = (operation) => {
    calls.push(operation)
    return { exitCode: 0 }
  }
  const log = console.log
  console.log = (line) => calls.push(`log:${typeof line}`)
  let record
  try {
    record = bootoutQuietServices(
      'owned-uuid',
      ps,
      simulatorJobs(jobsText),
      100,
      execute,
      '9233 0 com.apple.mediaanalysisd'
    )
  } finally {
    console.log = log
  }
  assert.deepEqual(record.census.mediaanalysisd, { state: 'idle', bootoutExit: 0 })
  assert.deepEqual(record.stopped, ['mediaanalysisd'])
  assert.deepEqual(calls, ['bootout-quiet-mediaanalysisd', 'log:string'])
})
