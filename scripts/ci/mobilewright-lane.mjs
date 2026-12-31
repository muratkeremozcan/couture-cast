#!/usr/bin/env node
// The end of the Mobilewright lane: whether every planned test ran once, and the report.
// Learning path Step 138: A sharded Mobilewright lane with burn-in.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-138-a-sharded-mobilewright-lane-with-burn-in
// Learning path Step 145: Mobilewright as the pull request gate.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-145-mobilewright-as-the-pull-request-gate
//
//   finish  compares the plan with what every job reported, writes the report and fails on any gap.
//   comment puts the report on the pull request, in one comment that each run replaces.
//   timing  the slowest shard and the app job of the last ten nightly runs, against the 17 minute
//           limit, and the job minutes of each run.
//
// scripts/ci/mobilewright-plan.mjs writes the plan. This file uses Node alone, because its CI job
// installs no packages.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { p95 } from '../../mobilewright/support/sign-in-result.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

const P95_LIMIT_MINUTES = 17
const NIGHTLY_RUNS = 10

/** Where the plan, the report and the results it judged are written. */
export const outputFile = (name) =>
  path.join(
    process.env.MW_LANE_OUTPUT ?? path.join(root, 'test-results/mobilewright-lane'),
    name
  )

const resultFolder = (id, attempt) => `mobilewright-result-${id}-${attempt}`

/**
 * What each job uploaded in the last attempt that started it: the line its run printed last, and
 * the link to its logs. GitHub keeps the artifacts of earlier attempts, so a rerun job that died
 * leaves its start marker alone, and its old result does not count. A partial rerun leaves the
 * plan and the other jobs as they were. A full rerun makes a new plan, and nothing older counts.
 */
export function readResults(folder, planAttempt) {
  const latest = new Map()
  for (const name of fs.existsSync(folder) ? fs.readdirSync(folder) : []) {
    const [, id, attempt] = /^mobilewright-(?:start|result)-(.+)-(\d+)$/.exec(name) ?? []
    if (Number(attempt) >= Math.max(planAttempt, latest.get(id) ?? 0))
      latest.set(id, Number(attempt))
  }
  const results = new Map()
  for (const [id, attempt] of latest) {
    const read = (file) => {
      const full = path.join(folder, resultFolder(id, attempt), file)
      return fs.existsSync(full) ? fs.readFileSync(full, 'utf8').trim() : ''
    }
    const line = read('attempts.jsonl').split('\n').at(-1)
    if (line)
      results.set(id, {
        ...JSON.parse(line),
        attempt,
        evidence: read('evidence-url.txt'),
      })
  }
  return results
}

const count = (number, noun) => `${number} ${noun}${number === 1 ? '' : 's'}`
const named = (tests) =>
  tests.length > 5
    ? `${tests.slice(0, 5).join(', ')} and ${tests.length - 5} more`
    : tests.join(', ')

/** Every reason why the plan is not proven, a failed test aside. */
export function planProblems(
  groups,
  results,
  { appResult, planResult, deviceResult, exactlyOnce, attempt: current }
) {
  const problems = []
  const check = (ok, problem) => ok || problems.push(problem)
  check(appResult === 'success', `the app job ended with ${appResult || 'nothing'}`)
  check(planResult === 'success', `the plan job ended with ${planResult}`)
  check(deviceResult === 'success', `the emulator jobs ended with ${deviceResult}`)
  check(
    exactlyOnce === 'ok',
    `playwright-smart-parallelization says "${exactlyOnce || 'nothing'}" about running each test exactly once`
  )
  check(
    groups.some(({ tests }) => tests.length),
    'the plan holds no test'
  )
  for (const { tests, jobs } of groups) {
    const ran = new Map()
    for (const { id, name } of jobs) {
      const result = results.get(id)
      if (!result) {
        problems.push(`${name} left no result`)
        continue
      }
      if (!result.passed || !result.cleanup) {
        problems.push(`${name}: ${result.error ?? 'failed without a reason'}`)
        if (result.attempt < current)
          problems.push(
            `${name} failed in attempt ${result.attempt} and left nothing in attempt ${current}`
          )
      }
      for (const test of result.ran ?? []) {
        if (test.status !== 'skipped') ran.set(test.id, (ran.get(test.id) ?? 0) + 1)
      }
    }
    const titled = (wanted) =>
      named(wanted.map(({ file, title }) => `${file} › ${title}`))
    const missing = tests.filter(({ id }) => !ran.has(id))
    const twice = tests.filter(({ id }) => ran.get(id) > 1)
    const planned = new Set(tests.map(({ id }) => id))
    const strangers = [...ran.keys()].filter((id) => !planned.has(id))
    check(
      !missing.length,
      `${count(missing.length, 'test')} never ran: ${titled(missing)}`
    )
    check(
      !twice.length,
      `${count(twice.length, 'test')} ran more than once: ${titled(twice)}`
    )
    check(!strangers.length, `${count(strangers.length, 'test')} ran outside the plan`)
  }
  return problems
}

