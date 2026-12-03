// Learning path Step 119: Expo SDK 56 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-119-expo-sdk-56-upgrade
//
// Story 6.15c AC4 (spec-6-15 D12, T11 in backlog-coord/6.15c-test-plan.md): Expo lists a Hermes V1
// memory regression in SDK 56 for apps that import Worklets or Reanimated. Each step measures its
// Release build against the Step 1 (SDK 55) control on the same emulator or simulator: a cold
// start, then a 30-minute journey through Home, Community and the share-card composer, sampling
// the app's memory, then a settle with the app idle on Home. Android reads the process PSS
// (`dumpsys meminfo`), the iOS simulator the process's physical footprint (`footprint`). This file
// parses the samples, judges a run complete and writes the artifact that
// scripts/ci/mobile-release-hold.mjs validates. scripts/run-memory-journey.mjs drives the device.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

export const JOURNEY_MS = 30 * 60 * 1000
export const SETTLE_MS = 2 * 60 * 1000
export const SAMPLE_EVERY_MS = 10 * 1000
// The settled value is the median of the samples in the last minute of the settle.
export const SETTLED_WINDOW_MS = 60 * 1000
const MB = 1024 * 1024

// A sample is a number of MB, null when the app's process is not running (a crash or a
// restart), or undefined when the reading itself failed (an adb, xcrun or footprint error or
// timeout) and says nothing about the app (review M2). Only null voids a run; failed readings
// void it only past MAX_FAILED_SHARE of the samples.
export const MAX_FAILED_SHARE = 0.05

/**
 * The app's total PSS in MB from `dumpsys meminfo <package>`: null when Android reports no such
 * process, undefined when the output carries no total (a failed or cut-off read).
 */
export function androidPssMb(dumpsys) {
  const text = String(dumpsys ?? '')
  if (/No process found/i.test(text)) return null
  // Android 14 and later print "TOTAL PSS:  123456"; older releases a "TOTAL" table row.
  const kb =
    /TOTAL PSS:\s+(\d+)/.exec(text)?.[1] ?? /^\s*TOTAL\s+(\d+)\s/m.exec(text)?.[1] ?? null
  return kb === null ? undefined : Number(kb) / 1024
}

/** The process's physical footprint in MB from `footprint -f bytes <pid>`, or undefined. */
export function iosFootprintMb(output) {
  const bytes = /Footprint:\s+(\d+)\s+B\b/.exec(String(output ?? ''))?.[1]
  return bytes === undefined ? undefined : Number(bytes) / MB
}

/**
 * The app's pid from `launchctl list` inside the simulator: null when the listing holds no
 * running app process (absent, or listed with a "-" pid after it exited).
 */
export function iosAppPid(listing, appId) {
  const row = String(listing ?? '')
    .split('\n')
    .find((line) => line.includes(`UIKitApplication:${appId}`))
  const pid = row?.trim().split(/\s+/)[0]
  return pid && /^\d+$/.test(pid) ? Number(pid) : null
}

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

/**
 * Peak and settled memory of one run, or the reason the run proves nothing.
 *
 * @param {{ phase: 'journey' | 'settle', at: number, mb: number | null | undefined }[]} samples
 *   `at` in ms from the cold start; `mb` null when the app was not running at that sample,
 *   undefined when the reading failed
 * @param {{ journeyMs?: number, settleMs?: number, journeyRanMs?: number }} [options]
 *   `journeyRanMs`: the journey's end less its start, by the runner's clock
 * @returns {{ peakMb: number, settledMb: number } | { problem: string }}
 */
export function summarizeRun(
  samples,
  { journeyMs = JOURNEY_MS, settleMs = SETTLE_MS, journeyRanMs } = {}
) {
  if (!Array.isArray(samples) || samples.length === 0) return { problem: 'no samples' }
  if (samples.some((sample) => sample.mb === null))
    return { problem: 'the app was not running at every sample (a crash or a restart)' }
  const failed = samples.filter((sample) => sample.mb === undefined).length
  if (failed > samples.length * MAX_FAILED_SHARE)
    return {
      problem: `${failed} of ${samples.length} readings failed, over ${MAX_FAILED_SHARE * 100}%`,
    }
  const read = samples.filter((sample) => sample.mb !== undefined)
  if (read.some((sample) => !Number.isFinite(sample.mb) || sample.mb <= 0))
    return { problem: 'a sample is not a finite positive number' }
  const journey = read.filter((sample) => sample.phase === 'journey')
  const settle = read.filter((sample) => sample.phase === 'settle')
  const journeyEnd = Math.max(...journey.map((sample) => sample.at), 0)
  // CodeRabbit (PR 350): how long the journey ran is the runner's clock (`journeyRanMs`, its end
  // less its start); the last journey reading can fall up to one sampler tick before that end.
  // Coverage is its own check: the readings must reach to within two ticks of the end.
  const ran = journeyRanMs ?? journeyEnd
  if (journey.length === 0 || ran < journeyMs)
    return {
      problem: `the journey ran ${Math.round(ran / 1000)} s, under ${journeyMs / 1000} s`,
    }
  if (journeyEnd < ran - 2 * SAMPLE_EVERY_MS)
    return {
      problem: `the journey readings stop ${Math.round((ran - journeyEnd) / 1000)} s before its end`,
    }
  const settleSpan =
    settle.length > 0
      ? Math.max(...settle.map((sample) => sample.at)) -
        Math.min(...settle.map((sample) => sample.at))
      : 0
  if (settle.length === 0 || settleSpan < settleMs - SAMPLE_EVERY_MS)
    return {
      problem: `the settle ran ${Math.round(settleSpan / 1000)} s, under ${settleMs / 1000} s`,
    }
  const settleEnd = Math.max(...settle.map((sample) => sample.at))
  const window = settle.filter((sample) => sample.at >= settleEnd - SETTLED_WINDOW_MS)
  if (window.length < 3)
    return { problem: 'fewer than three readings in the settled minute' }
  return {
    peakMb: Math.max(...read.map((sample) => sample.mb)),
    settledMb: median(window.map((sample) => sample.mb)),
    failedReadings: failed,
  }
}

