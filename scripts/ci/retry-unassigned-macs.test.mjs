// Learning path Step 123: Make native nightly failures actionable.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-123-make-native-nightly-failures-actionable
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { parse } from 'yaml'
import {
  githubRunClient,
  MAX_ATTEMPTS,
  retryPlan,
  retryUnassigned,
  sweep,
  WATCHED,
} from './retry-unassigned-macs.mjs'

// The shapes GitHub returned for runs 51782594159 and 51772314302 on 2026-12-25.
const noMac = { name: 'watchOS native', conclusion: 'cancelled', runner_id: 0, steps: [] }
const failed = {
  name: 'ios-shard (1)',
  conclusion: 'failure',
  runner_id: 7,
  steps: [{ name: 'iOS shard flows' }],
}
const stopped = {
  name: 'ios-shard (2)',
  conclusion: 'cancelled',
  runner_id: 8,
  steps: [{ name: 'Checkout' }],
}
const passed = { name: 'ios-build', conclusion: 'success', runner_id: 9, steps: [{}] }
const HEAD = 'a'.repeat(40)
const run = (over = {}) => ({
  name: 'iOS native',
  html_url: 'https://github.com/o/r/actions/runs/5',
  conclusion: 'failure',
  run_attempt: 1,
  head_sha: HEAD,
  ...over,
})

test('a run repeats only when GitHub never gave a job a machine', () => {
  assert.equal(retryPlan(run(), [noMac, passed], HEAD).retry, true)
  assert.equal(retryPlan(run(), [failed, passed], HEAD).retry, false)
  assert.equal(retryPlan(run(), [stopped, passed], HEAD).retry, false)
  assert.equal(retryPlan(run({ conclusion: 'cancelled' }), [noMac], HEAD).retry, false)
})

test('an older commit is left to the next nightly', () => {
  assert.equal(retryPlan(run(), [noMac], 'b'.repeat(40)).retry, false)
})

test('the last attempt stays red', () => {
  assert.equal(
    retryPlan(run({ run_attempt: MAX_ATTEMPTS - 1 }), [noMac], HEAD).retry,
    true
  )
  assert.equal(retryPlan(run({ run_attempt: MAX_ATTEMPTS }), [noMac], HEAD).retry, false)
})

function github({ attempt = 1, pages, nightlies = [] }) {
  const calls = []
  const fetchImpl = async (url, { method }) => {
    const { pathname, searchParams } = new URL(url)
    if (pathname === '/repos/o/r/commits/main') return Response.json({ sha: HEAD })
    const route = pathname.replace(/^\/repos\/o\/r\/actions\/runs\/?/, '')
    calls.push(`${method} ${route}`)
    if (route === '') {
      assert.equal(searchParams.get('event'), 'schedule')
      assert.equal(searchParams.get('status'), 'failure')
      assert.equal(searchParams.get('created'), '>=2026-12-24T12:00:00Z')
      return Response.json({ workflow_runs: nightlies })
    }
    if (route === '5') return Response.json(run({ run_attempt: attempt }))
    if (route === `5/attempts/${attempt}/jobs`)
      return Response.json({ jobs: pages[Number(searchParams.get('page')) - 1] })
    if (route === '5/rerun-failed-jobs') return new Response(null, { status: 201 })
    return new Response(null, { status: 404 })
  }
  return { calls, client: githubRunClient({ repository: 'o/r', token: 't', fetchImpl }) }
}

test('the repeat finds a missing Mac on a later page and reports the real failure first', async () => {
  const { calls, client } = github({
    attempt: 2,
    pages: [Array.from({ length: 100 }, () => passed), [failed, noMac]],
  })
  let summary
  await retryUnassigned({
    id: '5',
    client,
    report(text) {
      assert.ok(!calls.includes('POST 5/rerun-failed-jobs'))
      summary = text
    },
  })
  assert.equal(calls.at(-1), 'POST 5/rerun-failed-jobs')
  assert.match(
    summary,
    /Failed on a machine:\n- ios-shard \(1\)\n\nNever got a machine:\n- watchOS native/
  )
  assert.match(summary, /Attempt 3 of 4 is starting\./)
})

test('a real failure alone is reported and left red', async () => {
  const { calls, client } = github({ pages: [[failed]] })
  await retryUnassigned({ id: '5', client, report: String })
  assert.ok(!calls.some((call) => call.startsWith('POST')))
})

test('the hourly sweep repeats a watched nightly and leaves the others alone', async () => {
  const { calls, client } = github({
    pages: [[noMac]],
    nightlies: [
      { id: 6, path: '.github/workflows/android-native.yml' },
      { id: 5, path: '.github/workflows/ios-native.yml' },
    ],
  })
  await sweep({ now: Date.parse('2026-12-25T12:00:00Z'), client, report: String })
  assert.deepEqual(calls, [
    'GET ',
    'GET 5',
    'GET 5/attempts/1/jobs',
    'POST 5/rerun-failed-jobs',
  ])
})

test('one refused run leaves the sweep to the next, then fails the job', async () => {
  const { calls, client } = github({
    pages: [[noMac]],
    nightlies: [
      { id: 404, path: '.github/workflows/watchos-native.yml' },
      { id: 5, path: '.github/workflows/ios-native.yml' },
    ],
  })
  await assert.rejects(
    sweep({ now: Date.parse('2026-12-25T12:00:00Z'), client, report: String }),
    /github_api_failed: GET \/actions\/runs\/404 404/
  )
  assert.equal(calls.at(-1), 'POST 5/rerun-failed-jobs')
})

test('a refused repeat fails the job', async () => {
  const { client } = github({ pages: [[noMac]] })
  const refused = {
    ...client,
    rerunFailed: () =>
      githubRunClient({
        repository: 'o/r',
        token: 't',
        fetchImpl: async () => new Response(null, { status: 403 }),
      }).rerunFailed('5'),
  }
  await assert.rejects(
    retryUnassigned({ id: '5', client: refused, report: String }),
    /github_api_failed: POST \/actions\/runs\/5\/rerun-failed-jobs 403/
  )
})

test('every scheduled workflow with a macOS job is watched', () => {
  const directory = fileURLToPath(new URL('../../.github/workflows/', import.meta.url))
  const workflows = new Map(
    readdirSync(directory)
      .filter((file) => file.endsWith('.yml'))
      .map((file) => [file, parse(readFileSync(directory + file, 'utf8'))])
  )
  // `runs-on` can be an expression, so any mention of a macOS or Xcode image counts.
  const usesMac = (file) =>
    Object.values(workflows.get(file).jobs).some((job) =>
      job.uses?.startsWith('./.github/workflows/')
        ? usesMac(job.uses.split('/').at(-1))
        : /macos|xcode/i.test(JSON.stringify([job['runs-on'], job.strategy ?? '']))
    )
  const scheduled = [...workflows.keys()]
    .filter((file) => workflows.get(file).on?.schedule && usesMac(file))
    .sort()
  const watched = workflows.get('nightly-mac-retry.yml').on.workflow_run.workflows
  assert.ok(scheduled.length > 0)
  assert.deepEqual([...WATCHED].sort(), scheduled)
  assert.deepEqual(
    [...watched].sort(),
    scheduled.map((file) => workflows.get(file).name).sort()
  )
})
