#!/usr/bin/env node
/** Wait for the selected disposable simulator's startup services to settle. */
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import {
  simulatorCommandRecorder,
  simulatorJobs,
  simulatorManager,
  extractionService,
  ownedService,
} from './native-ios-command-evidence.mjs'
import { simulatorCollectors } from './native-ios-collectors.mjs'
import { crashReportCollector } from './native-ios-crashes.mjs'
import { collectSimulatorLogCounts } from './native-ios-log-counts.mjs'
import {
  posterWidgetProcesses,
  stopPosterWidgets,
  verifyPosterWidgets,
} from './native-ios-poster-widgets.mjs'

export const CPU_TARGETS = ['STExtractionService', 'healthappd', 'diagnosticd']
export const QUIESCE_POLICY = Object.freeze({
  thresholdPercent: 5,
  stableSeconds: 30,
  maxSeconds: 600,
  pollMs: 5000,
})

const diagnosticError = (error) => ({
  reason: error.message,
  errorName: error.name,
  errorCode: error.code ?? null,
})
const safely = (operation) => {
  try {
    return operation()
  } catch (error) {
    console.log(JSON.stringify({ diagnosticFailure: diagnosticError(error) }))
  }
}

export function simulatorCpu(text, managerPid) {
  const rows = text.split('\n').flatMap((line) => {
    const m = line.trim().match(/^(\d+)\s+(\d+)\s+(\d+(?:\.\d+)?)\s+(.+)$/)
    return m
      ? [
          {
            pid: Number(m[1]),
            ppid: Number(m[2]),
            cpu: Number(m[3]),
            command: path.basename(m[4].trim()),
          },
        ]
      : []
  })
  if (!rows.some((row) => row.pid === managerPid && row.command === 'launchd_sim'))
    throw new Error('owned_simulator_manager_missing')
  const owned = new Set([managerPid])
  let added
  do {
    added = false
    for (const row of rows)
      if (owned.has(row.ppid) && !owned.has(row.pid)) {
        owned.add(row.pid)
        added = true
      }
  } while (added)
  if (!rows.some((row) => owned.has(row.pid) && row.command === 'SpringBoard'))
    throw new Error('owned_simulator_springboard_missing')
  return Object.fromEntries(
    CPU_TARGETS.map((name) => [
      name,
      Math.max(
        0,
        ...rows
          .filter((row) => owned.has(row.pid) && row.command === name)
          .map((row) => row.cpu)
      ),
    ])
  )
}

export async function waitForSimulatorCpu({
  sample,
  now = () => performance.now(),
  pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  policy = QUIESCE_POLICY,
  record = () => undefined,
  onSampleFailure = () => undefined,
}) {
  const began = now()
  let quietSince = null
  const result = {
    version: 2,
    platform: 'ios',
    thresholdPercent: policy.thresholdPercent,
    stableRequiredSeconds: policy.stableSeconds,
    maxWaitSeconds: policy.maxSeconds,
    outcome: 'waiting',
    elapsedSeconds: 0,
    samples: [],
    interruptions: [],
  }
  const save = () => {
    result.elapsedSeconds = Math.round((now() - began) / 10) / 100
    safely(() => record(result))
  }
  while (result.outcome === 'waiting') {
    if (now() - began > policy.maxSeconds * 1000) {
      result.outcome = 'cap_hit'
      save()
      return result
    }
    let cpu
    try {
      cpu = await sample(Math.max(1, policy.maxSeconds * 1000 - (now() - began)))
    } catch (error) {
      safely(() => onSampleFailure(error))
      quietSince = null
      result.interruptions.push(Math.round((now() - began) / 10) / 100)
      if (now() - began >= policy.maxSeconds * 1000) result.outcome = 'cap_hit'
      save()
      if (result.outcome === 'cap_hit') return result
      await pause(Math.min(policy.pollMs, policy.maxSeconds * 1000 - (now() - began)))
      continue
    }
    const at = now()
    result.samples.push({ elapsedSeconds: Math.round((at - began) / 10) / 100, cpu })
    if (
      CPU_TARGETS.every(
        (name) =>
          Number.isFinite(cpu[name]) &&
          cpu[name] >= 0 &&
          cpu[name] <= policy.thresholdPercent
      )
    )
      quietSince ??= at
    else quietSince = null
    if (
      at - began <= policy.maxSeconds * 1000 &&
      quietSince !== null &&
      at - quietSince >= policy.stableSeconds * 1000
    ) {
      result.outcome = 'settled'
      save()
      return result
    }
    if (at - began >= policy.maxSeconds * 1000) result.outcome = 'cap_hit'
    save()
    if (result.outcome === 'cap_hit') return result
    await pause(Math.min(policy.pollMs, policy.maxSeconds * 1000 - (now() - began)))
  }
  return result
}

