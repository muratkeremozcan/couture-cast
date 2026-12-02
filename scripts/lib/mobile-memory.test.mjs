// Learning path Step 119: Expo SDK 56 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-119-expo-sdk-56-upgrade
//
// Story 6.15c AC4 (T11): the memory run's parsing, its completeness rules and the artifact the
// release hold reads. Each incomplete run must be refused with its own reason.
import assert from 'node:assert/strict'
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
  summarizeRun,
} from './mobile-memory.mjs'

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
    assert.match(liftProblem(artifact, 56, '56.0.24'), /android memory ratios 1\.200/)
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
  const report = (control, candidate, digest) => ({
    control: { summary: summarizeRun(run(control)) },
    candidate: { summary: summarizeRun(run(candidate)) },
    candidateDigest: digest,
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

  test('a regression over 10% is reported as held', () => {
    assert.match(
      joined(report({ settle: 240 }, { settle: 280 }, 'b'.repeat(64))).withinLimit,
      /android memory ratios/
    )
  })
})
