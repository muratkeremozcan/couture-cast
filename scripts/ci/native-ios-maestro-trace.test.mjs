// Learning path Step 58: Production status and nightly health.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-58-production-status-and-nightly-health
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import vm from 'node:vm'
import {
  iosDriverGlobalArgs,
  iosDriverTestArgs,
  recordIosDriverFlow,
} from './native-ios-maestro-driver.mjs'
import {
  maestroFlowProgress,
  shareCardApiRows,
  recordIosCommandTimings,
  recordIosFlowProgress,
  captureIosTimeoutHierarchy,
  readIosAppProcess,
  TIMEOUT_HIERARCHY_FILE,
  openerGeometry,
  expoGoScreenSummary,
  readIosAppLogSummary,
  readIosOpenerTrace,
  inputSurface,
  communityPreferenceApiRows,
  recordIosHostSample,
  scheduleIosInFlowSample,
  scrollPath,
  summarizeAppLog,
  failedStepHierarchy,
  systemSurfaceSummary,
  logSize,
  maestroLogCommands,
  outfitOpenerTapAttempts,
  recordIosOpenerTapAttempts,
  OPENER_TAP_OUTCOMES,
  slowMaestroCommands,
} from './native-ios-maestro-trace.mjs'

const row = (
  name,
  duration,
  status = 'COMPLETED',
  selector = { textRegex: 'private' }
) => ({
  metadata: {
    status,
    duration,
    sequenceNumber: 3,
    depth: 0,
    evaluatedCommand: { [name]: { selector } },
  },
})
const outputWith = (t, rows) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'cc68-maestro-trace-'))
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }))
  fs.mkdirSync(path.join(directory, 'run'))
  fs.writeFileSync(path.join(directory, 'run', 'commands.json'), JSON.stringify(rows))
  return directory
}

test('only slow commands are kept, by name, status and duration without selectors', (t) => {
  const output = outputWith(t, [
    row('extendedWaitUntilCommand', 14210),
    row('tapOnElement', 80),
    row('bad name!', 2000, 'ODD'),
  ])
  const slow = slowMaestroCommands(output)
  assert.deepEqual(
    slow.map((c) => [c.name, c.status, c.durationMs]),
    [
      ['extendedWaitUntilCommand', 'COMPLETED', 14210],
      ['unknown', 'UNAVAILABLE', 2000],
    ]
  )
  assert.doesNotMatch(JSON.stringify(slow), /private/)
})

test('the receipt appends flows, is iOS only and survives a missing trace', (t) => {
  const output = outputWith(t, [row('extendedWaitUntilCommand', 5000)])
  const directory = outputWith(t, [])
  recordIosCommandTimings({ platform: 'ios', flow: 'a.yaml', output, directory })
  recordIosCommandTimings({
    platform: 'ios',
    flow: 'b.yaml',
    output: path.join(output, 'missing'),
    directory,
  })
  assert.equal(
    recordIosCommandTimings({ platform: 'android', flow: 'c.yaml', output, directory }),
    null
  )
  const record = JSON.parse(
    fs.readFileSync(path.join(directory, 'native-ios-flow-command-timings.json'))
  )
  assert.deepEqual(
    record.flows.map((f) => [f.flow, f.commands.length]),
    [
      ['a.yaml', 1],
      ['b.yaml', 0],
    ]
  )
})

const L = 'maestro.cli.runner.MaestroCommandRunner.runCommands$lambda$0'
const stamped = (time, text) => `${time} [ INFO] ${L}: ${text}`
const killedLog = [
  '14:00:00.000 [ INFO] maestro.cli.runner.TestRunner.runSingle: Running flow open-post.yaml...',
  stamped('14:00:01.000', 'Tap on id: tab-community RUNNING'),
  stamped('14:00:03.500', 'Tap on id: tab-community COMPLETED'),
  stamped('14:00:04.000', 'Swipe from (50%,45%) to (50%,80%) RUNNING'),
  stamped('14:00:06.000', 'Swipe from (50%,45%) to (50%,80%) COMPLETED'),
  stamped('14:00:07.000', 'Swipe from (50%,45%) to (50%,80%) RUNNING'),
  stamped('14:00:09.000', 'Swipe from (50%,45%) to (50%,80%) COMPLETED'),
  stamped('14:00:10.000', 'Run flow when visible "Maria Private" SKIPPED'),
  stamped('14:02:00.000', 'Swipe from (50%,75%) to (50%,40%) RUNNING'),
  'a stack trace line that is not a command line',
].join('\n')

test('a killed flow shows which commands ran, how often and where it stopped, without label text', () => {
  const progress = maestroFlowProgress(killedLog)
  assert.equal(progress.commandLines, 8)
  assert.deepEqual(progress.last, { verb: 'Swipe from', status: 'RUNNING' })
  assert.equal(progress.spanSeconds, 119)
  assert.deepEqual(
    progress.verbs.find((v) => v.verb === 'Swipe from' && v.status === 'COMPLETED'),
    { verb: 'Swipe from', status: 'COMPLETED', count: 2 }
  )
  assert.doesNotMatch(JSON.stringify(progress), /Maria|Private|50%|tab-community/)
  assert.deepEqual(maestroFlowProgress(undefined), {
    commandLines: 0,
    verbs: [],
    last: null,
    spanSeconds: null,
  })
})

// The rapid watermark hold deadline kills Maestro mid-flow, before it writes commands.json.
const heldKilledLog = [
  stamped('23:59:58.000', 'Run rapid-watermark-control.js RUNNING'),
  stamped('23:59:58.120', 'Run rapid-watermark-control.js COMPLETED'),
  stamped('23:59:58.121', 'Tap on id: outfit-share-card-open, Index: 0 RUNNING'),
  stamped('23:59:58.200', 'Tap on id: outfit-share-card-open, Index: 0 metadata x(y)'),
  stamped('00:00:01.021', 'Tap on id: outfit-share-card-open, Index: 0 COMPLETED'),
  stamped('00:00:01.022', 'Assert that "Avery Private" is visible RUNNING'),
  stamped('00:00:01.270', 'Assert that "Avery Private" is visible COMPLETED'),
  stamped('00:00:01.271', 'Tap on id: share-card-watermark RUNNING'),
  stamped('00:00:03.771', 'Tap on id: share-card-watermark RUNNING'),
].join('\n')

test('a killed flow keeps each command it ran and its cost from the progressive log', () => {
  assert.deepEqual(maestroLogCommands(heldKilledLog, 0), [
    { sequence: 0, depth: 0, name: 'Run rapid', status: 'COMPLETED', durationMs: 120 },
    { sequence: 1, depth: 0, name: 'Tap on id', status: 'COMPLETED', durationMs: 2900 },
    { sequence: 2, depth: 0, name: 'Assert that', status: 'COMPLETED', durationMs: 248 },
    // The same label opened twice before the kill: both stay open at the last line.
    { sequence: 3, depth: 0, name: 'Tap on id', status: 'RUNNING', durationMs: 2500 },
    { sequence: 4, depth: 1, name: 'Tap on id', status: 'RUNNING', durationMs: 0 },
  ])
  assert.deepEqual(
    maestroLogCommands(heldKilledLog).map((c) => c.durationMs),
    [2900, 2500]
  )
  assert.doesNotMatch(JSON.stringify(maestroLogCommands(heldKilledLog, 0)), /Avery/)
  assert.deepEqual(maestroLogCommands(undefined), [])
})

