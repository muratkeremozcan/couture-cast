#!/usr/bin/env node
// The end of the Mobilewright lane: whether every planned test ran once, and the report.
// Learning path Step 138: A sharded Mobilewright lane with burn-in.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-138-a-sharded-mobilewright-lane-with-burn-in
// Learning path Step 145: Mobilewright as the pull request gate.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-145-mobilewright-as-the-pull-request-gate
//
//   finish  compares the plan with what every job reported, writes the report and fails on any gap.
//   comment puts the report on the pull request, in one comment that each run replaces.
//   timing  the slowest shard of the last ten nightly runs, against the 17 minute limit.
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

/** Where the plan and the report are written. */
export const outputFile = (name) =>
  path.join(root, 'test-results/mobilewright-lane', name)

const RESULT = 'mobilewright-result-'

/** What each job uploaded: the line its run printed last, and the link to its logs. */
export function readResults(folder) {
  const results = new Map()
  if (!fs.existsSync(folder)) return results
  for (const name of fs.readdirSync(folder)) {
    const read = (file) => {
      const full = path.join(folder, name, file)
      return fs.existsSync(full) ? fs.readFileSync(full, 'utf8').trim() : ''
    }
    const line = read('attempts.jsonl').split('\n').at(-1)
    if (name.startsWith(RESULT) && line)
      results.set(name.slice(RESULT.length), {
        ...JSON.parse(line),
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
  { appResult = 'success', planResult, deviceResult, exactlyOnce }
) {
  const problems = []
  const check = (ok, problem) => ok || problems.push(problem)
  check(appResult === 'success', `the app job ended with ${appResult}`)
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
      if (!result.passed || !result.cleanup)
        problems.push(`${name}: ${result.error ?? 'failed without a reason'}`)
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

const minutesLine = (deviceMinutes, appSeconds) => {
  if (!Number.isFinite(appSeconds) || appSeconds < 0)
    return `- Total measured job minutes: ${deviceMinutes.toFixed(1)} min`
  const appMinutes = appSeconds / 60
  return `- Total measured job minutes: ${(deviceMinutes + appMinutes).toFixed(1)} min (app ${appMinutes.toFixed(1)} min, emulators ${deviceMinutes.toFixed(1)} min)`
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
export function reportOf(
  groups,
  results,
  problems,
  runUrl,
  { pending, appSeconds } = {}
) {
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
  let deviceMinutes = 0
  for (const { label, tests, jobs } of groups) {
    const minutes = jobs.map(({ id }) => (results.get(id)?.seconds ?? 0) / 60)
    deviceMinutes += minutes.reduce((sum, value) => sum + value, 0)
    const slowest = minutes.length ? Math.max(...minutes) : 0
    lines.push(
      `- ${label}: ${count(tests.length, 'test run')} on ${count(jobs.length, 'emulator')}, slowest ${slowest.toFixed(1)} min`
    )
  }
  lines.push(minutesLine(deviceMinutes, appSeconds))
  if (pending) lines.push(pendingLine(pending))
  lines.push('', `[Workflow run](${runUrl})`)
  return lines.join('\n') + '\n'
}

function finish(env) {
  const file = path.join(env.RESULTS, 'mobilewright-plan/plan.json')
  const groups = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : []
  const results = readResults(env.RESULTS)
  const problems = planProblems(groups, results, {
    appResult: env.APP_RESULT || 'success',
    planResult: env.PLAN_RESULT,
    deviceResult: env.DEVICE_RESULT,
    exactlyOnce: env.EXACTLY_ONCE,
  })
  const parsedApp =
    env.APP_SECONDS !== undefined && env.APP_SECONDS !== ''
      ? Number(env.APP_SECONDS)
      : undefined
  const report = reportOf(groups, results, problems, env.RUN_URL, {
    pending: readPendingCoverage(root),
    appSeconds: Number.isFinite(parsedApp) && parsedApp >= 0 ? parsedApp : undefined,
  })
  fs.mkdirSync(path.dirname(outputFile('report.md')), { recursive: true })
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
    const match = /^((?:Android|Visual) specs)(?:, shard (\d+) of (\d+))?$/.exec(job.name)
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

/** Total measured job minutes across all non-skipped jobs of a workflow run. */
export function totalJobMinutes(jobs) {
  let totalMs = 0
  for (const job of jobs) {
    if (job.conclusion === 'skipped') continue
    if (job.started_at == null || job.completed_at == null) continue
    const elapsed = new Date(job.completed_at) - new Date(job.started_at)
    if (elapsed > 0) totalMs += elapsed
  }
  return Number((totalMs / 60_000).toFixed(1))
}

function timing() {
  const gh = (...args) =>
    JSON.parse(execFileSync('gh', args, { cwd: root, encoding: 'utf8' }))
  const nightly = gh(
    ...'run list --workflow mobilewright.yml --event schedule --status completed'.split(
      ' '
    ),
    ...['--limit', String(NIGHTLY_RUNS), '--json', 'databaseId']
  )
  const runs = nightly.map(({ databaseId }) =>
    // Keep the original shard times even when a rerun replaced a timed-out job.
    gh(
      'api',
      '--paginate',
      '--slurp',
      `repos/{owner}/{repo}/actions/runs/${databaseId}/jobs?filter=all&per_page=100`
    ).flatMap((page) => page.jobs)
  )
  const result = shardTiming(runs)
  const jobMinutes = runs.map(totalJobMinutes)
  console.log(JSON.stringify({ shardTiming: result, jobMinutes }))
  if (!result.ok) process.exitCode = 1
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