const isDigest = (value) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)
const sameDigest = (artifact, installed) => isDigest(artifact) && artifact === installed

/** SHA-256 of a build file, or of an app tree's relative paths, types and contents. */
export function memoryBuildDigest(file) {
  const fileDigest = (entry) =>
    createHash('sha256').update(fs.readFileSync(entry)).digest('hex')
  const stat = fs.statSync(file)
  if (stat.isFile()) return fileDigest(file)
  if (!stat.isDirectory()) throw new Error('memory_artifact_file_or_directory_required')
  const root = fs.realpathSync(file)
  const hash = createHash('sha256').update('ios-app-tree-v1\n')
  const add = (relative) => {
    const entry = path.join(root, relative)
    const stat = fs.lstatSync(entry)
    if (stat.isSymbolicLink())
      hash.update(JSON.stringify([relative, 'symlink', fs.readlinkSync(entry)]) + '\n')
    else if (stat.isFile())
      hash.update(JSON.stringify([relative, 'file', fileDigest(entry)]) + '\n')
    else if (stat.isDirectory()) {
      hash.update(JSON.stringify([relative, 'directory']) + '\n')
      for (const name of fs.readdirSync(entry).sort())
        add(relative ? `${relative}/${name}` : name)
    } else throw new Error('memory_artifact_file_or_directory_required')
  }
  add('')
  return hash.digest('hex')
}

/** Validates the installed Release receipts kept in an SDK 57+ artifact. */
export function releaseReceiptProblem(platform, receipt, candidateDigest) {
  if (receipt?.candidate?.artifactDigest !== candidateDigest)
    return `${platform} candidate Release receipt does not match the build digest`
  for (const role of ['control', 'candidate']) {
    const proof = receipt?.[role]
    if (!isDigest(proof?.artifactDigest))
      return `${platform} ${role} Release receipt is missing its artifact digest`
    const installed =
      platform === 'android'
        ? proof.debuggable === false &&
          sameDigest(proof.artifactDigest, proof.installedDigest)
        : Array.isArray(proof.localNetworkKeys) &&
          proof.localNetworkKeys.length === 0 &&
          sameDigest(proof.artifactDigest, proof.installedDigest) &&
          sameDigest(proof.executableDigest, proof.installedExecutableDigest) &&
          sameDigest(proof.bundleDigest, proof.installedBundleDigest)
    if (!installed)
      return `${platform} ${role} Release receipt does not prove installed identity`
  }
  if (receipt.control.artifactDigest === receipt.candidate.artifactDigest)
    return `${platform} control and candidate Release digests must differ`
  return null
}

/**
 * The measurement artifact scripts/ci/mobile-release-hold.mjs reads, from both platforms' legs.
 * Each leg is `{ control, candidate }` of summarizeRun results plus the build digests.
 */
export function memoryArtifact({
  sdk,
  expoVersion,
  measuredAt,
  commit,
  control,
  android,
  ios,
}) {
  for (const [name, leg] of [
    ['android', android],
    ['ios', ios],
  ])
    for (const run of ['control', 'candidate'])
      if (!leg?.[run] || 'problem' in leg[run])
        throw new Error(
          `memory_${name}_${run}_incomplete: ${leg?.[run]?.problem ?? 'missing'}`
        )
  if (sdk >= 57) {
    if (android.digest === ios.digest)
      throw new Error('Android and iOS Release digests must differ')
    for (const [platform, leg] of [
      ['android', android],
      ['ios', ios],
    ]) {
      const problem = releaseReceiptProblem(platform, leg.release, leg.digest)
      if (problem) throw new Error(problem)
    }
  }
  const pick = ({ peakMb, settledMb }) => ({ peakMb, settledMb })
  return {
    sdk,
    expoVersion,
    measuredAt,
    build: { commit, android: android.digest, ios: ios.digest },
    control,
    ...(sdk >= 57 ? { release: { android: android.release, ios: ios.release } } : {}),
    android: { control: pick(android.control), candidate: pick(android.candidate) },
    ios: { control: pick(ios.control), candidate: pick(ios.candidate) },
  }
}