test('a flow killed before its command trace falls back to its progressive log', (t) => {
  const directory = outputWith(t, [])
  const killed = path.join(directory, 'killed')
  fs.mkdirSync(killed)
  const traced = outputWith(t, [row('tapOnElement', 1500)])
  recordIosCommandTimings({
    platform: 'ios',
    flow: 'held.yaml',
    output: killed,
    directory,
    minMs: 0,
    maestroLog: heldKilledLog,
  })
  // A written trace wins over the log, and an absent log keeps the empty trace.
  recordIosCommandTimings({
    platform: 'ios',
    flow: 'traced.yaml',
    output: traced,
    directory,
    minMs: 0,
    maestroLog: heldKilledLog,
  })
  recordIosCommandTimings({
    platform: 'ios',
    flow: 'quiet.yaml',
    output: killed,
    directory,
  })
  const record = JSON.parse(
    fs.readFileSync(path.join(directory, 'native-ios-flow-command-timings.json'))
  )
  assert.deepEqual(
    record.flows.map((f) => [f.flow, f.source ?? 'commands', f.commands.length]),
    [
      ['held.yaml', 'maestro-log', 5],
      ['traced.yaml', 'commands', 1],
      ['quiet.yaml', 'commands', 0],
    ]
  )
})

test('failed iOS flows append their progress and other platforms record nothing', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'cc68-flow-progress-'))
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }))
  const lines = []
  recordIosFlowProgress({
    platform: 'ios',
    flow: 'maestro/story68/open-post.yaml',
    maestroLog: killedLog,
    directory,
    report: (line) => lines.push(line),
  })
  assert.equal(
    recordIosFlowProgress({
      platform: 'android',
      flow: 'x',
      maestroLog: killedLog,
      directory,
    }),
    null
  )
  const record = JSON.parse(
    fs.readFileSync(path.join(directory, 'native-ios-flow-progress.json'))
  )
  assert.equal(record.failedFlows.length, 1)
  assert.equal(record.failedFlows[0].flow, 'maestro/story68/open-post.yaml')
  assert.match(lines[0], /iosFlowProgress/)
})

test('a failing progress record or report never throws into the flow failure path', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'cc68-flow-progress-'))
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }))
  const throwing = () => {
    throw new Error('console closed')
  }
  assert.doesNotThrow(() =>
    recordIosFlowProgress({
      platform: 'ios',
      flow: 'f',
      maestroLog: killedLog,
      directory,
      report: throwing,
    })
  )
  assert.doesNotThrow(() =>
    recordIosFlowProgress({
      platform: 'ios',
      flow: 'f',
      maestroLog: killedLog,
      directory: path.join(directory, 'missing', 'deeper'),
      report: () => undefined,
    })
  )
})

test('share-card API rows keep only path, method, status and duration of share-card requests', () => {
  const log = [
    JSON.stringify({
      path: '/api/v1/share-cards/prepare',
      method: 'POST',
      statusCode: 200,
      durationMs: 812,
      userId: 'u-secret',
    }),
    JSON.stringify({
      path: '/api/v1/community/feed',
      method: 'GET',
      statusCode: 200,
      durationMs: 5,
    }),
    JSON.stringify({
      path: '/api/v1/share-cards/prepare?x=Maria',
      method: 'POST',
      statusCode: 429,
      durationMs: 3,
      body: 'Private',
    }),
    'not json',
    JSON.stringify({
      path: '/api/v1/share-cards/prepare',
      method: 'TRACE',
      statusCode: 'x',
      durationMs: 1.5,
    }),
  ].join('\n')
  const rows = shareCardApiRows(log)
  assert.deepEqual(rows, [
    { path: '/api/v1/share-cards/prepare', method: 'POST', status: 200, ms: 812 },
    { path: '/api/v1/share-cards/prepare_x_Maria', method: 'POST', status: 429, ms: 3 },
    { path: '/api/v1/share-cards/prepare', method: 'OTHER', status: null, ms: null },
  ])
  assert.doesNotMatch(JSON.stringify(rows), /secret|Private|userId/)
  assert.equal(shareCardApiRows(undefined).length, 0)
  assert.equal(shareCardApiRows(log, 1).length, 1)
})

test('a failed flow record carries the recent share-card API rows from the API log tail', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'cc68-flow-progress-api-'))
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }))
  const apiLogFile = path.join(directory, 'api.log')
  fs.writeFileSync(
    apiLogFile,
    JSON.stringify({
      path: '/api/v1/share-cards/prepare',
      method: 'POST',
      statusCode: 503,
      durationMs: 20100,
    }) + '\n'
  )
  const entry = recordIosFlowProgress({
    platform: 'ios',
    flow: 'maestro/story68/open-outfit.yaml',
    maestroLog: killedLog,
    directory,
    apiLogFile,
    report: () => undefined,
  })
  assert.deepEqual(entry.shareCardApi, [
    { path: '/api/v1/share-cards/prepare', method: 'POST', status: 503, ms: 20100 },
  ])
  const missing = recordIosFlowProgress({
    platform: 'ios',
    flow: 'f',
    maestroLog: killedLog,
    directory,
    apiLogFile: path.join(directory, 'absent.log'),
    report: () => undefined,
  })
  assert.deepEqual(missing.shareCardApi, [])
})

test('a failed flow record excludes API rows written before the flow began', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'cc68-flow-progress-since-'))
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }))
  const apiLogFile = path.join(directory, 'api.log')
  const row = (statusCode) =>
    JSON.stringify({
      path: '/api/v1/share-cards/prepare',
      method: 'POST',
      statusCode,
      durationMs: 5,
    }) + '\n'
  assert.equal(logSize(apiLogFile), 0)
  fs.writeFileSync(apiLogFile, row(200))
  const fromByte = logSize(apiLogFile)
  const record = (apiLogFromByte) =>
    recordIosFlowProgress({
      platform: 'ios',
      flow: 'maestro/story68/open-outfit.yaml',
      maestroLog: killedLog,
      directory,
      apiLogFile,
      apiLogFromByte,
      report: () => undefined,
    }).shareCardApi
  assert.deepEqual(record(fromByte), [])
  fs.appendFileSync(apiLogFile, row(503))
  assert.deepEqual(
    record(fromByte).map((entry) => entry.status),
    [503]
  )
  assert.deepEqual(
    record(0).map((entry) => entry.status),
    [200, 503]
  )
})

const alertTree = {
  attributes: { class: 'Root' },
  children: [
    {
      attributes: { text: '"CoutureCast" Would Like to Add to Your Photos' },
      children: [
        { attributes: { text: 'Allow' }, children: [] },
        { attributes: { accessibilityText: 'Don\u2019t Allow' }, children: [] },
        { attributes: { text: 'Private caption 50%' }, children: [] },
      ],
    },
    { attributes: { 'resource-id': 'share-card-save' }, children: [] },
  ],
}