/** Two read-only snapshots retain exact command failures and project only safe client identities. */
export function sampleSimulatorCpu(
  manager,
  remaining,
  {
    execute = spawnSync,
    onCollectors = () => undefined,
    onDiagnosticFailure = () => undefined,
    harnessPid = process.pid,
  } = {}
) {
  const began = performance.now()
  const snapshot = (operation, fields) => {
    const started = performance.now()
    let result
    try {
      result = execute('ps', ['-A', '-ww', '-o', fields], {
        encoding: 'utf8',
        timeout: Math.max(1, Math.floor(Math.min(5000, remaining - (started - began)))),
        killSignal: 'SIGKILL',
      })
    } catch (error) {
      result = { status: null, error }
    }
    const diagnostic = {
      operation,
      reason: 'simulator_cpu_snapshot_failed',
      exitCode: result.status ?? null,
      signal: result.signal ?? null,
      errorCode: result.error?.code ?? null,
      errorName: result.error?.name ?? null,
      errorMessage: result.error?.message ?? null,
      durationMs: Math.round(performance.now() - started),
      // Command arguments from the collector inventory are never retained.
      stdout: operation === 'cpu-processes' ? (result.stdout ?? '') : '',
      stderr: result.stderr ?? '',
    }
    if (result.status !== 0 || result.error) {
      const error = new Error(diagnostic.reason)
      error.diagnostic = diagnostic
      throw error
    }
    return { result, diagnostic }
  }
  const cpu = snapshot('cpu-processes', 'pid=,ppid=,%cpu=,comm=')
  let values
  try {
    values = simulatorCpu(cpu.result.stdout, manager)
  } catch (error) {
    error.diagnostic = { ...cpu.diagnostic, reason: error.message }
    throw error
  }
  try {
    const clients = snapshot('collector-processes', 'pid=,ppid=,args=')
    onCollectors(
      simulatorCollectors(cpu.result.stdout, clients.result.stdout, manager, harnessPid)
    )
  } catch (error) {
    safely(() => onDiagnosticFailure(error))
  }
  return values
}

const keys = (value, expected) =>
  value &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  Object.keys(value).sort().join() === [...expected].sort().join()
const nonnegative = (value) => Number.isFinite(value) && value >= 0
const validHeader = (value) =>
  keys(value, [
    'version',
    'platform',
    'thresholdPercent',
    'stableRequiredSeconds',
    'maxWaitSeconds',
    'outcome',
    'elapsedSeconds',
    'samples',
    ...(value?.version === 2 ? ['interruptions'] : []),
  ]) &&
  [1, 2].includes(value.version) &&
  value.platform === 'ios' &&
  value.thresholdPercent === 5 &&
  value.stableRequiredSeconds === 30 &&
  value.maxWaitSeconds === 600 &&
  ['waiting', 'settled', 'cap_hit', 'sample_failed'].includes(value.outcome) &&
  nonnegative(value.elapsedSeconds)
