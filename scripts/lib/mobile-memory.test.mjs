// Learning path Step 119: Expo SDK 56 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-119-expo-sdk-56-upgrade
// Learning path Step 121: Expo SDK 57 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-121-expo-sdk-57-upgrade
//
// Story 6.15c AC4 (T11): the memory run's parsing, its completeness rules and the artifact the
// release hold reads. Each incomplete run must be refused with its own reason.
import assert from 'node:assert/strict'
import fs, { readFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, test } from 'node:test'
import { joinMemoryLegs } from '../ci/memory-artifact.mjs'
import { liftProblem } from '../ci/mobile-release-hold.mjs'
import {
  JOURNEY_MS,
  SAMPLE_EVERY_MS,
  SETTLE_MS,
  androidPssMb,
  iosFootprintMb,
  memoryArtifact,
  memoryBuildDigest,
  summarizeRun,
} from './mobile-memory.mjs'

test('build digests bind installed app paths, assets and symlink targets', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-memory-build-'))
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }))
  const built = path.join(directory, 'Build.app')
  const installed = path.join(directory, 'Installed.app')
  fs.mkdirSync(path.join(built, 'assets'), { recursive: true })
  fs.writeFileSync(path.join(built, 'main.jsbundle'), 'abc')
  fs.writeFileSync(path.join(built, 'assets', 'original.png'), 'image')
  fs.symlinkSync('assets/original.png', path.join(built, 'asset-alias'))
  fs.cpSync(built, installed, { recursive: true, verbatimSymlinks: true })
  const digest = memoryBuildDigest(built)
  assert.equal(memoryBuildDigest(installed), digest)
  assert.equal(
    memoryBuildDigest(path.join(built, 'main.jsbundle')),
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
  )

  const asset = path.join(installed, 'assets', 'original.png')
  fs.writeFileSync(asset, 'changed')
  assert.notEqual(memoryBuildDigest(installed), digest)
  fs.writeFileSync(asset, 'image')
  const renamed = path.join(installed, 'assets', 'renamed.png')
  fs.renameSync(asset, renamed)
  assert.notEqual(memoryBuildDigest(installed), digest)
  fs.renameSync(renamed, asset)
  const alias = path.join(installed, 'asset-alias')
  fs.unlinkSync(alias)
  fs.symlinkSync('./assets/original.png', alias)
  assert.notEqual(memoryBuildDigest(installed), digest)
})

/** A complete run: journey samples at `journey` MB, settle samples at `settle` MB. */
function run({ journey = 300, settle = 240, peakAt = null } = {}) {
  const samples = []
  for (let at = 0; at <= JOURNEY_MS; at += SAMPLE_EVERY_MS)
    samples.push({ phase: 'journey', at, mb: at === peakAt ? journey + 50 : journey })
  for (
    let at = JOURNEY_MS + SAMPLE_EVERY_MS;
    at <= JOURNEY_MS + SETTLE_MS;
    at += SAMPLE_EVERY_MS
  )
    samples.push({ phase: 'settle', at, mb: settle })
  return samples
}

describe('memory readings', () => {
  test('Android 14 and later TOTAL PSS, in MB', () => {
    assert.equal(
      androidPssMb(
        'App Summary\n ...\n           TOTAL PSS:   307200            TOTAL RSS:   400000'
      ),
      300
    )
  })
  test('the older TOTAL table row, in MB', () => {
    assert.equal(androidPssMb('        TOTAL   204800    150000      1000'), 200)
  })
  test('no process is null, never zero', () => {
    assert.equal(androidPssMb('No process found for: com.couturecast.story68'), null)
  })
  test('a failed or cut-off read is undefined, never a crash (review M2)', () => {
    assert.equal(androidPssMb(''), undefined)
    assert.equal(androidPssMb('error: device offline'), undefined)
  })
  test('the iOS footprint in bytes, in MB', () => {
    assert.equal(
      iosFootprintMb(
        'CoutureCastStory68 [4242]: 64-bit    Footprint: 314572800 B (16384 bytes per page)'
      ),
      300
    )
    assert.equal(iosFootprintMb('footprint: no process'), undefined)
  })
})