test('the failure summary is closed: counts, listed alert buttons, flags and Apple ids only', () => {
  const summary = systemSurfaceSummary(alertTree)
  assert.deepEqual(summary, {
    nodeCount: 6,
    topLevelCount: 2,
    alertButtons: ["Don't Allow", 'Allow'].sort(),
    permissionTextSeen: true,
    appleResourceIds: [],
    breadcrumbSeen: false,
    returnLinkSeen: false,
  })
  assert.doesNotMatch(JSON.stringify(summary), /Private|caption|50%|share-card-save/)
  const quiet = systemSurfaceSummary({
    attributes: {},
    children: [{ attributes: { text: 'Save to photos' }, children: [] }],
  })
  assert.deepEqual(quiet.alertButtons, [])
  assert.equal(quiet.permissionTextSeen, false)
  assert.equal(systemSurfaceSummary(null), null)
})

test('the failed step hierarchy is read from its Maestro artifact and nothing else', (t) => {
  const output = fs.mkdtempSync(path.join(os.tmpdir(), 'cc68-hierarchy-'))
  t.after(() => fs.rmSync(output, { recursive: true, force: true }))
  assert.equal(failedStepHierarchy(output), null)
  fs.mkdirSync(path.join(output, 'screen-hierarchy'))
  fs.writeFileSync(
    path.join(output, 'screen-hierarchy/failure.json'),
    JSON.stringify(alertTree)
  )
  fs.writeFileSync(
    path.join(output, 'commands.json'),
    JSON.stringify([
      { command: {}, metadata: { status: 'COMPLETED', artifacts: [] } },
      {
        command: {},
        metadata: {
          status: 'FAILED',
          artifacts: [
            { type: 'SCREEN_HIERARCHY', path: '../outside.json' },
            { type: 'SCREEN_HIERARCHY', path: '/abs/failure.json' },
            { type: 'SCREEN_HIERARCHY', path: 'screen-hierarchy/failure.json' },
          ],
        },
      },
    ])
  )
  assert.deepEqual(failedStepHierarchy(output), alertTree)
})

test('host samples run the evidence script with the label and never throw', () => {
  const calls = []
  const lines = []
  const ok = recordIosHostSample('locale-loop', {
    root: '/r',
    spawn: (binary, args, options) => {
      calls.push({ binary, args, options })
      return { status: 0 }
    },
    report: (line) => lines.push(line),
  })
  assert.equal(ok, true)
  assert.deepEqual(calls[0].args, [
    'scripts/ci/native-host-evidence.mjs',
    'sample',
    'locale-loop',
    '--platform',
    'ios',
  ])
  assert.equal(calls[0].options.cwd, '/r')
  assert.equal(
    recordIosHostSample('flow-failure', {
      spawn: () => ({ status: 3 }),
      report: (line) => lines.push(line),
    }),
    false
  )
  assert.match(lines[0], /hostSampleFailure.*flow-failure.*3/)
  assert.equal(
    recordIosHostSample('flow-failure', {
      spawn: () => {
        throw new Error('boom')
      },
    }),
    false
  )
})

test('a failed flow with its output directory samples the host first and records the surface', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'cc68-flow-surface-'))
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }))
  const labels = []
  const entry = recordIosFlowProgress({
    platform: 'ios',
    flow: 'maestro/story68/permanent.yaml',
    maestroLog: killedLog,
    directory,
    output: directory,
    spawn: (binary, args) => {
      labels.push(args[2])
      return { status: 0 }
    },
    report: () => undefined,
  })
  assert.deepEqual(labels, ['flow-failure'])
  assert.equal(entry.hostSampled, true)
  assert.equal(entry.systemSurface, null)
})

test('the runner samples the host in the locale loop and hands the failure path its output directory', () => {
  const runner = fs.readFileSync(
    new URL('../run-story68-native.mjs', import.meta.url),
    'utf8'
  )
  assert.match(
    runner,
    /activeLocale = locale\n\s+if \(platform === 'ios'\) recordIosHostSample\('locale-loop', \{ root \}\)\n\s+maestro\('maestro\/story65\/set-locale\.yaml'/
  )
  assert.match(
    runner,
    /apiLogFromByte,\n\s+output,\n\s+root,\n\s+device,\n\s+appId,\n\s+\}\)/
  )
})

const realLayout = new URL('./fixtures/maestro-failed-step/', import.meta.url)

