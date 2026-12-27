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
/** One artifact of main; `at` orders them. */
const artifact = (name, at, body, overrides = {}) => ({
  name,
  created_at: `2026-12-2${at}T04:00:00Z`,
  expired: false,
  body,
  workflow_run: { id: at, head_branch: 'main', head_repository_id: 1, repository_id: 1 },
  ...overrides,
})
const verdict = (...artifacts) =>
  nightlyVerdict({
    list: (name) => artifacts.filter((entry) => entry.name === name),
    read: (entry) => entry.body,
  })

describe('nightlyVerdict', () => {
  test('releases when the newest measurement of each platform is within its limit', () => {
    const result = verdict(
      artifact('android-memory-1', 6, report(110)),
      artifact('ios-memory-1', 6, report(120))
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
        artifact('android-memory-1', 5, report(100)),
        artifact('ios-memory-1', 5, report(100)),
        artifact(`${platform}-memory-2`, 6, report(over))
      )
      assert.equal(result.allowed, false)
      assert.match(
        result.lines.join('\n'),
        new RegExp(`${platform} memory ratios .*run 6`)
      )
    })

  test('a newer passing measurement clears an older failure', () => {
    const result = verdict(
      artifact('ios-memory-1', 5, report(130)),
      artifact('ios-memory-1', 6, report(105))
    )
    assert.equal(result.allowed, true)
  })

  test('an unfinished measurement does not hide the failure before it', () => {
    const result = verdict(
      artifact('ios-memory-1', 5, report(130)),
      artifact('ios-memory-1', 6, incomplete),
      artifact('ios-memory-1', 7, null)
    )
    assert.equal(result.allowed, false)
  })

  test('counts neither another branch, a fork nor an expired artifact', () => {
    const run = { id: 7, head_branch: 'main', head_repository_id: 1, repository_id: 1 }
    const result = verdict(
      artifact('ios-memory-1', 6, report(130)),
      artifact('ios-memory-1', 7, report(100), {
        workflow_run: { ...run, head_branch: 'fix' },
      }),
      artifact('ios-memory-1', 7, report(100), {
        workflow_run: { ...run, head_repository_id: 2 },
      }),
      artifact('ios-memory-1', 7, report(100), { expired: true })
    )
    assert.equal(result.allowed, false)
  })

  test('the lift stands when no measurement is left', () => {
    const result = verdict()
    assert.equal(result.allowed, true)
    assert.match(result.lines[0], /no recent measurement/)
  })
})