describe('summarizeRun', () => {
  test('peak over the whole run, settled as the median of the last settle minute', () => {
    assert.deepEqual(summarizeRun(run({ peakAt: 600_000 })), {
      peakMb: 350,
      settledMb: 240,
      failedReadings: 0,
    })
  })

  const refused = (title, samples, reason) =>
    test(`${title} is refused`, () => {
      const result = summarizeRun(samples)
      assert.ok('problem' in result, JSON.stringify(result))
      assert.match(result.problem, reason)
    })

  refused('no samples', [], /no samples/)

  // Review M2: a failed reading says nothing about the app.
  test('a few failed readings are tolerated and counted', () => {
    const samples = run().map((s, i) => (i % 40 === 5 ? { ...s, mb: undefined } : s))
    const result = summarizeRun(samples)
    assert.equal(result.peakMb, 300)
    assert.equal(result.settledMb, 240)
    assert.ok(result.failedReadings > 0 && result.failedReadings <= samples.length * 0.05)
  })
  refused(
    'failed readings over 5%',
    run().map((s, i) => (i % 10 === 0 ? { ...s, mb: undefined } : s)),
    /readings failed, over 5%/
  )
  refused(
    'a settled minute with fewer than three readings',
    run().map((s) => {
      const end = JOURNEY_MS + SETTLE_MS
      return s.phase === 'settle' && s.at > end - 60_000 && s.at < end
        ? { ...s, mb: undefined }
        : s
    }),
    /fewer than three readings/
  )
  refused(
    'a short journey',
    run().filter((s) => s.phase === 'settle' || s.at < JOURNEY_MS / 2),
    /journey ran/
  )
  // CodeRabbit (PR 350): the runner's clock decides the journey length; a sampler tick that falls
  // just after the end belongs to the settle and costs the journey nothing.
  test('a full journey whose last reading lands a tick before its end passes', () => {
    const ranMs = JOURNEY_MS + 50
    const samples = []
    for (let at = 100; at <= ranMs; at += SAMPLE_EVERY_MS)
      samples.push({ phase: 'journey', at, mb: 300 })
    for (
      let at = samples.at(-1).at + SAMPLE_EVERY_MS;
      at <= ranMs + SETTLE_MS + SAMPLE_EVERY_MS;
      at += SAMPLE_EVERY_MS
    )
      samples.push({ phase: 'settle', at, mb: 240 })
    assert.ok(samples.filter((s) => s.phase === 'journey').at(-1).at < JOURNEY_MS)
    assert.deepEqual(summarizeRun(samples, { journeyRanMs: ranMs }), {
      peakMb: 300,
      settledMb: 240,
      failedReadings: 0,
    })
  })
  test('a journey the runner ended early is refused by its own clock', () => {
    const result = summarizeRun(run(), { journeyRanMs: JOURNEY_MS - 60_000 })
    assert.match(result.problem, /journey ran 1740 s, under 1800 s/)
  })
  test('journey readings that stop well before the end are refused', () => {
    const samples = run().filter(
      (s) => s.phase === 'settle' || s.at <= JOURNEY_MS - 120_000
    )
    const result = summarizeRun(samples, { journeyRanMs: JOURNEY_MS })
    assert.match(result.problem, /journey readings stop 120 s before its end/)
  })
  refused(
    'a missing settle',
    run().filter((s) => s.phase === 'journey'),
    /settle ran/
  )
  refused(
    'a crash mid-journey',
    run().map((s, i) => (i === 40 ? { ...s, mb: null } : s)),
    /not running at every sample/
  )
  refused(
    'a non-finite sample',
    run().map((s, i) => (i === 3 ? { ...s, mb: Number.NaN } : s)),
    /finite positive/
  )
  refused(
    'a zero sample',
    run().map((s, i) => (i === 3 ? { ...s, mb: 0 } : s)),
    /finite positive/
  )
})

