// Judges the sign-in proof: what every runner reported, against the limits of CC-10.3.
//   node mobilewright/support/sign-in-result.mjs <folder with one folder per runner> <sign-ins>
// It uses Node alone, because its CI job installs no packages.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const P95_LIMIT_MS = 25_000
const FEWEST_RUNNERS = 3
/** One failure in 300. A smaller run allows none. */
const allowedFailures = (signIns) => Math.floor(signIns / 300)

/** The value that at least 95% of the times do not exceed. */
export function p95(times) {
  const sorted = [...times].sort((a, b) => a - b)
  return sorted[Math.ceil(sorted.length * 0.95) - 1] ?? Infinity
}

/** The last run report of every runner's folder. */
function readRunners(folder) {
  if (!fs.existsSync(folder)) return []
  return fs
    .readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map(({ name }) => {
      const file = path.join(folder, name, 'attempts.jsonl')
      return {
        name,
        ...JSON.parse(fs.readFileSync(file, 'utf8').trim().split('\n').at(-1)),
      }
    })
}

/**
 * @param {string} folder
 * @param {number} wanted how many sign-ins were asked for
 * @returns {{ problems: string[], lines: string[] }}
 */
export function judge(folder, wanted) {
  const runners = readRunners(folder)
  const sum = (count) => runners.reduce((total, runner) => total + count(runner), 0)
  const passed = sum((runner) => runner.tests?.expected ?? 0)
  const failures = runners.flatMap((runner) =>
    (runner.failures ?? []).map((failure) => `${runner.name}: ${failure}`)
  )
  const failed = sum((runner) => runner.tests?.unexpected ?? 0)
  const times = runners.flatMap((runner) => runner.signInMs ?? [])
  const slowest = p95(times)
  // A run can also fail around its tests, such as on a leak or a value in a report.
  const broken = runners.filter((runner) => !runner.passed && !runner.tests?.unexpected)

  const problems = []
  const check = (ok, problem) => ok || problems.push(problem)
  check(runners.length >= FEWEST_RUNNERS, `only ${runners.length} runners reported`)
  check(passed + failed === wanted, `${passed + failed} of ${wanted} sign-ins ran`)
  check(failed <= allowedFailures(wanted), `${failed} of ${wanted} sign-ins failed`)
  check(times.length >= passed, `only ${times.length} of ${passed} times were recorded`)
  check(slowest <= P95_LIMIT_MS, `p95 is ${slowest} ms, over ${P95_LIMIT_MS} ms`)
  check(
    failures.length === failed && !failures.some((failure) => /: unknown$/.test(failure)),
    'a failure has no cause'
  )
  for (const { name, error } of broken) problems.push(`${name} failed: ${error}`)
  return {
    problems,
    lines: [
      `${passed} of ${wanted} sign-ins passed on ${runners.length} runners.`,
      `p95 ${slowest} ms, slowest ${Math.max(0, ...times)} ms.`,
      ...failures,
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