const validSample = (s) =>
  keys(s, ['elapsedSeconds', 'cpu']) &&
  nonnegative(s.elapsedSeconds) &&
  keys(s.cpu, CPU_TARGETS) &&
  CPU_TARGETS.every((name) => nonnegative(s.cpu[name]))
function settledEvidence(value) {
  if (value.outcome !== 'settled') return true
  const last = value.samples.at(-1)
  let firstQuiet = null
  let previous = -1
  for (const s of value.samples) {
    if ((value.interruptions ?? []).some((at) => at > previous && at <= s.elapsedSeconds))
      firstQuiet = null
    if (CPU_TARGETS.every((name) => s.cpu[name] <= value.thresholdPercent))
      firstQuiet ??= s
    else firstQuiet = null
    previous = s.elapsedSeconds
  }
  return (
    !!last &&
    !!firstQuiet &&
    !(value.interruptions ?? []).some((at) => at > last.elapsedSeconds) &&
    last.elapsedSeconds - firstQuiet.elapsedSeconds >= 30 &&
    value.elapsedSeconds <= 600
  )
}
export function assertNativeQuiesceEvidence(value) {
  if (
    !validHeader(value) ||
    !Array.isArray(value.samples) ||
    value.samples.length > 130 ||
    !value.samples.every(validSample) ||
    (value.version === 2 &&
      (!Array.isArray(value.interruptions) ||
        value.interruptions.length > 130 ||
        !value.interruptions.every(nonnegative))) ||
    !settledEvidence(value)
  )
    throw new Error('invalid_native_quiesce_evidence')
}

/** Run 8: apsd produced about 82 percent of sampled log entries while diagnosticd stayed busy. */
export const EMITTER_ESCALATION_SECONDS = 90
export const EMITTER = Object.freeze({ process: 'apsd', label: 'com.apple.apsd' })

export const shouldEscalateEmitter = (tuning, elapsedMs, cpu) =>
  Boolean(
    tuning.emitter &&
      (tuning.levelApplied || tuning.bootout === 'timed_out') &&
      tuning.bootout !== 'stopped' &&
      !tuning.escalated &&
      elapsedMs >= EMITTER_ESCALATION_SECONDS * 1000 &&
      cpu.diagnosticd > QUIESCE_POLICY.thresholdPercent
  )

/** Stop the owned apsd job; each form is recorded, nonfatal, and the first success ends the chain. */
export function bootoutOwnedEmitter(device, manager, emitter, execute) {
  const simctl = (operation, args) =>
    execute(operation, 'xcrun', ['simctl', 'spawn', device, 'launchctl', ...args], {
      fatal: false,
    })
  let timedOut = false
  for (const [operation, args] of [
    ['bootout-apsd-system', ['bootout', `system/${emitter.label}`]],
    ['bootout-apsd-pid', ['bootout', `pid/${manager}/${emitter.label}`]],
    ['remove-apsd', ['remove', emitter.label]],
  ]) {
    const result = simctl(operation, args)
    if (result.exitCode === 0) {
      simctl('list-services-after-apsd-stop', ['list'])
      return 'stopped'
    }
    timedOut ||= result.errorCode === 'ETIMEDOUT'
  }
  return timedOut ? 'timed_out' : 'rejected'
}

/**
 * Simulator jobs the share-card flows never use: widgets (chronod hosts every widget extension),
 * Health, experiments, the engagement and Siri-action daemons. In CI runs 21 and 22 the simulator
 * held about 1.5 GB of widgets and daemons next to a 7 GB host that had already swapped 1.1 GB.
 * Run 23 also stopped searchd, suggestd, siriknowledged, assistantd and assistant_cdmd and then
 * failed waiting for the photo picker's Cancel button; those five stay running until that is
 * understood. SpringBoard, tccd and the permission alert path are not listed.
 *
 * Story 6.15: on the iOS 26.5 simulator the simulator's own mediaanalysisd (Photos analysis) ran
 * at 224 to 235 percent CPU of the 3-CPU host in every failed macos-26 shard: both first flows
 * killed at 120 s (dispatch 43371567368 shard 3, push 43371494463 shard 1) and the community
 * preferences reads that hit the API's 1950 ms authorization budget as 503s (dispatch
 * 43385098696 shard 4). No iOS 18.5 job ran it. It was already running after boot, so it is
 * stopped here with the rest; no flow reads its analysis.
 */