test('a real Maestro artifact layout (failed assertCondition, screen-hierarchy subdirectory) yields a non-null surface', (t) => {
  // The fixture keeps the real FAILED row and a real COMPLETED row verbatim, the real artifact
  // paths, and a pruned copy of the real hierarchy file. Run 23 recorded null on this shape.
  const output = fs.mkdtempSync(path.join(os.tmpdir(), 'cc68-real-layout-'))
  t.after(() => fs.rmSync(output, { recursive: true, force: true }))
  fs.cpSync(realLayout, output, { recursive: true })
  const hierarchy = failedStepHierarchy(output)
  assert.notEqual(hierarchy, null)
  const summary = systemSurfaceSummary(hierarchy)
  assert.ok(summary.nodeCount > 10, String(summary.nodeCount))
  assert.ok(summary.topLevelCount >= 1)
  assert.deepEqual(summary.alertButtons, [])
  assert.equal(summary.permissionTextSeen, false)
  const lines = []
  const entry = recordIosFlowProgress({
    platform: 'ios',
    flow: 'maestro/story68/community-draft-background-ios.yaml',
    maestroLog: killedLog,
    directory: output,
    output,
    spawn: () => ({ status: 0 }),
    report: (line) => lines.push(line),
  })
  assert.deepEqual(entry.systemSurface, summary)
  assert.match(lines.at(-1), /"systemSurface":\{"nodeCount":\d+/)
})

test('an in-flow sample is scheduled detached, after the delay, for the named flow', () => {
  const calls = []
  const started = scheduleIosInFlowSample('maestro/story68/cancel.yaml', {
    root: '/work',
    seconds: 30,
    spawn: (binary, args, options) => {
      calls.push({ binary, args, options })
      return { unref: () => calls.push('unref') }
    },
  })
  assert.equal(started, true)
  assert.equal(calls[0].binary, '/bin/sh')
  assert.deepEqual(calls[0].args.slice(0, 5), [
    '-c',
    'sleep "$1"; shift; exec "$@"',
    'sh',
    '30',
    process.execPath,
  ])
  assert.deepEqual(calls[0].args.slice(5), [
    'scripts/ci/native-host-evidence.mjs',
    'sample',
    'in-flow',
    '--flow',
    'maestro/story68/cancel.yaml',
    '--platform',
    'ios',
  ])
  assert.equal(calls[0].options.detached, true)
  assert.equal(calls[0].options.stdio, 'ignore')
  assert.equal(calls[1], 'unref')
  assert.equal(
    scheduleIosInFlowSample('maestro/x.yaml', {
      platform: 'android',
      spawn: () => {
        throw new Error('android never samples')
      },
    }),
    false
  )
  assert.equal(
    scheduleIosInFlowSample('maestro/x.yaml', {
      spawn: () => {
        throw new Error('no shell')
      },
    }),
    false
  )
})

test('the runner schedules the in-flow sample for every iOS flow before Maestro starts', () => {
  const runner = fs.readFileSync(
    new URL('../run-story68-native.mjs', import.meta.url),
    'utf8'
  )
  assert.match(
    runner,
    /scheduleIosInFlowSample\(flow, \{ platform, root \}\)\n\s+const result = withNativeTransport/
  )
})

// Node shape and bounds format as Maestro stores them. The opener and tab-home frames are the
// values of run 27 (points). The header fixture overlaps the opener to exercise diagnostics.
const node = (id, bounds, children = []) => ({
  attributes: { 'resource-id': id, bounds },
  children,
})
const screen = (...nodes) => ({ children: [node('root', '[0,0][402,874]', nodes)] })
const HEADER = node('app-top-bar', '[0,106][402,162]')
const TAB = node('tab-home', '[0,784][33,802]')

test('the opener geometry names the bar a tap centre would land on', () => {
  const covered = openerGeometry(
    screen(node('outfit-share-card-open', '[16,117][386,165]'), HEADER, TAB)
  )
  assert.deepEqual(covered, {
    header: [0, 106, 402, 162],
    opener: [16, 117, 386, 165],
    tab: [0, 784, 33, 802],
    centreCoveredBy: 'header',
  })
  const clear = openerGeometry(
    screen(node('outfit-share-card-open', '[16,351][386,399]'), HEADER, TAB)
  )
  assert.equal(clear.centreCoveredBy, null)
  const lowered = openerGeometry(
    screen(
      node('outfit-share-card-open', '[16,770][386,818]'),
      HEADER,
      node('tab-home', '[0,784][33,802]')
    )
  )
  assert.equal(lowered.centreCoveredBy, 'tab')
  assert.equal(openerGeometry(screen(HEADER, TAB)), null)
  assert.equal(openerGeometry(null), null)
  assert.equal(openerGeometry(screen(node('outfit-share-card-open', 'not bounds'))), null)
})

test('the scroll path lists the swipes and scrolls with status and the element top at each try', (t) => {
  const output = fs.mkdtempSync(path.join(os.tmpdir(), 'cc68-scroll-'))
  t.after(() => fs.rmSync(output, { recursive: true, force: true }))
  fs.mkdirSync(path.join(output, 'a'))
  fs.writeFileSync(
    path.join(output, 'a', 'commands.json'),
    JSON.stringify([
      { command: { tapOnElement: {} }, metadata: { status: 'COMPLETED' } },
      { command: { swipeCommand: {} }, metadata: { status: 'COMPLETED' } },
      { command: { swipeCommand: {} }, metadata: { status: 'COMPLETED' } },
      { command: { scrollUntilVisible: {} }, metadata: { status: 'COMPLETED' } },
      { command: { scrollCommand: {} }, metadata: { status: 'FAILED' } },
    ])
  )
  const log = [
    'Scrolling try count: 0, DeviceWidth: 402, DeviceWidth: 874',
    'Element bounds: Bounds(x=16, y=351, width=370, height=48)',
    'Element bounds: Bounds(x=16, y=117, width=370, height=48)',
  ].join('\n')
  assert.deepEqual(scrollPath(output, log), {
    steps: [
      { kind: 'swipe', status: 'COMPLETED' },
      { kind: 'swipe', status: 'COMPLETED' },
      { kind: 'scrollUntilVisible', status: 'COMPLETED' },
      { kind: 'scroll', status: 'FAILED' },
    ],
    elementTops: [351, 117],
  })
  assert.deepEqual(scrollPath('/nonexistent', ''), { steps: [], elementTops: [] })
})

// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-103-repair-mobile-nightly-home-and-share-witnesses
test('the opener trace is read from the app container and reduced to closed names', (t) => {
  const container = fs.mkdtempSync(path.join(os.tmpdir(), 'cc68-container-'))
  t.after(() => fs.rmSync(container, { recursive: true, force: true }))
  fs.mkdirSync(path.join(container, 'Documents'))
  fs.writeFileSync(
    path.join(container, 'Documents', 'cc68-opener-trace.json'),
    JSON.stringify({
      version: 1,
      events: [
        { e: 'press', t: 10.4 },
        { e: 'state-open', t: 14 },
        { e: 'secret-token', t: 15 },
        { e: 'composer-prepare', t: -1 },
        { e: 'composer-cached', t: 20 },
        { e: 'signin-email-focus', t: 25 },
        { e: 'signin-request-press', t: 26, n: 30 },
        { e: 'signin-request-press', t: 27, n: 'person@private.invalid' },
        { e: 'signin-request-unavailable', t: 28 },
        { e: 'signin-request-ok', t: 29 },
        { e: 'signin-code-change', t: 30, n: 6 },
        { e: 'signin-code-change', t: 31, n: '123456' },
        { e: 'signin-verify-press', t: 32, n: 250 },
        { e: 'signin-verify-unavailable', t: 33 },
        { e: 'prefs-token-null', t: 34 },
        { e: 'prefs-loaded', t: 35, n: 3 },
        { e: 'today-details-collapsed-eligible', t: 36 },
        { e: 'today-details-press-collapsed', t: 37 },
        { e: 'today-details-expanded-eligible', t: 38, n: 42, user: 'private' },
        { e: 'today-details-expanded-synthetic-id', t: 39 },
      ],
    })
  )
  const calls = []
  const spawn = (binary, args) => {
    calls.push([binary, ...args])
    return { status: 0, stdout: `${container}\n` }
  }
  assert.deepEqual(readIosOpenerTrace({ device: 'DEV', appId: 'app.id', spawn }), [
    { event: 'press', ms: 10 },
    { event: 'state-open', ms: 14 },
    { event: 'composer-cached', ms: 20 },
    { event: 'signin-email-focus', ms: 25 },
    { event: 'signin-request-press', ms: 26, length: 30 },
    { event: 'signin-request-press', ms: 27 },
    { event: 'signin-request-unavailable', ms: 28 },
    { event: 'signin-request-ok', ms: 29 },
    { event: 'signin-code-change', ms: 30, length: 6 },
    { event: 'signin-code-change', ms: 31 },
    { event: 'signin-verify-press', ms: 32 },
    { event: 'signin-verify-unavailable', ms: 33 },
    { event: 'prefs-token-null', ms: 34 },
    { event: 'prefs-loaded', ms: 35, length: 3 },
    { event: 'today-details-collapsed-eligible', ms: 36 },
    { event: 'today-details-press-collapsed', ms: 37 },
    { event: 'today-details-expanded-eligible', ms: 38 },
  ])
  assert.deepEqual(calls[0], [
    'xcrun',
    'simctl',
    'get_app_container',
    'DEV',
    'app.id',
    'data',
  ])
  assert.equal(
    readIosOpenerTrace({ device: 'DEV', appId: 'app.id', spawn: () => ({ status: 1 }) }),
    null
  )
  assert.equal(
    readIosOpenerTrace({
      device: 'DEV',
      appId: 'app.id',
      spawn: () => ({ status: 0, stdout: '/nonexistent\n' }),
    }),
    null
  )
})

const realLog = fs.readFileSync(
  new URL('./fixtures/app-log/real-log-show.ndjson', import.meta.url),
  'utf8'
)

test('the app log summary counts levels in real log show ndjson and keeps no text', () => {
  const rows = realLog
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line))
  const expected = (type) => rows.filter((row) => row.messageType === type).length
  const summary = summarizeAppLog(realLog)
  assert.deepEqual(summary, {
    lines: expected('Default') + expected('Error') + expected('Fault'),
    error: expected('Error'),
    fault: expected('Fault'),
    jsException: 0,
  })
  assert.ok(
    summary.error > 0 && summary.fault > 0,
    'the real sample has error and fault rows'
  )
  const withException = `${realLog}\n${JSON.stringify({ messageType: 'Error', eventMessage: 'Unhandled JS Exception: boom' })}\nnot json\n`
  assert.equal(summarizeAppLog(withException).jsException, 1)
  assert.deepEqual(Object.keys(summary), ['lines', 'error', 'fault', 'jsException'])
  assert.deepEqual(summarizeAppLog(''), { lines: 0, error: 0, fault: 0, jsException: 0 })
})

