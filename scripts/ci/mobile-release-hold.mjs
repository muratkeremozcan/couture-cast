#!/usr/bin/env node
// Learning path Step 55: Expo SDK 58 upgrade for live font-scale layout.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-55-expo-sdk-58-upgrade-for-live-font-scale-layout
//
// Refuses a production mobile build while `apps/mobile/release-hold.json` holds the app's SDK
// (story 6.15 D12, R2-06, R3-02). SDK 56 ships a Hermes memory regression for apps importing
// Worklets or Reanimated; Expo's SDK 57 notes name `expo` 57.0.17 with React Native 0.86.3 as the
// fix.
// - From SDK 56 the hold file must exist, so deleting it cannot release a build.
// - A build is released only by a lift whose evidence is a committed measurement artifact. The
//   artifact is the single source of the numbers: the check reads it, requires it to name the
//   app's SDK and installed expo version, a Step 1 (SDK 55) control and an identified build, and
//   recomputes peak and settled ratios per platform from finite positive raw measurements. SDK 57
//   and later also need the receipts that bind the measurements to installed Release builds. Every
//   ratio must be at most its platform's LIFT_LIMITS entry. SDK 57 or later also needs expo
//   57.0.17 or later.
//
// apps/mobile/release-hold.json: { "heldFrom": 56, "reason": "...", "lifts": ["<artifact path>"] }
// artifact: { "sdk": 57, "expoVersion": "57.0.33", "measuredAt": "...",
//   "build": { "commit": "<40 hex>", "android": "<apk sha256>", "ios": "<app sha256>" },
//   "control": { "sdk": 55, "expoVersion": "55.0.32", "commit": "<40 hex>" },
//   "android": { "control": { "peakMb": 310, "settledMb": 240 }, "candidate": { ... } },
//   "ios": { "control": { "peakMb": 280, "settledMb": 210 }, "candidate": { ... } } }
import { spawnSync } from 'node:child_process'
import fs, { realpathSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { releaseReceiptProblem } from '../lib/mobile-memory.mjs'

export const HELD_FROM_SDK = 56
export const CONTROL_SDK = 55
/**
 * The most a platform's peak or settled memory may grow over the SDK 55 control. iOS has 20% since
 * 2026-12-27 (owner decision): SDK 58's engine stores each JavaScript value in 64 bits on iOS and 32
 * on Android, and the measured iOS cost, about 17 MB on a 95 MB app, was accepted.
 */
export const LIFT_LIMITS = { android: 1.1, ios: 1.2 }
export const FIXED_EXPO = '57.0.17'

const version = (text) =>
  (/(\d+)\.(\d+)\.(\d+)/.exec(text ?? '') ?? []).slice(1).map(Number)
function atLeast(actual, minimum) {
  const [a, b] = [version(actual), version(minimum)]
  if (a.length !== 3) return false
  for (let index = 0; index < 3; index += 1)
    if (a[index] !== b[index]) return a[index] > b[index]
  return true
}
const positive = (value) =>
  typeof value === 'number' && Number.isFinite(value) && value > 0
const sha = (value, length) =>
  typeof value === 'string' && new RegExp(`^[0-9a-f]{${length}}$`).test(value)

function platformRatios(name, entry) {
  const values = [
    entry?.control?.peakMb,
    entry?.control?.settledMb,
    entry?.candidate?.peakMb,
    entry?.candidate?.settledMb,
  ]
  if (!values.every(positive))
    return { problem: `${name} measurements must be finite positive numbers` }
  return {
    peak: entry.candidate.peakMb / entry.control.peakMb,
    settled: entry.candidate.settledMb / entry.control.settledMb,
  }
}

/** Why one platform's `{ control, candidate }` summaries break its limit, or null. */
export function growthProblem(name, entry) {
  const ratios = platformRatios(name, entry)
  if (ratios.problem) return ratios.problem
  const limit = LIFT_LIMITS[name]
  return ratios.peak > limit || ratios.settled > limit
    ? `${name} memory ratios ${ratios.peak} and ${ratios.settled} exceed ${limit}`
    : null
}

function identityProblem(artifact, sdk, expoVersion) {
  if (artifact.sdk !== sdk)
    return `measured on SDK ${artifact.sdk}, the app is on SDK ${sdk}`
  if (artifact.expoVersion !== expoVersion)
    return `measured on expo ${artifact.expoVersion}, the app installs ${expoVersion}`
  if (
    artifact.control?.sdk !== CONTROL_SDK ||
    !version(artifact.control?.expoVersion).length
  )
    return `the control must be the Step 1 SDK ${CONTROL_SDK} build`
  if (!sha(artifact.build?.commit, 40) || !sha(artifact.control?.commit, 40))
    return 'build and control commits must be recorded'
  if (!sha(artifact.build?.android, 64) || !sha(artifact.build?.ios, 64))
    return 'the measured Android and iOS builds must be identified by SHA-256'
  if (Number.isNaN(Date.parse(artifact.measuredAt))) return 'missing measurement date'
  return null
}

/** @returns {string | null} why this lift does not release the build, or null when it does */
export function liftProblem(artifact, sdk, expoVersion) {
  if (!artifact || typeof artifact !== 'object')
    return 'evidence artifact missing or unreadable'
  const identity = identityProblem(artifact, sdk, expoVersion)
  if (identity) return identity
  if (sdk >= 57 && artifact.build.android === artifact.build.ios)
    return 'Android and iOS Release digests must differ'
  for (const name of ['android', 'ios']) {
    if (sdk >= 57) {
      const problem = releaseReceiptProblem(
        name,
        artifact.release?.[name],
        artifact.build[name]
      )
      if (problem) return problem
    }
    const problem = growthProblem(name, artifact[name])
    if (problem) return problem
  }
  if (sdk >= 57 && !atLeast(expoVersion, FIXED_EXPO))
    return `expo ${expoVersion} is older than the fixed ${FIXED_EXPO}`
  return null
}

function expoAt(git, revision) {
  const manifest = git.show(revision, 'apps/mobile/package.json')
  const lock = git.show(revision, 'package-lock.json')
  if (!manifest || !lock) return null
  const lockfile = JSON.parse(lock)
  return {
    sdk: version(JSON.parse(manifest).dependencies?.expo)[0],
    expoVersion:
      lockfile.packages['apps/mobile/node_modules/expo']?.version ??
      lockfile.packages['node_modules/expo']?.version,
  }
}

/** What the memory cost comes from: the JavaScript engine and the native code that runs on it. */
const ENGINE_PACKAGES = [
  'react-native',
  'react-native-reanimated',
  'react-native-worklets',
]

/** The installed versions of ENGINE_PACKAGES, or null when the revision has no lockfile. */
function engineAt(git, revision) {
  const lock = git.show(revision, 'package-lock.json')
  if (!lock) return null
  const { packages } = JSON.parse(lock)
  return ENGINE_PACKAGES.map(
    (name) =>
      packages[`apps/mobile/node_modules/${name}`]?.version ??
      packages[`node_modules/${name}`]?.version ??
      null
  )
}

/**
 * Binds a lift's evidence to the repository (story 6.15 R4-02): the artifact is tracked and
 * unmodified; the measured candidate and the control are real commits that differ; the control
 * is a Step 1 commit on SDK 55 with the expo version the artifact names; the candidate carries the
 * SDK and expo version it claims; and the commit being released descends from the candidate with the
 * same ENGINE_PACKAGES. App code may have changed since: the nightly measures `main` and
 * scripts/ci/nightly-memory.mjs refuses a release while its newest result is over the limit, so a release never waits hours for its own measurement (owner decision, 2026-12-27). The
 * recorded build digests stay as provenance only, because the release build is rebuilt by EAS.
 * @returns {string | null}
 */
export function provenanceProblem(artifact, evidence, git) {
  if (!git.tracked(evidence))
    return 'evidence artifact is not committed or has local changes'
  const { commit: candidate } = artifact.build
  const { commit: control } = artifact.control
  if (!git.commitExists(candidate)) return `candidate commit ${candidate} does not exist`
  if (!git.commitExists(control)) return `control commit ${control} does not exist`
  if (candidate === control) return 'the control and the candidate are the same commit'
  const controlExpo = expoAt(git, control)
  if (
    controlExpo?.sdk !== CONTROL_SDK ||
    controlExpo.expoVersion !== artifact.control.expoVersion
  )
    return `control commit ${control} is not SDK ${CONTROL_SDK} with expo ${artifact.control.expoVersion}`
  const candidateExpo = expoAt(git, candidate)
  if (
    candidateExpo?.sdk !== artifact.sdk ||
    candidateExpo.expoVersion !== artifact.expoVersion
  )
    return `candidate commit ${candidate} is not SDK ${artifact.sdk} with expo ${artifact.expoVersion}`
  if (!git.isAncestorOfHead(candidate))
    return `candidate commit ${candidate} is not in this history`
  const measured = engineAt(git, candidate) ?? []
  const releasing = engineAt(git, 'HEAD') ?? []
  for (const [index, name] of ENGINE_PACKAGES.entries())
    if (!measured[index] || measured[index] !== releasing[index])
      return `measured on ${name} ${measured[index]}, the app installs ${releasing[index]}`
  return null
}

/** @returns {{ allowed: boolean, reason: string }} */
export function evaluateReleaseHold({ hold, expoRange, expoVersion, readArtifact, git }) {
  const sdk = version(expoRange)[0]
  if (!hold) {
    return sdk >= HELD_FROM_SDK
      ? {
          allowed: false,
          reason: `SDK ${sdk} needs apps/mobile/release-hold.json; it was removed`,
        }
      : { allowed: true, reason: 'no release hold' }
  }
  if (hold.heldFrom !== HELD_FROM_SDK || !hold.reason || !Array.isArray(hold.lifts))
    return { allowed: false, reason: 'release hold file is malformed' }
  const problems = []
  for (const evidence of hold.lifts) {
    const problem =
      typeof evidence === 'string' && evidence
        ? (liftProblem(readArtifact(evidence), sdk, expoVersion) ??
          provenanceProblem(readArtifact(evidence), evidence, git))
        : 'a lift must name its evidence artifact'
    if (!problem) return { allowed: true, reason: `SDK ${sdk} released by ${evidence}` }
    problems.push(`${evidence}: ${problem}`)
  }
  return {
    allowed: false,
    reason: `SDK ${sdk} is held: ${hold.reason}${problems.length ? ` (${problems.join('; ')})` : ''}`,
  }
}

export function readReleaseHold(root) {
  const holdFile = path.join(root, 'apps/mobile/release-hold.json')
  const hold = fs.existsSync(holdFile)
    ? JSON.parse(fs.readFileSync(holdFile, 'utf8'))
    : null
  const expoRange = JSON.parse(
    fs.readFileSync(path.join(root, 'apps/mobile/package.json'), 'utf8')
  ).dependencies.expo
  const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'))
  const expoVersion =
    lock.packages['apps/mobile/node_modules/expo']?.version ??
    lock.packages['node_modules/expo']?.version
  const readArtifact = (relative) => {
    const full = path.resolve(root, relative)
    if (!full.startsWith(`${root}${path.sep}`) || !fs.existsSync(full)) return null
    try {
      return JSON.parse(fs.readFileSync(full, 'utf8'))
    } catch {
      return null
    }
  }
  // The lockfile is over 1 MB, Node's default limit for a child's output.
  const run = (args) =>
    spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  const git = {
    tracked: (file) =>
      run(['ls-files', '--error-unmatch', file]).status === 0 &&
      run(['diff', '--quiet', 'HEAD', '--', file]).status === 0,
    commitExists: (commit) => run(['cat-file', '-e', `${commit}^{commit}`]).status === 0,
    show: (revision, file) => {
      const result = run(['show', `${revision}:${file}`])
      return result.status === 0 ? result.stdout : null
    },
    isAncestorOfHead: (commit) =>
      run(['merge-base', '--is-ancestor', commit, 'HEAD']).status === 0,
  }
  return { hold, expoRange, expoVersion, readArtifact, git }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
  const verdict = evaluateReleaseHold(readReleaseHold(root))
  console.log(`mobile-release-hold: ${verdict.reason}`)
  process.exit(verdict.allowed ? 0 : 1)
}
