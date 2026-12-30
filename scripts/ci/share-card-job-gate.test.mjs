// Learning path Step 48: Safe branded share-card export.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-48-safe-branded-share-card-export
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { describe, test } from 'node:test'
import {
  assertShareCardJobs,
  automaticEvents,
  automaticShareCardJobs,
  laneJobName,
  requiredShareCardJobs,
  shareCardLane,
} from './share-card-job-gate.mjs'
import { LANES } from './lanes.mjs'

const results = (override = {}) =>
  Object.fromEntries(
    requiredShareCardJobs.map((name) => [name, { result: override[name] ?? 'success' }])
  )
const deviceLanes = requiredShareCardJobs.filter(
  (name) => !automaticShareCardJobs.includes(name)
)
// On an automatic event the device lanes are skipped by their job-level condition.
const automaticResults = (override = {}) =>
  results(
    Object.fromEntries([
      ...deviceLanes.map((name) => [name, 'skipped']),
      ...Object.entries(override),
    ])
  )
// The lanes job's plan for a pull request whose diff runs, or skips, the browser lane.
const browserRuns = { [shareCardLane]: true, 'web-e2e': false }
const browserSkipped = { [shareCardLane]: false, 'web-e2e': true }
// The workflow's needs always include the lanes job; a test that names no lanes result gets a
// successful one, as every run where the plan exists does.
const withLanes = (value) => {
  try {
    const parsed = JSON.parse(value)
    if (
      parsed &&
      typeof parsed === 'object' &&
      !Array.isArray(parsed) &&
      !(laneJobName in parsed)
    )
      return JSON.stringify({ ...parsed, [laneJobName]: { result: 'success' } })
  } catch {
    // Malformed input stays as it is: those cases test the refusal.
  }
  return value
}
const cli = (value, event, plan) =>
  spawnSync(process.execPath, ['scripts/ci/share-card-job-gate.mjs'], {
    encoding: 'utf8',
    env: {
      PATH: process.env.PATH,
      ...(value === undefined ? {} : { CC68_JOB_RESULTS: withLanes(value) }),
      ...(event === undefined ? {} : { CC68_EVENT_NAME: event }),
      ...(plan === undefined ? {} : { CC68_LANE_PLAN: JSON.stringify(plan) }),
    },
  })

