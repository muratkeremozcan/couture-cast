// Runs a nightly's failed jobs again when GitHub never gave one of them a Mac. On a busy day such a
// job waits, then ends as cancelled with no steps and the note "The job was not acquired by Runner
// of type hosted". On 2026-12-25 that turned three nightlies red without running one test.
//
// Learning path Step 123: Make native nightly failures actionable.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-123-make-native-nightly-failures-actionable
//
// GitHub can only repeat every failed job of a run, so a real failure runs again too. Each one is
// written to this run's summary first, so a second attempt that passes cannot hide it.
import { appendFileSync, realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/** The first run and three more. A run still short of a Mac after that stays red. */
export const MAX_ATTEMPTS = 4

/** A job GitHub cancelled before any machine took it. */
export const neverAssigned = (job) =>
  job.conclusion === 'cancelled' && !job.runner_id && (job.steps ?? []).length === 0

/**
 * What to do with a finished run. A run somebody cancelled concludes as `cancelled`, so only a
 * `failure` is repeated.
 * @param {{ conclusion: string, run_attempt: number }} run
 * @param {{ name: string, conclusion: string, runner_id?: number, steps?: unknown[] }[]} jobs
 */
export function retryPlan(run, jobs) {
  const unassigned = jobs.filter(neverAssigned).map((job) => job.name)
  const failed = jobs.filter((job) => job.conclusion === 'failure').map((job) => job.name)
  const outOfAttempts = run.run_attempt >= MAX_ATTEMPTS
  return {
    unassigned,
    failed,
    outOfAttempts,
    retry: run.conclusion === 'failure' && unassigned.length > 0 && !outOfAttempts,
  }
}

/** The run's summary: what never started, what really failed, and what happens next. */
export function summaryOf(run, plan) {
  const list = (names) => names.map((name) => `- ${name}`).join('\n')
  const next = plan.retry
    ? `Attempt ${run.run_attempt + 1} of ${MAX_ATTEMPTS} is starting.`
    : plan.unassigned.length > 0 && plan.outOfAttempts
      ? `All ${MAX_ATTEMPTS} attempts are used, so the run stays red.`
      : 'Nothing to run again.'
  return [
    `### ${run.name}, attempt ${run.run_attempt}`,
    run.html_url,
    plan.unassigned.length > 0 && `Never got a machine:\n${list(plan.unassigned)}`,
    plan.failed.length > 0 && `Failed on a machine:\n${list(plan.failed)}`,
    next,
  ]
    .filter(Boolean)
    .join('\n\n')
}

/** The Actions API of one repository, through `fetchImpl`. */
export function githubRunClient({ repository, token, fetchImpl = fetch }) {
  const call = async (method, route) => {
    const response = await fetchImpl(
      `https://api.github.com/repos/${repository}/actions/runs/${route}`,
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
    run: async (id) => (await call('GET', id)).json(),
    /** Every job of one attempt. A repeated attempt keeps the jobs that had already passed. */
    async jobs(id, attempt) {
      const jobs = []
      for (let page = 1; ; page += 1) {
        const route = `${id}/attempts/${attempt}/jobs?per_page=100&page=${page}`
        const body = await (await call('GET', route)).json()
        jobs.push(...body.jobs)
        if (body.jobs.length < 100) return jobs
      }
    },
    rerunFailed: async (id) => {
      await call('POST', `${id}/rerun-failed-jobs`)
    },
  }
}

/** Reads one finished run, reports it, and repeats its failed jobs when a Mac was missing. */
export async function retryUnassigned({ id, client, report }) {
  const run = await client.run(id)
  const plan = retryPlan(run, await client.jobs(id, run.run_attempt))
  report(summaryOf(run, plan))
  if (plan.retry) await client.rerunFailed(id)
  return plan
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { RUN_ID, GITHUB_REPOSITORY, GH_TOKEN, GITHUB_STEP_SUMMARY } = process.env
  if (!/^\d+$/.test(RUN_ID ?? '')) throw new Error('run_id_required')
  await retryUnassigned({
    id: RUN_ID,
    client: githubRunClient({ repository: GITHUB_REPOSITORY, token: GH_TOKEN }),
    report(text) {
      console.log(text)
      if (GITHUB_STEP_SUMMARY) appendFileSync(GITHUB_STEP_SUMMARY, `${text}\n`)
    },
  })
}