export const QUIET_SERVICES = Object.freeze([
  'chronod',
  'healthd',
  'triald',
  'amsengagementd',
  'siriactionsd',
  'mediaanalysisd',
])

/** Labels the simulator lists, running or idle, each with its pid, or null when idle. */
const listedLabels = (listed) =>
  new Map(
    String(listed)
      .split('\n')
      .flatMap((line) => {
        const m = line.trim().match(/^(\d+|-)\s+-?\d+\s+(\S+)$/)
        return m ? [[m[2], m[1] === '-' ? null : Number(m[1])]] : []
      })
  )

/** The pids ps reported. */
const psPids = (ps) =>
  new Set(
    String(ps)
      .split('\n')
      .flatMap((line) => {
        const m = line.trim().match(/^(\d+)\s/)
        return m ? [Number(m[1])] : []
      })
  )

/** What the quiesce found for one quiet service, which decides whether it is booted out. */
function quietState(service, labels, label, pids) {
  if (service) return 'running'
  if (!labels.has(label)) return 'absent'
  const pid = labels.get(label)
  // launchctl list runs before ps: a listed pid ps no longer has exited in between, still loaded.
  return pid === null || !pids.has(pid) ? 'idle' : 'unowned'
}

/**
 * Freezes a running quiet service whose boot-out failed (dispatch 43973994370: a busy
 * mediaanalysisd held its boot-out past the timeout and kept 215 percent of a three-core host),
 * by pid from the host, since simulator processes are host processes: stopped, it takes no CPU,
 * and launchd, seeing it alive, starts no other. The ps and launchctl snapshots predate every
 * boot-out, so the pid may have exited and been reused (CodeRabbit on PR 247): both are reread,
 * and only a pid that still is this service under the simulator manager is frozen. Returns the
 * census fields: `freezeExit`, or `freezeSkipped` ('pid_changed' or 'not_owned').
 */
function freezeQuietService(device, manager, name, service, execute) {
  const freshPs = execute(
    'recheck-processes-' + name,
    'ps',
    ['-A', '-o', 'pid=,ppid=,%cpu=,comm='],
    { fatal: false }
  )
  const freshList = execute(
    'recheck-services-' + name,
    'xcrun',
    ['simctl', 'spawn', device, 'launchctl', 'list'],
    { fatal: false }
  )
  const fresh =
    freshPs.exitCode === 0 && freshList.exitCode === 0
      ? ownedService(
          String(freshPs.stdout ?? ''),
          simulatorJobs(String(freshList.stdout ?? '')),
          manager,
          name
        )
      : undefined
  if (fresh?.pid !== service.pid)
    return { freezeSkipped: fresh ? 'pid_changed' : 'not_owned' }
  const frozen = execute('freeze-quiet-' + name, 'kill', ['-STOP', String(service.pid)], {
    fatal: false,
  })
  return { freezeExit: frozen.exitCode ?? null }
}

/**
 * Stop each job from the list that runs owned by the simulator manager, or that the simulator
 * lists idle (no pid, or a pid that exited before ps ran): launchd starts an idle job on demand,
 * as mediaanalysisd did after the quiesce in dispatch 43393247650 shard 3. A listed pid that ps
 * shows under another manager is left alone. Every attempt is recorded and nonfatal. The census
 * names, per entry, whether the runtime ran it ('running'), listed it idle ('idle'), listed a pid
 * it does not own ('unowned') or does not have it ('absent'), and the exit code of the boot-out,
 * so the next run shows which labels exist. A running service whose boot-out fails is frozen by
 * pid once a fresh ps and launchctl list show that pid still is that service, and its census adds
 * the freeze's exit code (`freezeExit`) or why it was skipped (`freezeSkipped`: 'pid_changed' or
 * 'not_owned').
 */