test('the app log query is bounded to the app process and the last minute', () => {
  const calls = []
  const summary = readIosAppLogSummary({
    device: 'DEV',
    spawn: (binary, args, options) => {
      calls.push({ binary, args, options })
      return { status: 0, stdout: realLog }
    },
  })
  assert.ok(summary.lines > 0)
  assert.deepEqual(calls[0].args, [
    'simctl',
    'spawn',
    'DEV',
    'log',
    'show',
    '--last',
    '60s',
    '--style',
    'ndjson',
    '--predicate',
    'process == "CoutureCastStory68"',
  ])
  assert.equal(calls[0].options.timeout, 30000)
  assert.equal(
    readIosAppLogSummary({ device: 'DEV', spawn: () => ({ status: 1, stdout: '' }) }),
    null
  )
})

test('an Expo Go flow reads the Expo Go process log and every other flow the dev client log', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'cc68-flow-progress-'))
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }))
  const predicates = []
  const spawn = (binary, args) => {
    const at = args.indexOf('--predicate')
    if (at !== -1) predicates.push(args[at + 1])
    return { status: 1, stdout: '' }
  }
  for (const appId of ['host.exp.Exponent', 'com.couturecast.story68'])
    recordIosFlowProgress({
      platform: 'ios',
      flow: 'maestro/story68/expo-go-open.yaml',
      maestroLog: killedLog,
      directory,
      device: 'DEV',
      appId,
      spawn,
      report: () => undefined,
    })
  assert.deepEqual(predicates, [
    'process == "Expo Go"',
    'process == "CoutureCastStory68"',
  ])
})

test('an Expo Go screen is named by flags and counts, never by its text', () => {
  const screen = (...texts) => ({
    attributes: {},
    children: texts.map((text) => ({ attributes: { text }, children: [] })),
  })
  const flags = (hierarchy) => {
    const { nodeCount, textNodes, ...seen } = expoGoScreenSummary(hierarchy)
    return { nodeCount, textNodes, on: Object.keys(seen).filter((key) => seen[key]) }
  }
  assert.deepEqual(
    flags(screen('Something went wrong', 'Reload', 'private stack frame')),
    {
      nodeCount: 4,
      textNodes: 3,
      on: ['error', 'retry'],
    }
  )
  assert.deepEqual(flags(screen('Opening exp://127.0.0.1:8089', 'Downloading 45%')).on, [
    'loading',
  ])
  assert.deepEqual(flags(screen('Development servers', 'Expo Go')).on, ['projectList'])
  assert.deepEqual(flags(screen('This is the developer menu.')).on, ['developerMenu'])
  assert.deepEqual(flags(screen('Project is incompatible with this version')).on, [
    'incompatible',
  ])
  assert.equal(expoGoScreenSummary(null), null)
  assert.doesNotMatch(
    JSON.stringify(expoGoScreenSummary(screen('private stack frame', 'exp://127.0.0.1'))),
    /private|exp:/
  )
})

test('only an Expo Go flow carries the Expo Go screen record', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'cc68-flow-progress-'))
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }))
  for (const appId of ['host.exp.Exponent', 'com.couturecast.story68'])
    recordIosFlowProgress({
      platform: 'ios',
      flow: 'maestro/story68/expo-go-open.yaml',
      maestroLog: killedLog,
      directory,
      appId,
      report: () => undefined,
    })
  const [expoGo, devClient] = JSON.parse(
    fs.readFileSync(path.join(directory, 'native-ios-flow-progress.json'))
  ).failedFlows
  assert.ok('expoGoScreen' in expoGo)
  assert.equal(expoGo.expoGoScreen, null)
  assert.ok(!('expoGoScreen' in devClient))
})

const field = (attributes, extra = {}) => ({ attributes, children: [], ...extra })

test('the input surface reports the code field flags and length, never a character', () => {
  const hierarchy = {
    attributes: {},
    children: [
      field({ 'resource-id': 'other', text: 'Private Person person@private.invalid' }),
      field(
        { 'resource-id': 'signin-code-input', text: '493817', enabled: 'true' },
        { focused: true }
      ),
    ],
  }
  const surface = inputSurface(hierarchy)
  assert.deepEqual(surface, {
    codeInput: { focused: true, enabled: true, textLength: 6 },
    emailInput: null,
    submit: null,
    focusedNodeCount: 1,
  })
  const text = JSON.stringify(surface)
  assert.ok(!/493817|Private|person@/.test(text))
})

test('the input surface tells an unfocused empty field from an absent one', () => {
  assert.deepEqual(
    inputSurface({
      attributes: {},
      children: [field({ 'resource-id': 'signin-code-input', enabled: 'true' })],
    }),
    {
      codeInput: { focused: false, enabled: true, textLength: 0 },
      emailInput: null,
      submit: null,
      focusedNodeCount: 0,
    }
  )
  assert.deepEqual(inputSurface({ attributes: {}, children: [] }), {
    codeInput: null,
    emailInput: null,
    submit: null,
    focusedNodeCount: 0,
  })
  assert.equal(inputSurface(null), null)
})

