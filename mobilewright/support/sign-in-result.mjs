// Judges the sign-in proof over all runners, against the limits of CC-10.3.
//   node mobilewright/support/sign-in-result.mjs <folder with one folder per runner> <sign-ins>
// It uses Node alone, because its CI job installs no packages.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const P95_LIMIT_SECONDS = 25
const FEWEST_RUNNERS = 3
/** One failure in 300. A smaller proof allows none. */
const allowedFailures = (signIns) => Math.floor(signIns / 300)

/** The value that at least 95% of the times do not exceed. */
export function p95(times) {
  const sorted = [...times].sort((a, b) => a - b)
  return sorted[Math.ceil(sorted.length * 0.95) - 1] ?? Infinity
}

/** The last run report in every runner's folder. */
const readRunners = (folder) =>
  fs
    .readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map(({ name }) => {
      const file = path.join(folder, name, 'attempts.jsonl')
      const lines = fs.readFileSync(file, 'utf8').trim().split('\n')
      return { name, ...JSON.parse(lines.at(-1)) }
    })

/**
 * A runner is sound when its own run passed and cleaned up. Its run passes with a failed sign-in
 * only when that is the one thing that went wrong, so a leak or a failed seed always counts here.
 * @param {string} folder
 * @param {number} wanted how many sign-ins were asked for
 * @returns {{ problems: string[], lines: string[] }}
 */
export function judge(folder, wanted) {
  const runners = readRunners(folder)
  const attempts = runners.flatMap(({ name, signIns = [] }) =>
    signIns.map((attempt) => ({ ...attempt, runner: name }))
  )
  const failed = attempts.filter(({ outcome }) => outcome !== 'passed')
  const passed = attempts.filter(({ outcome }) => outcome === 'passed')
  const started = new Set(attempts.map(({ runner, id }) => `${runner} ${id}`)).size
  const slowest = p95(passed.map(({ seconds }) => seconds))

  const problems = []
  const check = (ok, problem) => ok || problems.push(problem)
  check(runners.length >= FEWEST_RUNNERS, `only ${runners.length} runners reported`)
  for (const { name, error, ...runner } of runners)
    check(runner.passed && runner.cleanup, `${name} failed: ${error ?? 'unknown'}`)
  check(
    started === wanted && attempts.length === wanted,
    `${started} of ${wanted} sign-ins started, in ${attempts.length} attempts`
  )
  check(!attempts.some(({ retry }) => retry !== 0), 'a sign-in was retried')
  check(
    failed.length <= allowedFailures(wanted),
    `${failed.length} of ${wanted} sign-ins failed`
  )
  check(!failed.some(({ cause }) => !cause), 'a failed sign-in has no cause')
  check(
    passed.every(({ seconds }) => seconds > 0),
    'a sign-in has no time'
  )
  check(slowest <= P95_LIMIT_SECONDS, `p95 is ${slowest} s, over ${P95_LIMIT_SECONDS} s`)
  return {
    problems,
    lines: [
      `${passed.length} of ${wanted} sign-ins passed on ${runners.length} runners.`,
      `p95 ${slowest} s, slowest ${Math.max(0, ...passed.map(({ seconds }) => seconds))} s.`,
      ...failed.map(({ runner, cause }) => `${runner}: ${cause || 'no cause'}`),
    ],
  }
}

if (
  process.argv[1] &&
  fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const wanted = Number(process.argv[3])
  if (!process.argv[2] || !Number.isInteger(wanted) || wanted < 1)
    throw new Error('Usage: sign-in-result.mjs <folder> <sign-ins>')
  const { problems, lines } = judge(process.argv[2], wanted)
  const text = [...lines, ...problems.map((problem) => `FAILED: ${problem}`)].join('\n')
  console.log(text)
  if (process.env.GITHUB_STEP_SUMMARY)
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, text.replace(/^/gm, '- ') + '\n')
  if (problems.length) process.exitCode = 1
}