export function bootoutQuietServices(device, ps, jobs, manager, execute, listed = '') {
  const labels = listedLabels(listed)
  const pids = psPids(ps)
  const stopped = []
  const census = {}
  for (const name of QUIET_SERVICES) {
    const service = ownedService(ps, jobs, manager, name)
    const label = `com.apple.${name}`
    const state = quietState(service, labels, label, pids)
    census[name] = { state, bootoutExit: null }
    if (state !== 'running' && state !== 'idle') continue
    // The system form is the one the simulator accepts (apsd, run 9).
    const result = execute(
      `bootout-quiet-${name}`,
      'xcrun',
      [
        'simctl',
        'spawn',
        device,
        'launchctl',
        'bootout',
        `system/${service?.label ?? label}`,
      ],
      { fatal: false }
    )
    census[name].bootoutExit = result.exitCode ?? null
    if (result.exitCode === 0) {
      stopped.push(name)
      continue
    }
    if (!service?.pid) continue
    Object.assign(
      census[name],
      freezeQuietService(device, manager, name, service, execute)
    )
    if (census[name].freezeExit === 0) stopped.push(name)
  }
  const record = { policy: [...QUIET_SERVICES], stopped, census }
  console.log(JSON.stringify({ quietServices: record }))
  return record
}

/**
 * `tuning` receives the owned emitter and whether a scoped log level change was accepted;
 * the system-wide level change is rejected by the simulator (exit 64).
 */
export function probeSimulatorTuning(device, execute, tuning = {}) {
  const simctl = (operation, args, options) =>
    execute(operation, 'xcrun', ['simctl', ...args], options)
  const reported = simctl('manager-pid', ['spawn', device, 'launchctl', 'managerpid'], {
    fatal: false,
  })
  const listed = simctl('list-services', ['spawn', device, 'launchctl', 'list'], {
    fatal: false,
  })
  const ps = execute('simulator-processes', 'ps', ['-A', '-o', 'pid=,ppid=,%cpu=,comm='])
  const jobs = simulatorJobs(listed.stdout)
  const manager = simulatorManager(
    ps.stdout,
    jobs,
    reported.exitCode === 0 ? Number(reported.stdout.trim()) : null
  )
  const emitter = ownedService(ps.stdout, jobs, manager, EMITTER.process)
  tuning.emitter = emitter?.label === EMITTER.label ? emitter : undefined
  tuning.bootout = null
  if (tuning.emitter) {
    // Process scope accepts level and persist; the PID is the verified owned job.
    tuning.levelApplied =
      simctl(
        'apsd-log-level',
        [
          'spawn',
          device,
          'log',
          'config',
          '--process',
          String(emitter.pid),
          '--mode',
          'level:off,persist:off',
        ],
        { fatal: false }
      ).exitCode === 0
    if (!tuning.levelApplied)
      tuning.bootout = bootoutOwnedEmitter(device, manager, emitter, execute)
  } else console.log(JSON.stringify({ emitterTuning: 'no_matching_owned_label' }))
  const service = extractionService(ps.stdout, jobs, manager)
  if (service) {
    // The PID domain is the verified simulator bootstrap namespace, with the exact listed label.
    simctl(
      'bootout-extraction-service',
      ['spawn', device, 'launchctl', 'bootout', `pid/${manager}/${service.label}`],
      { fatal: false }
    )
  } else console.log(JSON.stringify({ extractionBootout: 'no_matching_owned_label' }))
  tuning.quiet = bootoutQuietServices(
    device,
    ps.stdout,
    jobs,
    manager,
    execute,
    listed.stdout
  )
  // After the quiet jobs: the poster and widget processes are stopped once, never in a loop.
  tuning.posterWidgets = stopPosterWidgets(
    device,
    ps.stdout,
    jobs,
    manager,
    execute,
    () => performance.now()
  )
  return manager
}

