// Learning path Step 122: Expo SDK 58 upgrade and live font-scale fix.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-122-expo-sdk-58-upgrade-and-live-font-scale-fix
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { nightlyVerdict } from './nightly-memory.mjs'

const report = (settledMb) => ({
  control: { summary: { peakMb: 100, settledMb: 100 } },
  candidate: { summary: { peakMb: 100, settledMb } },
})
const incomplete = {
  control: { summary: { peakMb: 100, settledMb: 100 } },
  candidate: { summary: { problem: 'no samples' } },
}
/** One native run of main; `id` orders the runs. `memory` maps an attempt to its report. */
const run = (platform, id, memory, overrides = {}) => ({
  platform,
  id,
  created_at: `2026-12-2${id}T04:00:00Z`,
  head_branch: 'main',
  head_repository: { id: 1 },
  repository: { id: 1 },
  memory,
  ...overrides,
})
const verdict = (...runs) =>
  nightlyVerdict({
    runs: (platform) => runs.filter((entry) => entry.platform === platform),
    artifacts: ({ platform, memory, expired = false }) => [
      { name: `${platform}-upgrade-1`, expired: false },
      ...Object.keys(memory).map((attempt) => ({
        name: `${platform}-memory-${attempt}`,
        expired,
      })),
    ],
    read: ({ memory }, { name }) => memory[name.split('-').at(-1)],
  })

describe('nightlyVerdict', () => {
  test('releases when the newest measurement of each platform is within its limit', () => {
    const result = verdict(
      run('android', 6, { 1: report(110) }),
      run('ios', 6, { 1: report(120) })
    )
    assert.equal(result.allowed, true)
    assert.deepEqual(result.lines, [
      'android: within the limit (run 6)',
      'ios: within the limit (run 6)',
    ])
  })

  for (const [platform, over] of [
    ['android', 111],
    ['ios', 121],
  ])
    test(`refuses when the newest ${platform} measurement is over its limit`, () => {
      const result = verdict(
        run('android', 5, { 1: report(100) }),
        run('ios', 5, { 1: report(100) }),
        run(platform, 6, { 1: report(over) })
      )
      assert.equal(result.allowed, false)
      assert.match(
        result.lines.join('\n'),
        new RegExp(`${platform} memory ratios .*run 6`)
      )
    })

  test('a newer passing measurement clears an older failure', () => {
    const result = verdict(
      run('ios', 5, { 1: report(130) }),
      run('ios', 6, { 1: report(105) })
    )
    assert.equal(result.allowed, true)
  })

  test('the last attempt of a run counts, past the ninth too', () => {
    const attempts = { 9: report(100), 10: report(130) }
    assert.equal(verdict(run('ios', 6, attempts)).allowed, false)
  })

  test('an unfinished measurement does not hide the failure before it', () => {
    const result = verdict(
      run('ios', 5, { 1: report(130) }),
      run('ios', 6, { 1: incomplete }),
      run('ios', 7, { 1: null }),
      run('ios', 8, {})
    )
    assert.equal(result.allowed, false)
  })

  test('counts neither another branch, a fork nor an expired artifact', () => {
    const passing = { 1: report(100) }
    const result = verdict(
      run('ios', 6, { 1: report(130) }),
      run('ios', 7, passing, { head_branch: 'fix' }),
      run('ios', 7, passing, { head_repository: { id: 2 } }),
      run('ios', 7, passing, { head_repository: null }),
      run('ios', 7, passing, { expired: true })
    )
    assert.equal(result.allowed, false)
  })

  test('the lift stands when no measurement is left', () => {
    const result = verdict()
    assert.equal(result.allowed, true)
    assert.match(result.lines[0], /no recent measurement/)
  })
})
