// A launch that does not reach the front says nothing about why. This reads the simulator at that
// moment and attaches it to the test, and failure-evidence.mjs publishes it. The device log of a
// failed run is taken when the run ends, too late for it.
import { test } from '@playwright/test'
import { execFile } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'

/** Each command gets this long, on a Mac that may be busy. */
const PROBE_MS = 30_000
/** What the test's limit grows by, so that its launch leaves the probes their time. */
const PROBES_MS = 120_000

const run = promisify(execFile)
const execute = async (command, args) =>
  (
    await run(command, args, {
      timeout: PROBE_MS,
      killSignal: 'SIGKILL',
      maxBuffer: 32 * 1024 * 1024,
    })
  ).stdout

/** A probe that fails says so in its place, so the launch error stays the test's error. */
const probe = async (read) => {
  try {
    return await read()
  } catch (error) {
    return `unknown: ${error.message}`
  }
}

/** Which app the driver saw in front while it waited, and how long its slowest answer took. */
function answered(asked) {
  const counts = Map.groupBy(asked, ({ front }) => front)
  const slowest = Math.max(0, ...asked.map(({ ms }) => ms))
  const fronts = [...counts].map(([front, rows]) => `${rows.length} × ${front}`)
  return asked.length
    ? `foreground answered ${asked.length} times, slowest ${slowest} ms: ${fronts.join(', ')}`
    : 'foreground answered 0 times'
}

const flatten = (nodes) =>
  nodes.flatMap((node) => [node, ...flatten(node.children ?? [])])

/** The first named elements on the screen, which tell the home screen from our app. */
const onScreen = async (screen) =>
  flatten(await screen.viewTree())
    .map(({ type, identifier, label }) => [type, identifier || label])
    .filter(([, name]) => name)
    .slice(0, 40)
    .map((row) => row.join(' '))
    .join('\n')

/**
 * The events that say whether the app was asked to open, started, came to the front, ended or
 * crashed. One launch logs hundreds of other lines, which would push these out.
 */
const OUTCOME =
  /open application request|Activation request|Bootstrap(?:ping)? |launch request|process state changed|Connection (?:established|to remote process)|Scene action|terminat|exited|crash|watchdog|ReportCrash/i

/** The start of each such event, one line each. A message's further lines are left out. */
export const events = (log) =>
  log
    .split('\n')
    .filter((line) => /^\d{4}-\d\d-\d\d /.test(line) && OUTCOME.test(line))
    .filter((line) => !line.includes('will be created as'))
    .slice(-200)
    .map((line) => line.slice(0, 320))
    .join('\n')

/** What the simulator itself says: our process, and what the system logged about it. */
async function simulator(udid, bundleId, seconds, command) {
  const simctl = (...args) => command('xcrun', ['simctl', 'spawn', udid, ...args])
  const processes = await probe(async () => {
    const row = (await simctl('launchctl', 'list'))
      .split('\n')
      .find((line) => line.includes(`UIKitApplication:${bundleId}[`))
    const pid = row?.split('\t')[0]
    if (!row) return 'not running'
    return pid === '-' ? 'ended' : `running, pid ${pid}`
  })
  const log = await probe(async () =>
    events(
      await simctl(
        'log',
        'show',
        '--last',
        `${seconds}s`,
        '--style',
        'compact',
        '--predicate',
        `(eventMessage CONTAINS "${bundleId}" AND (process == "SpringBoard" OR process == "runningboardd")) OR process == "ReportCrash"`
      )
    )
  )
  return [`app process: ${processes}`, `what the system logged:\n${log}`]
}

/** The crash reports of our app that the Mac wrote since a moment. */
function crashes(folder, since) {
  const names = fs
    .readdirSync(folder)
    .filter((name) => name.startsWith('CoutureCast'))
    .filter((name) => fs.statSync(path.join(folder, name)).mtimeMs >= since)
  return names.join(', ') || 'none'
}

/**
 * Mobilewright's `launchApp`, which leaves evidence when the app does not come to the front.
 * @param {any} device @param {string} bundleId
 */
export async function launchApp(
  device,
  bundleId,
  {
    testInfo,
    platform,
    execute: command = execute,
    crashFolder = path.join(os.homedir(), 'Library/Logs/DiagnosticReports'),
  } = {}
) {
  const asked = []
  const own = Object.getOwnPropertyDescriptor(device, 'getForegroundApp')
  const foreground = device.getForegroundApp
  device.getForegroundApp = async () => {
    const at = Date.now()
    const app = await foreground.call(device)
    asked.push({ front: app.bundleId || 'no app', ms: Date.now() - at })
    return app
  }
  const started = Date.now()
  try {
    await device.launchApp(bundleId)
  } catch (error) {
    const seconds = Math.round((Date.now() - started) / 1000)
    const info = testInfo ?? test.info()
    info.setTimeout(info.timeout + PROBES_MS)
    const body = [
      `repeat ${info.repeatEachIndex + 1}, worker ${info.workerIndex}`,
      `asked at ${new Date(started).toISOString()}, gave up after ${seconds} s`,
      answered(asked),
      `load: ${Math.round(os.loadavg()[0])}`,
      ...((platform ?? info.project?.use.platform) === 'ios'
        ? [
            // The log of the launch and of the half minute before it, where the last app ended.
            ...(await simulator(device.id, bundleId, seconds + 30, command)),
            `crash reports since the launch: ${await probe(() => crashes(crashFolder, started - 1000))}`,
          ]
        : []),
      `on screen:\n${await probe(() => onScreen(device.screen))}`,
    ].join('\n')
    await info.attach('launch-at-failure', { body, contentType: 'text/plain' })
    throw error
  } finally {
    if (own) Object.defineProperty(device, 'getForegroundApp', own)
    else delete device.getForegroundApp
  }
}