/**
 * The part of the quiesce a push notification lane can take: the quiet services and the running
 * widget extensions stop, while apsd and PosterBoard stay for the notification and the surface
 * it is shown on. With apsd logging, diagnosticd stays busy and the CPU gate above could not
 * settle, so the caller waits on the host load alone (settleHostLoad).
 */
export function quietNotificationSimulator(device, execute) {
  const listed = execute(
    'list-services',
    'xcrun',
    ['simctl', 'spawn', device, 'launchctl', 'list'],
    { fatal: false }
  )
  const ps = execute('simulator-processes', 'ps', ['-A', '-o', 'pid=,ppid=,%cpu=,comm='])
  const jobs = simulatorJobs(listed.stdout)
  const manager = simulatorManager(ps.stdout, jobs, null)
  const { stopped } = bootoutQuietServices(
    device,
    ps.stdout,
    jobs,
    manager,
    execute,
    listed.stdout
  )
  const widgets = posterWidgetProcesses(ps.stdout, manager).filter(({ name }) =>
    name.includes('Widget')
  )
  if (widgets.length)
    execute('stop-widgets', 'kill', ['-TERM', ...widgets.map(({ pid }) => String(pid))], {
      fatal: false,
    })
  return { stopped, widgets: widgets.length }
}

/** The per-run record of what was stopped and what came back (quiet jobs and posters). */
export function quietServicesRecord(tuning) {
  return { version: 2, ...tuning.quiet, posterWidgets: tuning.posterWidgets ?? null }
}

