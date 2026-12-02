// Learning path Step 115: CI coverage gaps.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-115-ci-coverage-gaps
// Story 8.8 AC1: the Story 6.5 acceptance suites and native notification journeys run in CI on
// main, nightly and on dispatch, never on a pull request. The failure this guards against is a
// hollow green: the env flag set but no file selected, a suite that self-skips, or a native job
// that never reaches a notification journey. Each acceptance job therefore names its one file
// and proves from the JSON report that the file ran with every test passed and none skipped.
//
// The 20-minute PR ceiling and the no-macOS-on-PR rule stay with pr-job-ceilings.test.mjs, and
// the iOS job's place in ios-native-jobs.yml with ios-native-workflow.test.mjs.
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, test } from 'node:test'
import { parse } from 'yaml'

const root = fileURLToPath(new URL('../../', import.meta.url))
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const WORKFLOW = '.github/workflows/story65-acceptance.yml'
const workflow = parse(read(WORKFLOW))
const jobs = workflow.jobs ?? {}

const ACCEPTANCE_FILES = readdirSync(path.join(root, 'apps/api/integration'))
  .filter((name) => name.endsWith('.acceptance.spec.ts'))
  .sort()

/** Every string a job carries: env values, step names, run scripts, with inputs. */
const jobText = (job) => JSON.stringify(job)
const stepsOf = (job) => job.steps ?? []
const runsOf = (job) =>
  stepsOf(job)
    .map((step) => String(step.run ?? ''))
    .join('\n')
/** Job env merged over workflow env, then each step's env (the step wins). */
const envAt = (job, step = {}) => ({ ...workflow.env, ...job.env, ...step.env })

/**
 * The acceptance legs: one per matrix entry for a matrix job, one per plain job. Each leg's
 * `files` are the acceptance files its own entry (or plain job) names.
 */
function acceptanceLegs() {
  const legs = []
  for (const [id, job] of Object.entries(jobs)) {
    if (!/RUN_STORY65_ACCEPTANCE/.test(jobText(job))) continue
    const matrix = job.strategy?.matrix
    const entries = matrix
      ? (matrix.include ??
        Object.entries(matrix)
          .filter(([, values]) => Array.isArray(values))
          .flatMap(([key, values]) => values.map((value) => ({ [key]: value }))))
      : [undefined]
    for (const entry of entries) {
      const text = entry ? JSON.stringify(entry) : jobText(job)
      const files = ACCEPTANCE_FILES.filter((file) =>
        text.includes(file.replace(/\.acceptance\.spec\.ts$/, ''))
      )
      legs.push({ id, job, entry, files })
    }
  }
  return legs
}

describe('Story 6.5 acceptance workflow triggers', () => {
  test('the four acceptance suites the ledger names still exist', () => {
    assert.deepEqual(ACCEPTANCE_FILES, [
      'community-flag-cache-timeline.acceptance.spec.ts',
      'community-push-herd.acceptance.spec.ts',
      'community-realtime-load.acceptance.spec.ts',
      'community-retention-cutoffs.acceptance.spec.ts',
    ])
  })

  test('runs on a push to main, on a schedule and on dispatch', () => {
    const on = workflow.on
    assert.ok(on && typeof on === 'object', 'on is a map')
    assert.deepEqual(on.push?.branches, ['main'])
    assert.ok(Array.isArray(on.schedule) && on.schedule.length > 0, 'nightly cron')
    assert.ok('workflow_dispatch' in on, 'manual dispatch')
  })

  test('never runs on a pull request (minutes-long lanes; PR budget is 20 minutes)', () => {
    assert.equal('pull_request' in workflow.on, false)
    assert.equal('pull_request_target' in workflow.on, false)
  })

  test('the push path filter wakes on the suites, their harness, the runner and the workflow', () => {
    const paths = workflow.on.push.paths
    if (!paths) return // no filter: every push to main runs it
    const matches = (file) => {
      let hit = false
      for (const pattern of paths) {
        const negated = pattern.startsWith('!')
        const glob = negated ? pattern.slice(1) : pattern
        const re = new RegExp(
          '^' +
            glob
              .replace(/[.+^${}()|[\]\\]/g, '\\$&')
              .replace(/\*\*\/?/g, '§DS§')
              .replace(/\*/g, '[^/]*')
              .replace(/§DS§/g, '.*') +
            '$'
        )
        if (re.test(file)) hit = !negated
      }
      return hit
    }
    for (const file of [
      ...ACCEPTANCE_FILES.map((name) => `apps/api/integration/${name}`),
      'apps/api/integration/helpers/community-engagement-harness.ts',
      'apps/api/integration/helpers/community-acceptance.ts',
      'apps/api/src/modules/community/community-engagement.service.ts',
      'apps/api/vitest.config.ts',
      'scripts/run-story65-native.mjs',
      'maestro/story65/community-notification-tap.yaml',
      WORKFLOW,
    ]) {
      assert.ok(matches(file), `a change to ${file} must wake the workflow on main`)
    }
  })

  test('every job has a timeout', () => {
    for (const [id, job] of Object.entries(jobs)) {
      if (job.uses) continue
      assert.ok(Number(job['timeout-minutes']) > 0, `${id} has timeout-minutes`)
    }
  })

  test('no macOS job here: the iOS journeys run in ios-native.yml, nightly and on dispatch', () => {
    for (const [id, job] of Object.entries(jobs)) {
      assert.doesNotMatch(String(job['runs-on'] ?? ''), /macos/i, id)
    }
  })
})