/** A failure as one table row for each test, with how many of its runs failed the same way. */
function failureRows(groups, results) {
  const rows = new Map()
  for (const { label, tests, jobs } of groups)
    for (const job of jobs) {
      const { failures = [], evidence } = results.get(job.id) ?? {}
      for (const { id, test, step, reason } of failures) {
        const own = tests.find((planned) => planned.id === id)
        const runs = tests.filter(
          ({ file, title }) => file === own?.file && title === own.title
        ).length
        const key = JSON.stringify([label, test, step, reason])
        const row = rows.get(key) ?? {
          label,
          test,
          step,
          reason,
          runs,
          failed: 0,
          links: [],
        }
        row.failed++
        if (evidence) row.links.push(evidence)
        rows.set(key, row)
      }
    }
  return [...rows.values()]
}

/** Text from a test as inert table text: no HTML, no Markdown, no mention. */
const cell = (value) =>
  String(value ?? '')
    .replace(/[&<>]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[char])
    .replace(/[\\`*_[\]|~#]/g, '\\$&')
    .replace(/@/g, '@\u200b')
    .replace(/\s+/g, ' ')

/**
 * Pending Maestro root flows from `mobilewright/coverage/pending/*.json`, sorted naturally by
 * story number so a green gate still shows what remains to be ported.
 */
export function readPendingCoverage(repository = root) {
  const folder = path.join(repository, 'mobilewright', 'coverage', 'pending')
  if (!fs.existsSync(folder)) return { total: 0, byStory: [] }
  const files = fs
    .readdirSync(folder)
    .filter((name) => name.endsWith('.json'))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
  const byStory = []
  let total = 0
  for (const name of files) {
    const entries = JSON.parse(fs.readFileSync(path.join(folder, name), 'utf8'))
    const flows = Object.keys(entries).length
    if (!flows) continue
    byStory.push({ story: name.replace(/\.json$/, ''), count: flows })
    total += flows
  }
  return { total, byStory }
}

const minutesOfJob = ({ started_at: start, completed_at: end, conclusion }) =>
  conclusion === 'skipped' || start == null || end == null
    ? 0
    : Math.max(0, new Date(end) - new Date(start)) / 60_000

/**
 * The minutes of all finished jobs of a run together. After a partial rerun GitHub lists a job that
 * did not run again once more, with the same times, and it counts once.
 */
export function totalJobMinutes(jobs) {
  const once = new Map(
    jobs.map((job) => [`${job.name} ${job.started_at} ${job.completed_at}`, job])
  )
  return Number(
    [...once.values()].reduce((sum, job) => sum + minutesOfJob(job), 0).toFixed(1)
  )
}

function minutesLine(jobs) {
  if (!jobs) return '- Job minutes: GitHub did not give the job times'
  const slowest = Math.max(0, ...jobs.map(minutesOfJob)).toFixed(1)
  return `- Job minutes: ${totalJobMinutes(jobs).toFixed(1)}, slowest job ${slowest}`
}

const pendingLine = (pending) => {
  const breakdown = pending.byStory
    .map(({ story, count: flows }) => `${story}: ${flows}`)
    .join(', ')
  return breakdown
    ? `- Pending coverage: ${count(pending.total, 'root flow')} (${breakdown})`
    : `- Pending coverage: ${count(pending.total, 'root flow')}`
}

/** The report for the job summary and the pull request. */
export function reportOf(groups, results, problems, runUrl, { pending, jobs: ran } = {}) {
  const rows = failureRows(groups, results)
  const runs = groups.reduce((sum, { tests }) => sum + tests.length, 0)
  const lines = [
    `## 📱 Mobilewright: ${problems.length ? '❌ failed' : `✅ ${count(runs, 'test run')} passed`}`,
    '',
  ]
  if (rows.length) {
    lines.push('| Test | Step | Reason | Evidence |', '| --- | --- | --- | --- |')
    for (const { label, test, step, reason, runs: of, failed, links } of rows) {
      const often = of > 1 ? ` (${label}, failed ${failed} of ${of} runs)` : ''
      const logs = links.length
        ? [...new Set(links)].map((link) => `[logs](${link})`).join(' ')
        : `[run](${runUrl})`
      lines.push(
        `| ${cell(test)}${often} | ${cell(step || 'outside a step')} | ${cell(reason)} | ${logs} |`
      )
    }
    lines.push('')
  }
  // The table already says which tests failed, and that their jobs did.
  const others = rows.length
    ? problems.filter(
        (problem) => !/: tests_failed:|jobs ended with failure$/.test(problem)
      )
    : problems
  if (others.length)
    lines.push(...others.map((problem) => `- ${cell(problem).slice(0, 400)}`), '')
  for (const { label, tests, jobs } of groups) {
    const minutes = jobs.map(({ id }) => (results.get(id)?.seconds ?? 0) / 60)
    const slowest = minutes.length ? Math.max(...minutes) : 0
    lines.push(
      `- ${label}: ${count(tests.length, 'test run')} on ${count(jobs.length, 'emulator')}, slowest ${slowest.toFixed(1)} min`
    )
  }
  lines.push(minutesLine(ran))
  if (pending) lines.push(pendingLine(pending))
  lines.push('', `[Workflow run](${runUrl})`)
  return lines.join('\n') + '\n'
}

const gh = (...args) =>
  JSON.parse(execFileSync('gh', args, { cwd: root, encoding: 'utf8' }))

const jobsOf = (run, filter) =>
  gh(
    'api',
    '--paginate',
    '--slurp',
    `repos/{owner}/{repo}/actions/runs/${run}/jobs?filter=${filter}&per_page=100`
  ).flatMap((page) => page.jobs)

/** The jobs of this run. Their times are for the report alone, so a failed read fails nothing. */
function jobsSoFar(run) {
  try {
    return jobsOf(run, 'latest')
  } catch {
    return undefined
  }
}

function finish(env) {
  const file = path.join(env.RESULTS, `mobilewright-plan-${env.PLAN_ATTEMPT}/plan.json`)
  const groups = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : []
  const results = readResults(env.RESULTS, Number(env.PLAN_ATTEMPT))
  // The sign-in proof judges these.
  fs.mkdirSync(outputFile('results'), { recursive: true })
  for (const [id, { attempt }] of results)
    fs.cpSync(
      path.join(env.RESULTS, resultFolder(id, attempt)),
      outputFile(`results/${id}`),
      {
        recursive: true,
      }
    )
  const problems = planProblems(groups, results, {
    appResult: env.APP_RESULT,
    planResult: env.PLAN_RESULT,
    deviceResult: env.DEVICE_RESULT,
    exactlyOnce: env.EXACTLY_ONCE,
    attempt: Number(env.GITHUB_RUN_ATTEMPT),
  })
  const report = reportOf(groups, results, problems, env.RUN_URL, {
    pending: readPendingCoverage(root),
    jobs: jobsSoFar(env.GITHUB_RUN_ID),
  })
  fs.writeFileSync(outputFile('report.md'), report)
  console.log(report)
  if (env.GITHUB_STEP_SUMMARY) fs.appendFileSync(env.GITHUB_STEP_SUMMARY, report)
  if (problems.length) process.exitCode = 1
}

const MARKER = '<!-- mobilewright-report -->'

/** Replaces this workflow's own comment on the pull request, or writes the first one. */
export async function postComment(body, { repository, pullRequest, token, api, fetch }) {
  const call = async (method, route, data) => {
    const response = await fetch(`${api}/repos/${repository}/issues/${route}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        accept: 'application/vnd.github+json',
      },
      body: data && JSON.stringify(data),
      signal: AbortSignal.timeout(20_000),
    })
    if (!response.ok) throw new Error(`mobilewright_comment_failed:${response.status}`)
    return response.json()
  }
  const text = `${MARKER}\n${body}`
  for (let page = 1; ; page++) {
    const comments = await call(
      'GET',
      `${pullRequest}/comments?per_page=100&page=${page}`
    )
    const own = comments.find(
      ({ body: old, user }) =>
        user?.login === 'github-actions[bot]' && old?.startsWith(MARKER)
    )
    if (own) return call('PATCH', `comments/${own.id}`, { body: text })
    if (comments.length < 100)
      return call('POST', `${pullRequest}/comments`, { body: text })
  }
}

/** A rerun adds a time but cannot stand in for a missing shard. A single job has no suffix. */
function slowestShard(jobs) {
  const groups = new Map()
  let slowest = 0
  for (const job of jobs) {
    const match = /^((?:Android|Visual|Share) specs)(?:, shard (\d+) of (\d+))?$/.exec(
      job.name
    )
    if (!match) continue
    const [, label, index = '1', count = '1'] = match
    const total = Number(count)
    const shard = Number(index)
    const group = groups.get(label) ?? { total, seen: new Set() }
    if (group.total !== total || shard < 1 || shard > total)
      throw new Error(`mobilewright_timing_invalid_shard:${job.name}`)
    groups.set(label, group)
    if (job.conclusion === 'skipped') continue
    const elapsed = new Date(job.completed_at) - new Date(job.started_at)
    if (job.started_at == null || !(elapsed > 0))
      throw new Error(`mobilewright_timing_invalid_time:${job.name}`)
    group.seen.add(shard)
    slowest = Math.max(slowest, elapsed)
  }
  for (const [label, { total, seen }] of groups)
    if (seen.size !== total)
      throw new Error(`mobilewright_timing_incomplete:${label}:${seen.size} of ${total}`)
  return groups.has('Android specs') ? slowest / 60_000 : 0
}

/** The slowest suite shard of each run in minutes, against the limit for its 95th percentile. */
export function shardTiming(runs) {
  const minutes = runs.map(slowestShard)
  if (minutes.length < NIGHTLY_RUNS || !minutes.every((value) => value > 0))
    throw new Error(`mobilewright_timing_runs_required:${minutes.length}`)
  const slowest = p95(minutes)
  return { runs: minutes.length, p95: slowest, ok: slowest <= P95_LIMIT_MINUTES }
}

const APP_JOB = 'Prepare the standalone Android app'
/** The slowest app job of each run in minutes, against the same limit. */
export function appTiming(runs) {
  const minutes = runs.map((jobs) =>
    Math.max(0, ...jobs.filter(({ name }) => name === APP_JOB).map(minutesOfJob))
  )
  if (minutes.length < NIGHTLY_RUNS || !minutes.every((value) => value > 0))
    throw new Error(`mobilewright_timing_app_runs_required:${minutes.length}`)
  const slowest = p95(minutes)
  return { p95: slowest, ok: slowest <= P95_LIMIT_MINUTES }
}

function timing() {
  const nightly = gh(
    ...'run list --workflow mobilewright.yml --event schedule --status completed'.split(
      ' '
    ),
    ...['--limit', String(NIGHTLY_RUNS), '--json', 'databaseId']
  )
  // Keep the original shard times even when a rerun replaced a timed-out job.
  const runs = nightly.map(({ databaseId }) => jobsOf(databaseId, 'all'))
  const shards = shardTiming(runs)
  const app = appTiming(runs)
  console.log(JSON.stringify({ shards, app, jobMinutes: runs.map(totalJobMinutes) }))
  if (!shards.ok || !app.ok) process.exitCode = 1
}

const COMMANDS = {
  finish,
  timing,
  comment: (env) =>
    postComment(fs.readFileSync(outputFile('report.md'), 'utf8'), {
      repository: env.GITHUB_REPOSITORY,
      pullRequest: env.PULL_REQUEST,
      token: env.GITHUB_TOKEN,
      api: env.GITHUB_API_URL,
      fetch,
    }),
}

if (
  process.argv[1] &&
  fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const command = COMMANDS[process.argv[2]]
  if (!command)
    throw new Error(`Usage: mobilewright-lane.mjs ${Object.keys(COMMANDS).join(' | ')}`)
  await command(process.env)
}