export async function quiesceOwnedSimulator(device, command) {
  if (
    process.platform !== 'darwin' ||
    process.env.GITHUB_ACTIONS !== 'true' ||
    process.env.RUNNER_ENVIRONMENT !== 'github-hosted'
  )
    throw new Error('quiesce_requires_disposable_macos')
  const directory = path.resolve(
    process.env.CC68_HARNESS_DIR ?? '_bmad-output/test-artifacts/story-6-8/runtime'
  )
  const execute = command ?? simulatorCommandRecorder(directory)
  const collectors = { version: 1, managerPid: null, snapshots: [] }
  const crashScan = crashReportCollector(device)
  const crashes = { version: 1, snapshots: [], reports: [] }
  const failures = { version: 1, failures: [] }
  const began = performance.now()
  let manager = null
  const tuning = {}
  const writeQuietServices = () =>
    safely(() =>
      fs.writeFileSync(
        path.join(directory, 'native-ios-quiet-services.json'),
        JSON.stringify(quietServicesRecord(tuning), null, 2) + '\n',
        { mode: 0o600 }
      )
    )
  const failure = (error) => {
    if (error.message === 'owned_simulator_manager_missing') manager = null
    const diagnostic = error.diagnostic ?? diagnosticError(error)
    failures.failures.push({
      elapsedSeconds: Math.round((performance.now() - began) / 10) / 100,
      diagnostic,
    })
    safely(() =>
      fs.writeFileSync(
        path.join(directory, 'native-ios-sampler-private.json'),
        JSON.stringify(failures, null, 2) + '\n',
        { mode: 0o600 }
      )
    )
    console.log(JSON.stringify({ simulatorSamplingFailure: diagnostic }))
  }
  const result = await waitForSimulatorCpu({
    sample: (remaining) => {
      const bounded = (operation, binary, args) => {
        const remainingMs = QUIESCE_POLICY.maxSeconds * 1000 - (performance.now() - began)
        return execute(operation, binary, args, {
          fatal: false,
          timeout: Math.max(1, Math.floor(Math.min(10000, remainingMs))),
        })
      }
      if (manager === null) {
        const devices = Object.values(
          JSON.parse(
            bounded('list-devices', 'xcrun', ['simctl', 'list', 'devices', '--json'])
              .stdout
          ).devices
        ).flat()
        const selected = devices.find((d) => d.udid === device)
        if (
          !selected ||
          !selected.name.startsWith('cc68-') ||
          selected.state !== 'Booted'
        )
          throw new Error('owned_booted_simulator_required')
        manager = probeSimulatorTuning(device, bounded, tuning)
        // Which jobs this run stopped, so runs with different lists compare cleanly.
        writeQuietServices()
        collectors.managerPid = manager
      }
      const values = sampleSimulatorCpu(
        manager,
        Math.max(
          1,
          Math.min(
            remaining,
            QUIESCE_POLICY.maxSeconds * 1000 - (performance.now() - began)
          )
        ),
        {
          onDiagnosticFailure: failure,
          onCollectors: (clients) => {
            collectors.snapshots.push({
              elapsedSeconds: Math.round((performance.now() - began) / 10) / 100,
              collectors: clients,
            })
            safely(() =>
              fs.writeFileSync(
                path.join(directory, 'native-ios-collectors.json'),
                JSON.stringify(collectors, null, 2) + '\n',
                { mode: 0o600 }
              )
            )
          },
        }
      )
      // A busy simulator can time out every bootout form during startup. Give the owned
      // emitter one later attempt if diagnosticd still needs it.
      if (shouldEscalateEmitter(tuning, performance.now() - began, values)) {
        tuning.escalated = true
        tuning.bootout = safely(() =>
          bootoutOwnedEmitter(device, manager, tuning.emitter, bounded)
        )
      }
      return values
    },
    onSampleFailure: failure,
    record: (value) => {
      assertNativeQuiesceEvidence(value)
      const crash = safely(() => crashScan(value.elapsedSeconds)) ?? {
        sources: [],
        reports: [],
        counts: [],
        error: 'scan_failed',
      }
      crashes.snapshots.push({
        elapsedSeconds: value.elapsedSeconds,
        sources: crash.sources,
        counts: crash.counts,
      })
      crashes.reports = crash.reports
      safely(() =>
        fs.writeFileSync(
          path.join(directory, 'native-ios-crashes.json'),
          JSON.stringify(crashes, null, 2) + '\n',
          { mode: 0o600 }
        )
      )
      safely(() =>
        fs.writeFileSync(
          path.join(directory, 'native-quiesce-ios.json'),
          JSON.stringify(value, null, 2) + '\n',
          { mode: 0o600 }
        )
      )
      console.log(
        JSON.stringify({
          quiesce: {
            outcome: value.outcome,
            elapsedSeconds: value.elapsedSeconds,
            cpu: value.samples.at(-1)?.cpu ?? null,
          },
        })
      )
    },
  })
  if (tuning.posterWidgets) {
    // The verdict waits until the stopped processes have had a full minute to come back.
    try {
      tuning.posterWidgets.verify = await verifyPosterWidgets(
        device,
        tuning.posterWidgets,
        (operation, binary, args, options) =>
          execute(operation, binary, args, { timeout: 10000, ...options }),
        {
          now: () => performance.now(),
          wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
        }
      )
    } catch (error) {
      tuning.posterWidgets.verify = null
      console.log(JSON.stringify({ posterWidgetsVerifyFailure: diagnosticError(error) }))
    }
    writeQuietServices()
  }
  try {
    await collectSimulatorLogCounts(device, directory, { gateOutcome: result.outcome })
  } catch (error) {
    console.log(JSON.stringify({ logCountFailure: diagnosticError(error) }))
  }
  if (result.outcome !== 'settled') throw new Error(`ios_quiesce_${result.outcome}`)
  return result
}
if (
  process.argv[1] &&
  fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)
)
  await quiesceOwnedSimulator(process.argv[2])