// Nightly run 44532964440 shard 3: Send tapped, no code request, and no field state published.
test('the input surface reports the email field and Send state, never the address', () => {
  const address = 'story65-real-0f4c@example.test'
  const screen = (emailChildren, submitEnabled) => ({
    attributes: {},
    children: [
      field({ text: 'Email' }),
      field(
        { 'resource-id': 'signin-email-input', enabled: 'true' },
        { children: emailChildren }
      ),
      field({ 'resource-id': 'signin-submit', enabled: String(submitEnabled) }),
    ],
  })
  // The address and the focus on the testID node's child, as iOS can report them.
  const typed = inputSurface(screen([field({ text: address }, { focused: true })], false))
  assert.deepEqual(typed, {
    codeInput: null,
    emailInput: { focused: true, enabled: true, textLength: address.length },
    submit: { enabled: false },
    focusedNodeCount: 1,
  })
  assert.ok(!/story65|example|0f4c/.test(JSON.stringify(typed)))
  // An address that missed the field: empty and unfocused, Send disabled by the empty state.
  assert.deepEqual(inputSurface(screen([], false)), {
    codeInput: null,
    emailInput: { focused: false, enabled: true, textLength: 0 },
    submit: { enabled: false },
    focusedNodeCount: 0,
  })
  // A full field beside an enabled Send: the tap never reached the app.
  assert.deepEqual(inputSurface(screen([field({ text: address })], true)).submit, {
    enabled: true,
  })
})

test('community preference rows keep phase, method, status and duration only', () => {
  const line = (extra) =>
    JSON.stringify({
      path: '/api/v1/community/notification-preferences',
      method: 'GET',
      ...extra,
    })
  const log = [
    line({ message: 'request_received' }),
    line({
      message: 'request_failed',
      statusCode: 503,
      durationMs: 2195,
      userId: 'cc68-native-secret',
    }),
    JSON.stringify({ path: '/api/v1/share-cards/x', method: 'GET', statusCode: 200 }),
    JSON.stringify({ path: '/x/notification-preferences', method: 'TRACE' }),
    'not json',
  ].join('\n')
  const rows = communityPreferenceApiRows(log)
  assert.deepEqual(rows, [
    { phase: 'received', method: 'GET', status: null, ms: null },
    { phase: 'failed', method: 'GET', status: 503, ms: 2195 },
    { phase: 'other', method: 'OTHER', status: null, ms: null },
  ])
  assert.ok(!JSON.stringify(rows).includes('secret'))
})

test('the request phase is read from own names only, so inherited property names stay other', () => {
  const line = (message) =>
    JSON.stringify({
      path: '/api/v1/community/notification-preferences',
      method: 'GET',
      message,
    })
  const rows = communityPreferenceApiRows(
    ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'request_completed']
      .map(line)
      .join('\n')
  )
  assert.deepEqual(
    rows.map((row) => row.phase),
    ['other', 'other', 'other', 'other', 'completed']
  )
})

test('the system surface records Apple resource ids, the breadcrumb and a return link, and nothing the app owns', () => {
  const node = (attributes, children = []) => ({ attributes, children })
  const summary = systemSurfaceSummary(
    node({}, [
      node({ 'resource-id': 'com.apple.settings.general', text: 'General' }),
      node({ 'resource-id': 'com.apple.settings.siri' }),
      node({ 'resource-id': 'breadcrumb', text: 'Return to CoutureCast Story68' }),
      node({ 'resource-id': 'garment-tile-8F3C6A1E-1B2D-4C5E-9A7B-0123456789AB' }),
      node({ 'resource-id': 'com.apple.' + 'x'.repeat(70) }),
      node({ 'resource-id': 'share-card-title' }),
    ])
  )
  assert.deepEqual(summary.appleResourceIds, [
    'com.apple.settings.general',
    'com.apple.settings.siri',
  ])
  assert.equal(summary.breadcrumbSeen, true)
  assert.equal(summary.returnLinkSeen, true)
  assert.doesNotMatch(JSON.stringify(summary), /garment|share-card-title|8F3C/)
  const none = systemSurfaceSummary(
    node({}, [node({ 'resource-id': 'share-card-title' })])
  )
  assert.deepEqual(none.appleResourceIds, [])
  assert.equal(none.breadcrumbSeen, false)
  assert.equal(none.returnLinkSeen, false)
})

test('a zero threshold keeps every command of the flow', (t) => {
  const output = outputWith(t, [
    row('tapOnElement', 40),
    row('assertConditionCommand', 700),
  ])
  const directory = outputWith(t, [])
  const entry = recordIosCommandTimings({
    platform: 'ios',
    flow: 'held.yaml',
    output,
    directory,
    minMs: 0,
  })
  assert.deepEqual(
    entry.commands.map((c) => [c.name, c.durationMs]),
    [
      ['tapOnElement', 40],
      ['assertConditionCommand', 700],
    ]
  )
})

// Story 6.15 (Codex RUNS-R3-01): a deadline kill leaves no failed-step artifacts, so the screen
// and the app process at the kill are read after it.
const OWNED_ARGS = [
  '--device',
  'AFA0777F-372A-445A-B8D4-08C287947144',
  '--driver-host-port',
  '17101',
  'hierarchy',
]

test('an iOS deadline kill reads the hierarchy once more and keeps it beside the flow output', (t) => {
  const output = fs.mkdtempSync(path.join(os.tmpdir(), 'cc68-timeout-hierarchy-'))
  t.after(() => fs.rmSync(output, { recursive: true, force: true }))
  const reports = []
  const calls = []
  const hierarchy = {
    attributes: {},
    children: [{ attributes: { resource_id: 'tab-home' } }],
  }
  const read = captureIosTimeoutHierarchy({
    maestroBinary: '/owned/maestro',
    args: OWNED_ARGS,
    output,
    spawn: (binary, args, options) => {
      calls.push({ binary, args, options })
      return { status: 0, stdout: JSON.stringify(hierarchy) }
    },
    report: (line) => reports.push(JSON.parse(line)),
  })
  assert.deepEqual(read, hierarchy)
  assert.deepEqual(calls[0].args, OWNED_ARGS)
  assert.equal(calls[0].options.timeout, 120000)
  assert.deepEqual(
    JSON.parse(fs.readFileSync(path.join(output, TIMEOUT_HIERARCHY_FILE), 'utf8')),
    hierarchy
  )
  assert.equal(reports[0].iosTimeoutHierarchy.exitCode, 0)
  // Without the runner's own argument list nothing is spawned: no bare `hierarchy` call.
  const bare = []
  for (const args of [undefined, ['--device', 'AFA0777F-372A-445A-B8D4-08C287947144']])
    assert.equal(
      captureIosTimeoutHierarchy({
        maestroBinary: '/owned/maestro',
        args,
        output,
        spawn: (binary, spawned) => {
          bare.push(spawned)
          return { status: 0, stdout: '{}' }
        },
        report: () => undefined,
      }),
      null
    )
  assert.deepEqual(bare, [])
  // A failed or unparsable read keeps nothing and never throws.
  for (const result of [
    { status: 1, stdout: '' },
    { status: 0, stdout: 'not json' },
  ]) {
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'cc68-timeout-hierarchy-'))
    t.after(() => fs.rmSync(empty, { recursive: true, force: true }))
    assert.equal(
      captureIosTimeoutHierarchy({
        maestroBinary: '/owned/maestro',
        args: OWNED_ARGS,
        output: empty,
        spawn: () => result,
        report: () => undefined,
      }),
      null
    )
    assert.equal(fs.existsSync(path.join(empty, TIMEOUT_HIERARCHY_FILE)), false)
  }
})