describe('memoryArtifact', () => {
  const leg = (control, candidate, digest) => ({
    control: summarizeRun(run(control)),
    candidate: summarizeRun(run(candidate)),
    digest,
  })
  const base = {
    sdk: 56,
    expoVersion: '56.0.24',
    measuredAt: '2026-12-03T10:00:00-06:00',
    commit: 'a'.repeat(40),
    control: { sdk: 55, expoVersion: '55.0.32', commit: 'd'.repeat(40) },
  }

  test('a run within 10% writes an artifact the release hold accepts', () => {
    const artifact = memoryArtifact({
      ...base,
      android: leg(
        { journey: 300, settle: 240 },
        { journey: 320, settle: 250 },
        'b'.repeat(64)
      ),
      ios: leg(
        { journey: 280, settle: 210 },
        { journey: 290, settle: 220 },
        'c'.repeat(64)
      ),
    })
    assert.equal(liftProblem(artifact, 56, '56.0.24'), null)
  })

  test('a run over 10% writes an artifact the release hold refuses, with the numbers', () => {
    const artifact = memoryArtifact({
      ...base,
      android: leg(
        { journey: 300, settle: 240 },
        { journey: 360, settle: 250 },
        'b'.repeat(64)
      ),
      ios: leg(
        { journey: 280, settle: 210 },
        { journey: 290, settle: 220 },
        'c'.repeat(64)
      ),
    })
    assert.match(liftProblem(artifact, 56, '56.0.24'), /android memory ratios 1\.2\b/)
  })

  test('an incomplete leg writes no artifact', () => {
    assert.throws(
      () =>
        memoryArtifact({
          ...base,
          android: {
            control: { problem: 'no samples' },
            candidate: {},
            digest: 'b'.repeat(64),
          },
          ios: leg({}, {}, 'c'.repeat(64)),
        }),
      /memory_android_control_incomplete: no samples/
    )
  })
})