describe('Story 6.5 acceptance jobs', () => {
  const legs = acceptanceLegs()

  test('one leg per suite, each naming exactly its own file', () => {
    assert.equal(legs.length, ACCEPTANCE_FILES.length, 'one leg per acceptance file')
    for (const leg of legs) {
      assert.equal(
        leg.files.length,
        1,
        `${leg.id} ${JSON.stringify(leg.entry)} names one file`
      )
    }
    assert.deepEqual(legs.map((leg) => leg.files[0]).sort(), ACCEPTANCE_FILES)
  })

  for (const leg of acceptanceLegs()) {
    const name = `${leg.id}${leg.entry ? ` ${JSON.stringify(leg.entry)}` : ''}`

    test(`${name}: sets RUN_STORY65_ACCEPTANCE=true where vitest runs`, () => {
      const vitestSteps = stepsOf(leg.job).filter((step) =>
        /vitest/.test(String(step.run ?? ''))
      )
      assert.ok(vitestSteps.length > 0, 'a step runs vitest')
      for (const step of vitestSteps) {
        assert.equal(String(envAt(leg.job, step).RUN_STORY65_ACCEPTANCE), 'true')
      }
    })

    test(`${name}: runs vitest on one named file with a JSON report, never a bare directory`, () => {
      const runs = runsOf(leg.job)
      assert.match(runs, /--reporter[= ]json/, 'JSON reporter')
      assert.match(runs, /--outputFile/, 'report written to a file')
      assert.match(runs, /acceptance\.spec\.ts|\$\{\{\s*matrix\./, 'the file is named')
      assert.doesNotMatch(runs, /passWithNoTests/, 'zero files must fail')
    })

    test(`${name}: a later step fails unless the report shows the file ran, all passed, none skipped`, () => {
      const steps = stepsOf(leg.job)
      const runIndex = steps.findIndex((step) => /vitest/.test(String(step.run ?? '')))
      const check = steps
        .slice(runIndex + 1)
        .find((step) =>
          /numPassedTests|numTotalTests|testResults/.test(String(step.run ?? ''))
        )
      assert.ok(check, 'a report check step follows the vitest step')
      const body = String(check.run)
      assert.match(body, /numPendingTests|pending|skipped/, 'checks skipped tests')
      assert.match(body, /numFailedTests|failed/, 'checks failed tests')
      assert.match(body, /numTotalTests|testResults/, 'checks that tests ran at all')
      // The check must run when vitest failed too, or a crash before the report is invisible.
      assert.match(
        String(check.if ?? ''),
        /always\(\)|!cancelled\(\)|failure/,
        'runs after a failure'
      )
    })

    test(`${name}: pg17 and Redis services, owned Redis URL and isolated database`, () => {
      const services = leg.job.services ?? {}
      const images = Object.values(services).map((svc) => String(svc.image ?? ''))
      assert.ok(
        images.some((image) => /^postgres:17/.test(image)),
        `pg17 service (${images})`
      )
      assert.ok(
        images.some((image) => /^redis:/.test(image)),
        `Redis service (${images})`
      )
      const vitestStep = stepsOf(leg.job).find((step) =>
        /vitest/.test(String(step.run ?? ''))
      )
      const env = envAt(leg.job, vitestStep)
      assert.match(
        String(env.STORY65_OWNED_REDIS_URL ?? ''),
        /^redis:\/\/(127\.0\.0\.1|localhost):\d+/
      )
      for (const key of ['DATABASE_URL', 'INTEGRATION_TEST_DATABASE_URL']) {
        if (env[key] === undefined) continue
        assert.doesNotMatch(
          String(env[key]),
          /:54322\b/,
          `${key} never the default local Supabase`
        )
      }
    })

    test(`${name}: uploads its report and evidence even on failure`, () => {
      const upload = stepsOf(leg.job).find((step) =>
        /upload-artifact/.test(String(step.uses ?? ''))
      )
      assert.ok(upload, 'an upload step')
      assert.match(String(upload.if ?? ''), /always\(\)|!cancelled\(\)/)
    })
  }
})

describe('Story 6.5 native notification journeys', () => {
  const NATIVE_RUNNER = 'scripts/run-story65-native.mjs'
  const JOURNEYS = [
    'notification-permission.yaml',
    'android-tap-shade-notification.yaml',
    'ios-tap-notification.yaml',
    'community-notification-tap.yaml',
  ]

  /** maestro/story65 files the runner calls, plus everything they reach through runFlow. */
  function reachableFlows() {
    const runner = read(NATIVE_RUNNER)
    const direct = [...runner.matchAll(/maestro\(\s*'([^']+\.yaml)'/g)].map((m) => m[1])
    const seen = new Set()
    const queue = [...direct]
    while (queue.length) {
      const file = queue.pop()
      if (seen.has(file)) continue
      seen.add(file)
      const full = path.join(root, 'maestro/story65', file)
      if (!existsSync(full)) continue
      const text = readFileSync(full, 'utf8')
      for (const m of text.matchAll(/(?:runFlow:\s*|file:\s*)([\w./-]+\.yaml)/g)) {
        queue.push(path.normalize(m[1]))
      }
    }
    return seen
  }

  test('the runner reaches all four journeys the ledger names', () => {
    const reachable = reachableFlows()
    for (const journey of JOURNEYS) {
      assert.ok(reachable.has(journey), `${journey} reachable from ${NATIVE_RUNNER}`)
    }
  })

  test('the runner holds no machine-local tool path', () => {
    const runner = read(NATIVE_RUNNER)
    assert.doesNotMatch(runner, /['"`]\/Users\//, 'no /Users/ literal')
    assert.doesNotMatch(runner, /\/opt\/homebrew/, 'no /opt/homebrew literal')
  })

  const androidJob = Object.entries(jobs).find(
    ([, job]) =>
      !/RUN_STORY65_ACCEPTANCE/.test(jobText(job)) && /story65/.test(runsOf(job))
  )

  test('an Android job runs the journeys on Linux', () => {
    assert.ok(androidJob, 'a job runs the story65 native journeys')
    const [id, job] = androidJob
    assert.match(String(job['runs-on']), /ubuntu/, `${id} runs on ubuntu`)
  })

  /** The journeys script the Android job calls, read from disk. */
  function journeysScript() {
    const [, job] = androidJob
    const runs = runsOf(job)
    const ref = runs.match(/scripts\/ci\/story65[\w-]*\.(?:sh|mjs)/)
    assert.ok(ref, 'the job calls a scripts/ci/story65-* journeys script')
    return { file: ref[0], text: read(ref[0]) }
  }

  test('the journeys script drives every command and case through the runner', () => {
    const { file, text } = journeysScript()
    assert.match(text, /run-story65-native\.mjs/, `${file} calls the runner`)
    for (const command of ['prepare', 'signin', 'permission', 'tap']) {
      assert.match(text, new RegExp(`\\b${command}\\b`), `${file}: ${command}`)
    }
    for (const permissionCase of ['denied', 'granted', 'revoked']) {
      assert.match(
        text,
        new RegExp(`\\b${permissionCase}\\b`),
        `${file}: permission ${permissionCase}`
      )
    }
    for (const tapCase of ['warm', 'background', 'cold', 'expired', 'unavailable']) {
      assert.match(text, new RegExp(`\\b${tapCase}\\b`), `${file}: tap ${tapCase}`)
    }
  })

  test('the journeys script stops at the first failure', () => {
    const { file, text } = journeysScript()
    if (file.endsWith('.sh')) {
      assert.match(
        text,
        /set -[a-z]*e[a-z]*o pipefail|set -euo pipefail|set -eo pipefail/,
        `${file} uses set -e and pipefail`
      )
    } else {
      assert.doesNotMatch(
        text,
        /catch\s*\(\s*\w*\s*\)\s*\{\s*\}/,
        `${file} swallows no error`
      )
    }
  })

  test('the Android job keeps OTPs and the Auth Admin key out of artifacts', () => {
    const [, job] = androidJob
    for (const step of stepsOf(job).filter((s) =>
      /upload-artifact/.test(String(s.uses ?? ''))
    )) {
      const uploaded = String(step.with?.path ?? '')
      assert.doesNotMatch(uploaded, /\.env|auth|secret|otp/i, `upload path ${uploaded}`)
    }
  })
})