test('the app process comes from launchd as numbers only', () => {
  const list = (rows) => () => ({
    status: 0,
    stdout: ['PID\tStatus\tLabel', ...rows].join('\n'),
  })
  const appId = 'com.couturecast.story68'
  assert.deepEqual(
    readIosAppProcess({
      device: 'D',
      appId,
      spawn: list([
        `4242\t0\tUIKitApplication:${appId}[1a2b][rb-legacy]`,
        '-\t0\tcom.apple.x',
      ]),
    }),
    { running: true, pid: 4242, lastExitStatus: 0 }
  )
  assert.deepEqual(
    readIosAppProcess({
      device: 'D',
      appId,
      spawn: list([`-\t-9\tUIKitApplication:${appId}[1a2b][rb-legacy]`]),
    }),
    { running: false, pid: null, lastExitStatus: -9 }
  )
  assert.deepEqual(
    readIosAppProcess({
      device: 'D',
      appId,
      spawn: list([`1\t0\tUIKitApplication:${appId}.other[x]`]),
    }),
    { running: false }
  )
  assert.equal(
    readIosAppProcess({ device: 'D', appId, spawn: () => ({ status: 1 }) }),
    null
  )
})

test('a killed flow falls back to the after-timeout hierarchy and records its source and the app process', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'cc68-progress-'))
  const output = path.join(directory, 'maestro-ios-1')
  fs.mkdirSync(output)
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }))
  const entry = recordIosFlowProgress({
    platform: 'ios',
    flow: 'maestro/story65/open-app.yaml',
    maestroLog: '',
    directory,
    output,
    device: 'AFA0777F-372A-445A-B8D4-08C287947144',
    appId: 'com.couturecast.story68',
    deadlineKilled: true,
    timeoutHierarchy: {
      attributes: {},
      children: [{ attributes: { 'resource-id': 'breadcrumb' }, children: [] }],
    },
    spawn: (binary, args) =>
      args.includes('launchctl')
        ? { status: 0, stdout: 'PID\tStatus\tLabel\n-\t0\tcom.apple.x' }
        : { status: 1, stdout: '' },
    report: () => undefined,
  })
  assert.equal(entry.hierarchySource, 'after-timeout')
  // The summaries read that hierarchy, not an empty failed step.
  assert.equal(entry.systemSurface.nodeCount, 2)
  assert.deepEqual(entry.appProcess, { running: false })
})

// Codex RUNS-R4-01: the runner's own helper, run with the real driver-argument functions.
function runnerAfterTimeout({ platform, directory, events, terminated = { status: 0 } }) {
  const runner = fs.readFileSync('scripts/run-story68-native.mjs', 'utf8')
  // iosDeadlineKill and afterTimeoutHierarchy, exactly as the runner defines them.
  const start = runner.indexOf('function iosDeadlineKill(')
  const helper = runner.indexOf('function afterTimeoutHierarchy(')
  const end = runner.indexOf('\nfunction ', helper + 1)
  assert.ok(start > 0 && helper > start && end > helper)
  const driverSpawn = (binary) => (binary === 'xcrun' ? terminated : { stdout: '' })
  return vm.runInNewContext(`${runner.slice(start, end)}\nafterTimeoutHierarchy`, {
    platform,
    directory,
    device: 'AFA0777F-372A-445A-B8D4-08C287947144',
    maestroBinary: '/owned/maestro',
    iosDriverGlobalArgs,
    iosDriverTestArgs: (options) => {
      events.push({ step: 'args' })
      return iosDriverTestArgs({ ...options, spawn: driverSpawn })
    },
    recordIosDriverFlow: (options) => {
      events.push({ step: 'driver', ok: options.ok })
      return recordIosDriverFlow({ ...options, spawn: driverSpawn })
    },
    captureIosTimeoutHierarchy: ({ args, output }) => {
      // The args array is built in the vm realm; compare it as plain data.
      events.push({ step: 'capture', args: [...args], output })
      return { attributes: {}, children: [] }
    },
  })
}

test('after an iOS deadline kill the runner stops the failed runner, then reads through the owned port', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'cc68-after-timeout-'))
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }))
  // An earlier flow passed, so the runner was marked reusable.
  recordIosDriverFlow({
    platform: 'ios',
    directory,
    device: 'AFA0777F-372A-445A-B8D4-08C287947144',
    ok: true,
  })
  assert.deepEqual(
    iosDriverTestArgs({
      platform: 'ios',
      directory,
      device: 'AFA0777F-372A-445A-B8D4-08C287947144',
    }),
    ['--no-reinstall-driver']
  )
  const events = []
  const read = runnerAfterTimeout({ platform: 'ios', directory, events })
  const hierarchy = read('ios', { status: null, deadline: { timedOut: true } }, '/out')
  assert.deepEqual(hierarchy, { attributes: {}, children: [] })
  // Stop first, so the read starts one fresh runner on the pinned port. It still passes
  // --no-reinstall-driver: without it Maestro 2.8 kills the runner as the read exits.
  assert.deepEqual(events, [
    { step: 'driver', ok: false },
    { step: 'args' },
    {
      step: 'capture',
      args: [...OWNED_ARGS, '--no-reinstall-driver'],
      output: '/out',
    },
  ])
  for (const [where, result] of [
    ['android', { status: null, deadline: { timedOut: true } }],
    ['ios', { status: 1, deadline: { timedOut: false } }],
    ['ios', { status: 1 }],
  ]) {
    const quiet = []
    assert.equal(
      runnerAfterTimeout({ platform: where, directory, events: quiet })(
        where,
        result,
        '/out'
      ),
      null
    )
    assert.deepEqual(quiet, [])
  }
})

// PR 237 review: a runner that could not be stopped is never read through, and the deadline
// kill keeps its own failure (the read returns null, nothing throws).
test('after an iOS deadline kill a runner stop that did not finish skips the read', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'cc68-after-timeout-'))
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }))
  const events = []
  const read = runnerAfterTimeout({
    platform: 'ios',
    directory,
    events,
    terminated: { error: Object.assign(new Error('x'), { code: 'ETIMEDOUT' }) },
  })
  assert.equal(read('ios', { status: null, deadline: { timedOut: true } }, '/out'), null)
  assert.deepEqual(events, [{ step: 'driver', ok: false }, { step: 'args' }])
})