describe('joinMemoryLegs (scripts/ci/memory-artifact.mjs)', () => {
  const report = (control, candidate, digest, shas = {}) => ({
    control: { summary: summarizeRun(run(control)) },
    candidate: { summary: summarizeRun(run(candidate)) },
    candidateDigest: digest,
    candidateSha: 'a'.repeat(40),
    controlSha: 'd'.repeat(40),
    ...shas,
  })
  const joined = (android) =>
    joinMemoryLegs({
      android,
      ios: report({}, {}, 'c'.repeat(64)),
      sdk: 56,
      expoVersion: '56.0.24',
      commit: 'a'.repeat(40),
      controlCommit: 'd'.repeat(40),
      controlExpo: '55.0.32',
      measuredAt: '2026-12-03T10:00:00-06:00',
    })

  const androidRelease = (digit) => ({
    artifactDigest: digit.repeat(64),
    installedDigest: digit.repeat(64),
    debuggable: false,
  })
  const iosRelease = (digit) => ({
    artifactDigest: digit.repeat(64),
    installedDigest: digit.repeat(64),
    localNetworkKeys: [],
    executableDigest: 'a'.repeat(64),
    installedExecutableDigest: 'a'.repeat(64),
    bundleDigest: 'b'.repeat(64),
    installedBundleDigest: 'b'.repeat(64),
  })
  const sdk57 = () => ({
    android: report({ journey: 300.01 }, { journey: 330.039 }, '1'.repeat(64), {
      platform: 'android',
      controlDigest: '2'.repeat(64),
      release: { control: androidRelease('2'), candidate: androidRelease('1') },
    }),
    ios: report({}, {}, '3'.repeat(64), {
      platform: 'ios',
      controlDigest: '4'.repeat(64),
      release: { control: iosRelease('4'), candidate: iosRelease('3') },
    }),
    sdk: 57,
    expoVersion: '57.0.34',
    commit: 'a'.repeat(40),
    controlCommit: 'd'.repeat(40),
    controlExpo: '55.0.32',
    measuredAt: '2026-12-03T10:00:00-06:00',
  })

  test('SDK 57 keeps matching Release receipts and compares measurements without rounding', () => {
    const input = sdk57()
    const { artifact, withinLimit } = joinMemoryLegs(input)
    assert.deepEqual(artifact.release, {
      android: input.android.release,
      ios: input.ios.release,
    })
    assert.equal(artifact.android.control.peakMb, 300.01)
    assert.equal(artifact.android.candidate.peakMb, 330.039)
    assert.match(withinLimit, /android memory ratios/)
  })

  test('SDK 57 rejects reused/wrong platform reports and missing or forged receipts', () => {
    const input = sdk57()
    assert.throws(
      () => joinMemoryLegs({ ...input, ios: input.android }),
      /ios report measured platform android/
    )
    assert.throws(
      () => joinMemoryLegs({ ...input, ios: { ...input.ios, platform: undefined } }),
      /ios report measured platform unknown/
    )
    assert.throws(
      () =>
        joinMemoryLegs({
          ...input,
          ios: { ...input.ios, controlDigest: '5'.repeat(64) },
        }),
      /ios control Release receipt does not match the control digest/
    )
    delete input.android.release.candidate
    assert.throws(() => joinMemoryLegs(input), /android candidate Release receipt/)
  })

  test('SDK 57 refuses an iOS leg without the installed control tree digest', () => {
    const input = sdk57()
    delete input.ios.release.control.installedDigest
    assert.throws(() => joinMemoryLegs(input), /ios control Release receipt/)
  })

  test('both legs join into the hold artifact with its verdict', () => {
    const { artifact, withinLimit } = joined(report({}, {}, 'b'.repeat(64)))
    assert.equal(withinLimit, null)
    assert.deepEqual(artifact.control, {
      sdk: 55,
      expoVersion: '55.0.32',
      commit: 'd'.repeat(40),
    })
    assert.deepEqual(artifact.build, {
      commit: 'a'.repeat(40),
      android: 'b'.repeat(64),
      ios: 'c'.repeat(64),
    })
  })

  // CodeRabbit (PR 350): the artifact's commits are the ones both legs measured.
  test('a leg that measured another candidate or control is refused', () => {
    assert.throws(
      () => joined(report({}, {}, 'b'.repeat(64), { candidateSha: 'e'.repeat(40) })),
      /android measured candidate e{40}, not a{40}/
    )
    assert.throws(
      () => joined(report({}, {}, 'b'.repeat(64), { controlSha: null })),
      /android measured control unknown, not d{40}/
    )
    assert.throws(
      () =>
        joinMemoryLegs({
          android: report({}, {}, 'b'.repeat(64)),
          ios: report({}, {}, 'c'.repeat(64), { candidateSha: 'f'.repeat(40) }),
          sdk: 56,
          expoVersion: '56.0.24',
          commit: 'a'.repeat(40),
          controlCommit: 'd'.repeat(40),
          controlExpo: '55.0.32',
          measuredAt: '2026-12-03T10:00:00-06:00',
        }),
      /ios measured candidate f{40}, not a{40}/
    )
  })

  test('a regression over 10% is reported as held', () => {
    assert.match(
      joined(report({ settle: 240 }, { settle: 280 }, 'b'.repeat(64))).withinLimit,
      /android memory ratios/
    )
  })
})

// CodeRabbit (PR 350): the settle is measured on Home, and a run whose Home check failed is
// incomplete. The runner drives devices, so its order is checked in its source.
describe('scripts/run-memory-journey.mjs settles on Home', () => {
  const source = readFileSync(
    new URL('../run-memory-journey.mjs', import.meta.url),
    'utf8'
  )
  const measure = source.slice(
    source.indexOf('function measure('),
    source.indexOf('function main(')
  )

  test('Home is shown and checked after the journey loop and before the settle pause', () => {
    const loop = measure.indexOf('while (Date.now() - startedAt < JOURNEY_MS)')
    const home = measure.indexOf("'maestro/memory/home.yaml'")
    const settle = measure.indexOf('pause(SETTLE_MS + SAMPLE_EVERY_MS)')
    assert.ok(loop >= 0 && home > loop && settle > home, 'loop, Home check, settle')
  })

  test('a failed Home check makes the run incomplete, and the duration is the runner clock', () => {
    assert.match(
      measure,
      /progress\.homeBeforeSettle\s*\?\s*summarizeRun\(samples, \{ journeyRanMs: journeyEndAt - startedAt \}\)\s*:\s*\{ problem: 'Home was not showing when the settle began' \}/
    )
  })
})
