#!/usr/bin/env node
// Learning path Step 119: Expo SDK 56 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-119-expo-sdk-56-upgrade
//
// Story 6.15c AC4 (spec-6-15 D12, T11): joins the Android and iOS memory legs
// (scripts/run-memory-journey.mjs, from android-native.yml and ios-native-jobs.yml dispatched on
// the same head) into the artifact scripts/ci/mobile-release-hold.mjs validates, and prints the
// hold's verdict on it. Recording the artifact releases nothing: a lift is a separate,
// reviewed edit of apps/mobile/release-hold.json (decision 6 keeps Step 2 held).
//
//   node scripts/ci/memory-artifact.mjs --android <memory-android.json> --ios <memory-ios.json> \
//     --sdk 56 --expo 56.0.24 --commit <head sha> --control-commit <sha> --control-expo 55.0.32 \
//     --out <artifact.json>
import fs from 'node:fs'
import { pathToFileURL } from 'node:url'
import { memoryArtifact } from '../lib/mobile-memory.mjs'
import { liftProblem } from './mobile-release-hold.mjs'

/**
 * Why the two reports cannot be joined under `commit` and `controlCommit`. CodeRabbit (PR 350):
 * the artifact names the commits, so each report must have measured exactly those builds
 * (`candidateSha`, `controlSha`, set by the workflows from the candidate and control builds).
 */
export function legIdentityProblems({ android, ios, sdk, commit, controlCommit }) {
  const problems = []
  for (const [name, report] of [
    ['android', android],
    ['ios', ios],
  ]) {
    if ((sdk >= 57 || report?.platform !== undefined) && report?.platform !== name)
      problems.push(`${name} report measured platform ${report?.platform ?? 'unknown'}`)
    if (sdk >= 57 && report?.release?.control?.artifactDigest !== report?.controlDigest)
      problems.push(`${name} control Release receipt does not match the control digest`)
    if (report?.candidateSha !== commit)
      problems.push(
        `${name} measured candidate ${report?.candidateSha ?? 'unknown'}, not ${commit}`
      )
    if (report?.controlSha !== controlCommit)
      problems.push(
        `${name} measured control ${report?.controlSha ?? 'unknown'}, not ${controlCommit}`
      )
  }
  return problems
}

/** The artifact and the hold's verdict on it, from both legs' reports. */
export function joinMemoryLegs({
  android,
  ios,
  sdk,
  expoVersion,
  commit,
  controlCommit,
  controlExpo,
  measuredAt,
}) {
  const identity = legIdentityProblems({ android, ios, sdk, commit, controlCommit })
  if (identity.length)
    throw new Error(`memory reports do not match the artifact: ${identity.join('; ')}`)
  const leg = (report) => ({
    control: report.control.summary,
    candidate: report.candidate.summary,
    digest: report.candidateDigest,
    release: report.release,
  })
  const artifact = memoryArtifact({
    sdk,
    expoVersion,
    measuredAt,
    commit,
    control: { sdk: 55, expoVersion: controlExpo, commit: controlCommit },
    android: leg(android),
    ios: leg(ios),
  })
  return { artifact, withinLimit: liftProblem(artifact, sdk, expoVersion) }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href
) {
  const argv = process.argv.slice(2)
  const option = (name) => {
    const at = argv.indexOf(`--${name}`)
    if (at < 0) throw new Error(`--${name} is required`)
    return argv[at + 1]
  }
  const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'))
  const { artifact, withinLimit } = joinMemoryLegs({
    android: read(option('android')),
    ios: read(option('ios')),
    sdk: Number(option('sdk')),
    expoVersion: option('expo'),
    commit: option('commit'),
    controlCommit: option('control-commit'),
    controlExpo: option('control-expo'),
    measuredAt: new Date().toISOString(),
  })
  fs.writeFileSync(option('out'), `${JSON.stringify(artifact, null, 2)}\n`)
  console.log(
    withinLimit === null
      ? 'memory within the limits over the Step 1 control'
      : `held: ${withinLimit}`
  )
}
