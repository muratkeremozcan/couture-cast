// Runs a nightly's failed jobs again when GitHub never gave one of them a Mac. On a busy day such a
// job waits, then ends as cancelled with no steps and the note "The job was not acquired by Runner
// of type hosted". On 2026-12-25 that turned three nightlies red without running one test.
//
// Learning path Step 123: Make native nightly failures actionable.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-123-make-native-nightly-failures-actionable
//
// GitHub can only repeat every failed job of a run, so a real failure runs again too. Each one is
// written to this run's summary first, so a second attempt that passes cannot hide it.
//
//   RUN_ID=<id> node scripts/ci/retry-unassigned-macs.mjs   the nightly that just finished
//   node scripts/ci/retry-unassigned-macs.mjs               every nightly of the last day
//
// The second form runs hourly. GitHub does not say that a repeat started with a workflow's own token
// reports its end as an event, so a second missing Mac could otherwise go unnoticed.
import { appendFileSync, realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/** The first run and three more. A run still short of a Mac after that stays red. */
export const MAX_ATTEMPTS = 4

/**
 * The scheduled workflows with a macOS job. By file: a run whose workflow sets `run-name` reports
 * that as its name.
 */
export const WATCHED = [
  'ios-native.yml',
  'pr-accessibility-focus.yml',
  'pr-share-native-unit.yml',
  'watchos-native.yml',
]
const DAY_MS = 24 * 60 * 60 * 1000

/** A job GitHub cancelled before any machine took it. */
export const neverAssigned = (job) =>
  job.conclusion === 'cancelled' && !job.runner_id && (job.steps ?? []).length === 0

/**
 * What to do with a finished run. A run somebody cancelled concludes as `cancelled`, so only a
 * `failure` is repeated. Once main has moved on, the next nightly tests the newer commit, and a
 * repeat would spend the few Macs on the old one.
 * @param {{ conclusion: string, run_attempt: number, head_sha: string }} run
 * @param {{ name: string, conclusion: string, runner_id?: number, steps?: unknown[] }[]} jobs
 * @param {string} mainHead
 */
export function retryPlan(run, jobs, mainHead) {
  const unassigned = jobs.filter(neverAssigned).map((job) => job.name)
  const failed = jobs.filter((job) => job.conclusion === 'failure').map((job) => job.name)
  const outOfAttempts = run.run_attempt >= MAX_ATTEMPTS
  const outdated = run.head_sha !== mainHead
  return {
    unassigned,
    failed,
    outOfAttempts,
    outdated,
    retry:
      run.conclusion === 'failure' &&
      unassigned.length > 0 &&
      !outOfAttempts &&
      !outdated,
  }
}

/** The run's summary: what never started, what really failed, and what happens next. */
export function summaryOf(run, plan) {
  const list = (names) => names.map((name) => `- ${name}`).join('\n')
  const next = plan.retry
    ? `Attempt ${run.run_attempt + 1} of ${MAX_ATTEMPTS} is starting.`
    : plan.unassigned.length > 0 && plan.outOfAttempts
      ? `All ${MAX_ATTEMPTS} attempts are used, so the run stays red.`
      : plan.unassigned.length > 0 && plan.outdated
        ? 'Main has moved on, so the next nightly tests the newer commit.'
        : 'Nothing to run again.'
  return [
    `### ${run.name}, attempt ${run.run_attempt}`,
    run.html_url,
    plan.failed.length > 0 && `Failed on a machine:\n${list(plan.failed)}`,
    plan.unassigned.length > 0 && `Never got a machine:\n${list(plan.unassigned)}`,
    next,
  ]
    .filter(Boolean)
    .join('\n\n')
}

/** The Actions API of one repository, through `fetchImpl`. */
export function githubRunClient({ repository, token, fetchImpl = fetch }) {
  const call = async (method, route) => {
    const response = await fetchImpl(
      `https://api.github.com/repos/${repository}${route}`,
      {
        method,
        headers: {
          accept: 'application/vnd.github+json',
          authorization: `Bearer ${token}`,
          'x-github-api-version': '2022-11-28',
        },
        signal: AbortSignal.timeout(30_000),
      }
    )
    if (!response.ok)
      throw new Error(`github_api_failed: ${method} ${route} ${response.status}`)
    return response
  }
  return {
    /** Scheduled runs created since `since` that ended red, newest first. */
    async failedNightlies(since) {
      const query = new URLSearchParams({
        event: 'schedule',
        status: 'failure',
        created: `>=${new Date(since).toISOString().slice(0, 19)}Z`,
        per_page: '100',
      })
      return (await (await call('GET', `/actions/runs?${query}`)).json()).workflow_runs
    },
    run: async (id) => (await call('GET', `/actions/runs/${id}`)).json(),
    mainHead: async () => (await (await call('GET', '/commits/main')).json()).sha,
    /** Every job of one attempt. A repeated attempt keeps the jobs that had already passed. */
    async jobs(id, attempt) {
      const jobs = []
      for (let page = 1; ; page += 1) {
        const route = `/actions/runs/${id}/attempts/${attempt}/jobs?per_page=100&page=${page}`
        const body = await (await call('GET', route)).json()
        jobs.push(...body.jobs)
        if (body.jobs.length < 100) return jobs
      }
    },
    rerunFailed: async (id) => {
      await call('POST', `/actions/runs/${id}/rerun-failed-jobs`)
    },
  }
}

/** Reads one finished run, reports it, and repeats its failed jobs when a Mac was missing. */
export async function retryUnassigned({ id, client, report }) {
  const run = await client.run(id)
  const jobs = await client.jobs(id, run.run_attempt)
  const plan = retryPlan(run, jobs, await client.mainHead())
  report(summaryOf(run, plan))
  if (plan.retry) await client.rerunFailed(id)
  return plan
}

/** The same for every watched nightly of the last day that is red now. One refusal stops no other. */
export async function sweep({ now, client, report }) {
  const errors = []
  for (const run of await client.failedNightlies(now - DAY_MS))
    if (WATCHED.includes(run.path.split('/').at(-1)))
      await retryUnassigned({ id: run.id, client, report }).catch((error) =>
        errors.push(error)
      )
  if (errors.length > 0) throw new AggregateError(errors, errors.map(String).join('\n'))
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { RUN_ID, GITHUB_REPOSITORY, GH_TOKEN, GITHUB_STEP_SUMMARY } = process.env
  if (RUN_ID && !/^\d+$/.test(RUN_ID)) throw new Error('run_id_invalid')
  const client = githubRunClient({ repository: GITHUB_REPOSITORY, token: GH_TOKEN })
  const report = (text) => {
    console.log(text)
    if (GITHUB_STEP_SUMMARY) appendFileSync(GITHUB_STEP_SUMMARY, `${text}\n`)
  }
  if (RUN_ID) await retryUnassigned({ id: RUN_ID, client, report })
  else await sweep({ now: Date.now(), client, report })
}
