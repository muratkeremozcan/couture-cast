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
export const JOURNEY_MS = 30 * 60 * 1000
export const SETTLE_MS = 2 * 60 * 1000
export const SAMPLE_EVERY_MS = 10 * 1000
// The settled value is the median of the samples in the last minute of the settle.
export const SETTLED_WINDOW_MS = 60 * 1000
const MB = 1024 * 1024

/** The app's total PSS in MB from `dumpsys meminfo <package>`, or null when it is not running. */
export function androidPssMb(dumpsys) {
  const text = String(dumpsys ?? '')
  if (/No process found/i.test(text)) return null
  // Android 14 and later print "TOTAL PSS:  123456"; older releases a "TOTAL" table row.
  const kb =
    /TOTAL PSS:\s+(\d+)/.exec(text)?.[1] ?? /^\s*TOTAL\s+(\d+)\s/m.exec(text)?.[1] ?? null
  return kb === null ? null : Number(kb) / 1024
}

/** The process's physical footprint in MB from `footprint -f bytes <pid>`, or null. */
export function iosFootprintMb(output) {
  const bytes = /Footprint:\s+(\d+)\s+B\b/.exec(String(output ?? ''))?.[1]
  return bytes === undefined ? null : Number(bytes) / MB
}

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

/**
 * Peak and settled memory of one run, or the reason the run proves nothing.
 *
 * @param {{ phase: 'journey' | 'settle', at: number, mb: number | null }[]} samples
 *   `at` in ms from the cold start; `mb` null when the app was not running at that sample
 * @returns {{ peakMb: number, settledMb: number } | { problem: string }}
 */
export function summarizeRun(
  samples,
  { journeyMs = JOURNEY_MS, settleMs = SETTLE_MS } = {}
) {
  if (!Array.isArray(samples) || samples.length === 0) return { problem: 'no samples' }
  if (samples.some((sample) => sample.mb === null))
    return { problem: 'the app was not running at every sample (a crash or a restart)' }
  if (samples.some((sample) => !Number.isFinite(sample.mb) || sample.mb <= 0))
    return { problem: 'a sample is not a finite positive number' }
  const journey = samples.filter((sample) => sample.phase === 'journey')
  const settle = samples.filter((sample) => sample.phase === 'settle')
  const journeyEnd = Math.max(...journey.map((sample) => sample.at), 0)
  if (journey.length === 0 || journeyEnd < journeyMs)
    return {
      problem: `the journey ran ${Math.round(journeyEnd / 1000)} s, under ${journeyMs / 1000} s`,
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
  return {
    peakMb: Math.max(...samples.map((sample) => sample.mb)),
    settledMb: median(window.map((sample) => sample.mb)),
  }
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
  const pick = ({ peakMb, settledMb }) => ({
    peakMb: Math.round(peakMb * 10) / 10,
    settledMb: Math.round(settledMb * 10) / 10,
  })
  return {
    sdk,
    expoVersion,
    measuredAt,
    build: { commit, android: android.digest, ios: ios.digest },
    control,
    android: { control: pick(android.control), candidate: pick(android.candidate) },
    ios: { control: pick(ios.control), candidate: pick(ios.candidate) },
  }
}