describe('share-card aggregate job gate', () => {
  test('requires both API32 shards and their evidence, the browser lane, the five Android36 partitions, and the Android36 matrix shard evidence', () => {
    assert.deepEqual([...requiredShareCardJobs].sort(), [
      'android36-controls',
      'android36-interaction',
      'android36-matrix-evidence',
      'android36-native-matrix',
      'android36-original',
      'android36-release-font',
      'browser-acceptance',
      'original-resource',
      'original-resource-evidence',
    ])
  })

  test('passes only when every required job succeeded', () => {
    assert.deepEqual(
      assertShareCardJobs(results(), 'workflow_dispatch'),
      requiredShareCardJobs
    )
    const ok = cli(JSON.stringify(results()), 'workflow_dispatch')
    assert.equal(ok.status, 0, ok.stderr)
    assert.match(ok.stdout, /Required share-card jobs passed/)
  })

  for (const name of requiredShareCardJobs)
    for (const outcome of ['failure', 'skipped', 'cancelled']) {
      test(`${outcome} ${name} fails the helper and the CLI`, () => {
        const value = results({ [name]: outcome })
        assert.throws(
          () => assertShareCardJobs(value, 'workflow_dispatch'),
          new RegExp(`failed: ${name}$`)
        )
        const run = cli(JSON.stringify(value), 'workflow_dispatch')
        assert.equal(run.status, 1)
        assert.ok(run.stderr.includes(name))
      })
    }

  for (const name of requiredShareCardJobs)
    test(`a missing ${name} result is refused`, () => {
      const value = results()
      delete value[name]
      assert.throws(
        () => assertShareCardJobs(value, 'workflow_dispatch'),
        /share_card_job_results_invalid/
      )
      assert.equal(cli(JSON.stringify(value), 'workflow_dispatch').status, 1)
    })

  test('an empty result of any required job fails', () => {
    for (const name of requiredShareCardJobs) {
      const value = results()
      value[name] = {}
      assert.throws(
        () => assertShareCardJobs(value, 'workflow_dispatch'),
        new RegExp(name)
      )
      value[name] = null
      assert.throws(
        () => assertShareCardJobs(value, 'workflow_dispatch'),
        new RegExp(name)
      )
    }
  })

  test('extra, malformed or absent results are refused without echoing supplied values', () => {
    const secret = 'cc68-secret-marker'
    for (const raw of [
      JSON.stringify({ ...results(), [secret]: { result: 'success' } }),
      JSON.stringify([results()]),
      JSON.stringify(null),
      JSON.stringify('success'),
      `{${secret}`,
      '',
      undefined,
    ]) {
      const run = cli(raw, 'workflow_dispatch')
      assert.equal(run.status, 1)
      assert.equal(run.stderr.trim(), 'share_card_job_results_invalid')
      assert.equal(run.stdout.includes(secret) || run.stderr.includes(secret), false)
    }
  })

  test('a success lookalike does not pass', () => {
    for (const result of ['Success', 'success ', 'successful', true, 1])
      assert.throws(() =>
        assertShareCardJobs(results({ 'original-resource': result }), 'workflow_dispatch')
      )
  })

  describe('pull_request', () => {
    test('only the browser lane runs on a pull request', () => {
      assert.deepEqual([...automaticShareCardJobs], ['browser-acceptance'])
      assert.deepEqual(deviceLanes.sort(), [
        'android36-controls',
        'android36-interaction',
        'android36-matrix-evidence',
        'android36-native-matrix',
        'android36-original',
        'android36-release-font',
        'original-resource',
        'original-resource-evidence',
      ])
    })

    test('passes when the browser lane succeeded and every device lane was skipped', () => {
      assert.deepEqual(
        assertShareCardJobs(automaticResults(), 'pull_request', browserRuns),
        requiredShareCardJobs
      )
      const ok = cli(JSON.stringify(automaticResults()), 'pull_request', browserRuns)
      assert.equal(ok.status, 0, ok.stderr)
      assert.match(ok.stdout, /Required share-card jobs passed/)
    })

    for (const outcome of ['failure', 'skipped', 'cancelled']) {
      test(`${outcome} browser-acceptance fails on a pull request`, () => {
        const value = automaticResults({ 'browser-acceptance': outcome })
        assert.throws(
          () => assertShareCardJobs(value, 'pull_request', browserRuns),
          /failed: browser-acceptance$/
        )
        assert.equal(cli(JSON.stringify(value), 'pull_request', browserRuns).status, 1)
      })
    }

    for (const name of deviceLanes)
      for (const outcome of ['success', 'failure', 'cancelled']) {
        test(`${outcome} ${name} fails on a pull request: it must be skipped`, () => {
          const value = automaticResults({ [name]: outcome })
          assert.throws(
            () => assertShareCardJobs(value, 'pull_request', browserRuns),
            new RegExp(`failed: ${name}$`)
          )
          assert.equal(cli(JSON.stringify(value), 'pull_request', browserRuns).status, 1)
        })
      }
  })

  describe('the lane plan on a pull request', () => {
    test('names a lane that gates browser-acceptance in this workflow', () => {
      assert.equal(LANES[shareCardLane].workflow, 'pr-share-card-native.yml')
      assert.deepEqual(LANES[shareCardLane].jobs, [...automaticShareCardJobs])
    })

    test('a browser lane the plan skipped passes when it was skipped', () => {
      const value = automaticResults({ 'browser-acceptance': 'skipped' })
      assert.deepEqual(
        assertShareCardJobs(value, 'pull_request', browserSkipped),
        requiredShareCardJobs
      )
      const ok = cli(JSON.stringify(value), 'pull_request', browserSkipped)
      assert.equal(ok.status, 0, ok.stderr)
    })

    for (const outcome of ['success', 'failure', 'cancelled'])
      test(`a browser lane the plan skipped fails when it reports ${outcome}`, () => {
        const value = automaticResults({ 'browser-acceptance': outcome })
        assert.throws(
          () => assertShareCardJobs(value, 'pull_request', browserSkipped),
          /failed: browser-acceptance$/
        )
      })

    test('a plan that skips the browser lane still requires every device lane skipped', () => {
      for (const name of deviceLanes)
        assert.throws(
          () =>
            assertShareCardJobs(
              automaticResults({ 'browser-acceptance': 'skipped', [name]: 'success' }),
              'pull_request',
              browserSkipped
            ),
          new RegExp(`failed: ${name}$`)
        )
    })

    test('a missing or unreadable plan fails a pull request without echoing it', () => {
      const secret = 'cc68-secret-marker'
      for (const plan of [
        undefined,
        null,
        [],
        'share-card',
        {},
        { [shareCardLane]: 'false' },
      ])
        assert.throws(
          () => assertShareCardJobs(automaticResults(), 'pull_request', plan),
          /share_card_lane_plan_invalid/
        )
      for (const raw of ['', `{${secret}`, 'null']) {
        const run = spawnSync(process.execPath, ['scripts/ci/share-card-job-gate.mjs'], {
          encoding: 'utf8',
          env: {
            PATH: process.env.PATH,
            CC68_JOB_RESULTS: withLanes(JSON.stringify(automaticResults())),
            CC68_EVENT_NAME: 'pull_request',
            CC68_LANE_PLAN: raw,
          },
        })
        assert.equal(run.status, 1)
        assert.equal(run.stderr.trim(), 'share_card_lane_plan_invalid')
        assert.equal(run.stdout.includes(secret) || run.stderr.includes(secret), false)
      }
    })

    test('the CLI reads the plan from its own variable and ignores the lanes job result', () => {
      const value = {
        ...automaticResults({ 'browser-acceptance': 'skipped' }),
        [laneJobName]: { result: 'success', outputs: { plan: '{}' } },
      }
      const ok = cli(JSON.stringify(value), 'pull_request', browserSkipped)
      assert.equal(ok.status, 0, ok.stderr)
    })
  })

  // Owner, 2026-12-29: the device lanes drive Maestro, so main and the nightly skip them and
  // require the browser lane alone.
  for (const event of ['push', 'schedule'])
    describe(`${event} requires the browser lane and nothing else`, () => {
      test('passes when the browser lane succeeded and every device lane was skipped', () => {
        assert.deepEqual(
          assertShareCardJobs(automaticResults(), event),
          requiredShareCardJobs
        )
        const ok = cli(JSON.stringify(automaticResults()), event)
        assert.equal(ok.status, 0, ok.stderr)
      })

      for (const outcome of ['failure', 'skipped', 'cancelled'])
        test(`${outcome} browser-acceptance fails`, () => {
          const value = automaticResults({ 'browser-acceptance': outcome })
          assert.throws(
            () => assertShareCardJobs(value, event, browserRuns),
            /failed: browser-acceptance$/
          )
          assert.equal(cli(JSON.stringify(value), event, browserRuns).status, 1)
        })

      // The plan runs every lane off a pull request; a plan that says otherwise skips nothing.
      test('a plan skipping the browser lane does not excuse it', () => {
        const value = automaticResults({ 'browser-acceptance': 'skipped' })
        assert.throws(
          () => assertShareCardJobs(value, event, browserSkipped),
          /failed: browser-acceptance$/
        )
        assert.equal(cli(JSON.stringify(value), event, browserSkipped).status, 1)
      })

      for (const name of deviceLanes)
        for (const outcome of ['success', 'failure', 'cancelled'])
          test(`${outcome} ${name} fails: it must be skipped`, () => {
            const value = automaticResults({ [name]: outcome })
            assert.throws(
              () => assertShareCardJobs(value, event),
              new RegExp(`failed: ${name}$`)
            )
            assert.equal(cli(JSON.stringify(value), event).status, 1)
          })
    })

  describe('a manual dispatch, and any event the gate does not name, requires every lane', () => {
    test('the automatic events are pull_request, push and schedule', () => {
      assert.deepEqual([...automaticEvents], ['pull_request', 'push', 'schedule'])
    })

    for (const event of ['workflow_dispatch', 'merge_group', undefined])
      for (const name of deviceLanes)
        test(`a skipped ${name} fails on ${event}`, () => {
          const value = results({ [name]: 'skipped' })
          assert.throws(
            () => assertShareCardJobs(value, event),
            new RegExp(`failed: ${name}$`)
          )
          assert.equal(cli(JSON.stringify(value), event).status, 1)
        })

    test('a plan skipping the browser lane does not excuse it on workflow_dispatch', () => {
      const value = results({ 'browser-acceptance': 'skipped' })
      assert.throws(
        () => assertShareCardJobs(value, 'workflow_dispatch', browserSkipped),
        /failed: browser-acceptance$/
      )
      assert.equal(
        cli(JSON.stringify(value), 'workflow_dispatch', browserSkipped).status,
        1
      )
    })

    test('the automatic skip pattern fails on every other event', () => {
      for (const event of ['workflow_dispatch', 'merge_group', 'Pull_Request', ''])
        assert.throws(
          () => assertShareCardJobs(automaticResults(), event, browserRuns),
          /share_card_required_jobs_failed: original-resource, /
        )
      assert.equal(
        cli(JSON.stringify(automaticResults()), undefined, browserRuns).status,
        1
      )
    })
  })
})

describe('the lanes job result (PR 212 review)', () => {
  // A lanes job can fail after writing its plan output (the summary write comes later), so a
  // plan that skips the browser lane must not pass the gate unless the lanes job succeeded.
  for (const lanes of ['failure', 'cancelled', 'skipped'])
    test(`a ${lanes} lanes job fails the gate even with a readable plan`, () => {
      const run = cli(
        JSON.stringify({
          ...automaticResults({ 'browser-acceptance': 'skipped' }),
          [laneJobName]: { result: lanes },
        }),
        'pull_request',
        browserSkipped
      )
      assert.equal(run.status, 1)
      assert.equal(run.stderr.trim(), 'share_card_lanes_job_failed')
    })

  test('a successful lanes job and a planned skip pass', () => {
    const run = cli(
      JSON.stringify({
        ...automaticResults({ 'browser-acceptance': 'skipped' }),
        [laneJobName]: { result: 'success' },
      }),
      'pull_request',
      browserSkipped
    )
    assert.equal(run.status, 0, run.stderr)
  })
})
