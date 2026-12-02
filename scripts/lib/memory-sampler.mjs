#!/usr/bin/env node
// Learning path Step 119: Expo SDK 56 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-119-expo-sdk-56-upgrade
//
// Story 6.15c AC4 (spec-6-15 D12, T11; review M1 and M2): samples the app's memory every
// `--every` ms into a JSON-lines file, in its own process, so scripts/run-memory-journey.mjs can
// drive the journey through the synchronous Maestro driver (scripts/lib/maestro-driver-sync.mjs)
// while the samples keep coming. Each line is `{ at, mb }` (at: epoch ms; mb: MB, null when the
// app's process is absent) or `{ at, failed: true, error }` when every attempt to read failed.
// A failed adb, xcrun or footprint call is retried and never reads as a crash.
//
//   node scripts/lib/memory-sampler.mjs --platform android|ios --device <id> --app-id <id> \
//     --out <samples.jsonl> [--every 10000] [--adb <path>]
import fs from 'node:fs'
import { spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { androidPssMb, iosAppPid, iosFootprintMb } from './mobile-memory.mjs'

export const ATTEMPTS = 3
export const READ_TIMEOUT_MS = 20_000

/** Runs a command; never throws. `{ status, stdout }`, status null on a timeout or spawn error. */
export function execute(binary, args) {
  const result = spawnSync(binary, args, {
    encoding: 'utf8',
    timeout: READ_TIMEOUT_MS,
    killSignal: 'SIGKILL',
    maxBuffer: 16 * 1024 * 1024,
  })
  return { status: result.error ? null : result.status, stdout: result.stdout ?? '' }
}

/** One reading attempt: a number, null (process absent) or undefined (the reading failed). */
function readOnce({ platform, device, appId, adb, exec }) {
  if (platform === 'android') {
    const meminfo = exec(adb, ['-s', device, 'shell', 'dumpsys', 'meminfo', appId])
    if (meminfo.status !== 0) return { error: `dumpsys exited ${meminfo.status}` }
    const mb = androidPssMb(meminfo.stdout)
    return mb === undefined ? { error: 'dumpsys printed no TOTAL PSS' } : { mb }
  }
  const listing = exec('xcrun', ['simctl', 'spawn', device, 'launchctl', 'list'])
  if (listing.status !== 0) return { error: `launchctl list exited ${listing.status}` }
  const pid = iosAppPid(listing.stdout, appId)
  if (pid === null) return { mb: null }
  const footprint = exec('footprint', ['-f', 'bytes', String(pid)])
  if (footprint.status !== 0) return { error: `footprint exited ${footprint.status}` }
  const mb = iosFootprintMb(footprint.stdout)
  return mb === undefined ? { error: 'footprint printed no Footprint' } : { mb }
}

/** A reading with retries: `{ mb }` (a number or null) or `{ failed: true, error }`. */
export function readSample({
  platform,
  device,
  appId,
  adb = 'adb',
  exec = execute,
  pause,
}) {
  let last
  for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
    last = readOnce({ platform, device, appId, adb, exec })
    if (!('error' in last)) return last
    if (attempt < ATTEMPTS) pause?.()
  }
  return { failed: true, error: last.error }
}

/** The samples a sampler wrote, as summarizeRun reads them, phased by the journey's end. */
export function readSamples(text, { startedAt, journeyEndAt }) {
  return String(text ?? '')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line))
    .filter((row) => row.at >= startedAt)
    .map((row) => ({
      phase: row.at <= journeyEndAt ? 'journey' : 'settle',
      at: row.at - startedAt,
      mb: row.failed ? undefined : row.mb,
    }))
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href
) {
  const argv = process.argv.slice(2)
  const option = (name, fallback) => {
    const at = argv.indexOf(`--${name}`)
    return at < 0 ? fallback : argv[at + 1]
  }
  const context = {
    platform: option('platform'),
    device: option('device'),
    appId: option('app-id'),
    adb: option('adb', 'adb'),
    pause: () => spawnSync('sleep', ['2']),
  }
  const out = option('out')
  const every = Number(option('every', '10000'))
  if (
    !['android', 'ios'].includes(context.platform) ||
    !context.device ||
    !context.appId ||
    !out
  )
    throw new Error(
      'usage: --platform android|ios --device <id> --app-id <id> --out <file>'
    )
  for (;;) {
    const started = Date.now()
    fs.appendFileSync(out, `${JSON.stringify({ at: started, ...readSample(context) })}\n`)
    const wait = every - (Date.now() - started)
    if (wait > 0) spawnSync('sleep', [String(wait / 1000)])
  }
}