test('the runner reads the after-timeout hierarchy before it records the failure', () => {
  const runner = fs.readFileSync('scripts/run-story68-native.mjs', 'utf8')
  const body = runner.slice(runner.indexOf('function maestro('))
  const read = body.indexOf(
    'const timeoutHierarchy = afterTimeoutHierarchy(platform, result, output)'
  )
  const progress = body.indexOf('recordIosFlowProgress({\n      timeoutHierarchy,')
  const diagnostics = body.indexOf('recordNativeFlowDiagnostics({')
  const stop = body.indexOf(
    'recordIosDriverFlow({ platform, directory, device, ok: result.status === 0 })'
  )
  assert.ok(read > 0 && progress > read && diagnostics > progress && stop > diagnostics)
  // The deadline itself, not the read's success, reaches both consumers.
  assert.match(body, /const deadlineKilled = iosDeadlineKill\(platform, result\)/)
  assert.match(
    body,
    /recordIosFlowProgress\(\{\n\s+timeoutHierarchy,\n\s+deadlineKilled,/
  )
  assert.match(body, /recordNativeFlowDiagnostics\(\{[^}]*\n\s+deadlineKilled,\n/)
})

// Codex RUNS-R4-02: open-app.yaml retries, so a failed step beside the after-timeout read is an
// earlier attempt's screen.
test("after a deadline kill the after-timeout screen wins over an earlier retry's failed step; otherwise the failed step stands", (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'cc68-precedence-'))
  const output = path.join(directory, 'maestro-ios-1')
  fs.mkdirSync(path.join(output, 'screen-hierarchy'), { recursive: true })
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }))
  const earlier = {
    attributes: {},
    children: [
      { attributes: { 'resource-id': 'breadcrumb' }, children: [] },
      { attributes: {}, children: [] },
    ],
  }
  fs.writeFileSync(
    path.join(output, 'screen-hierarchy/failure.json'),
    JSON.stringify(earlier)
  )
  fs.writeFileSync(
    path.join(output, 'commands.json'),
    JSON.stringify([
      {
        metadata: {
          status: 'FAILED',
          depth: 1,
          sequenceNumber: 3,
          artifacts: [
            { type: 'SCREEN_HIERARCHY', path: 'screen-hierarchy/failure.json' },
          ],
        },
      },
    ])
  )
  const progress = (timeoutHierarchy, deadlineKilled = timeoutHierarchy !== null) =>
    recordIosFlowProgress({
      platform: 'ios',
      flow: 'maestro/story65/open-app.yaml',
      maestroLog: '',
      directory,
      output,
      timeoutHierarchy,
      deadlineKilled,
      spawn: () => ({ status: 1, stdout: '' }),
      report: () => undefined,
    })
  const killed = progress({ attributes: {}, children: [] })
  assert.equal(killed.hierarchySource, 'after-timeout')
  assert.equal(killed.systemSurface.nodeCount, 1)
  assert.equal(killed.earlierRetryHierarchy, true)
  const ordinary = progress(null, false)
  assert.equal(ordinary.hierarchySource, 'failed-step')
  assert.equal(ordinary.systemSurface.nodeCount, 3)
  assert.equal(ordinary.earlierRetryHierarchy, false)
  // Codex RUNS-R5-01: a kill whose after-timeout read failed has no current screen; the earlier
  // retry's failed step never stands in for it.
  const unread = progress(null, true)
  assert.equal(unread.hierarchySource, 'unavailable-after-timeout')
  assert.equal(unread.systemSurface, null)
  assert.equal(unread.earlierRetryHierarchy, true)
})

// tap-outfit-open.yaml retries the opener tap up to four times and passes, so a rise in repeated
// first taps would stay hidden without a count of the tap commands each run started.
const openerRetryLog = [
  stamped('10:00:00.000', 'Run flow tap-outfit-open.yaml RUNNING'),
  stamped('10:00:01.000', 'Tap on id: outfit-share-card-open, Index: 0 RUNNING'),
  stamped('10:00:02.000', 'Tap on id: outfit-share-card-open, Index: 0 COMPLETED'),
  stamped('10:00:10.000', 'Assert that id: share-card-title is visible FAILED'),
  stamped('10:00:11.000', 'Tap on id: outfit-share-card-open RUNNING'),
  stamped('10:00:12.000', 'Tap on id: outfit-share-card-open COMPLETED'),
  stamped('10:00:12.500', 'Tap on id: outfit-share-card-open-later RUNNING'),
  stamped('10:00:13.000', 'Tap on id: share-card-save RUNNING'),
  // A tap command the deadline killed before it completed still counts as an attempt.
  stamped('10:00:14.000', 'Tap on id: outfit-share-card-open RUNNING'),
].join('\n')

test('outfitOpenerTapAttempts counts each opener tap command the progressive log started, and nothing else', () => {
  assert.equal(outfitOpenerTapAttempts(openerRetryLog), 3)
  assert.equal(outfitOpenerTapAttempts(heldKilledLog), 1)
  assert.equal(outfitOpenerTapAttempts(killedLog), 0)
  assert.equal(outfitOpenerTapAttempts(undefined), 0)
})

test('every run records its opener tap attempts with its outcome beside the command timings, and warns on a repeat or a failure', (t) => {
  const output = outputWith(t, [row('tapOnElement', 2000)])
  const directory = outputWith(t, [])
  const lines = []
  const log = (line) => lines.push(line)
  const attempts = (flow, outcome, progressLog) =>
    recordIosOpenerTapAttempts({
      platform: 'ios',
      flow,
      outcome,
      progressLog,
      directory,
      log,
    })
  recordIosCommandTimings({
    platform: 'ios',
    flow: 'open-outfit.yaml',
    output,
    directory,
    log,
  })
  attempts('open-outfit.yaml', 'passed', openerRetryLog)
  attempts(
    'preparing-cancel.yaml',
    'passed',
    openerRetryLog.split('\n').slice(0, 3).join('\n')
  )
  attempts('expo-go-unavailable.yaml', 'deadline-killed', heldKilledLog)
  attempts('settings.yaml', 'failed', killedLog)
  recordIosCommandTimings({
    platform: 'ios',
    flow: 'settings.yaml',
    output,
    directory,
    log,
  })
  const receipt = JSON.parse(
    fs.readFileSync(path.join(directory, 'native-ios-flow-command-timings.json'))
  )
  assert.deepEqual(
    receipt.flows.map((f) => f.flow),
    ['open-outfit.yaml', 'settings.yaml']
  )
  assert.deepEqual(receipt.openerTapAttempts, [
    { flow: 'open-outfit.yaml', outcome: 'passed', attempts: 3 },
    { flow: 'preparing-cancel.yaml', outcome: 'passed', attempts: 1 },
    { flow: 'expo-go-unavailable.yaml', outcome: 'deadline-killed', attempts: 1 },
  ])
  assert.deepEqual(lines, [
    JSON.stringify({
      outfitOpenerTapAttempts: {
        flow: 'open-outfit.yaml',
        outcome: 'passed',
        attempts: 3,
      },
    }),
    JSON.stringify({
      outfitOpenerTapAttempts: {
        flow: 'expo-go-unavailable.yaml',
        outcome: 'deadline-killed',
        attempts: 1,
      },
    }),
  ])
  assert.doesNotMatch(JSON.stringify(receipt), /share-card-title|outfit-share-card-open/)
  assert.deepEqual(OPENER_TAP_OUTCOMES, [
    'passed',
    'failed',
    'deadline-killed',
    'discarded-for-snapshot-retry',
  ])
  assert.throws(
    () => attempts('open-outfit.yaml', 'maybe', openerRetryLog),
    /opener_tap_outcome_unknown/
  )
  assert.equal(
    recordIosOpenerTapAttempts({
      platform: 'android',
      flow: 'open-outfit.yaml',
      outcome: 'passed',
      progressLog: openerRetryLog,
      directory,
    }),
    null
  )
})
