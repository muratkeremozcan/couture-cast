// Which attempt of a run an artifact comes from. Repeating a run's failed jobs keeps the jobs that
// had passed, so their artifacts keep the number of the attempt that made them
// (scripts/ci/retry-unassigned-macs.mjs repeats a nightly this way). Every attempt of a run tests the
// same commit. A job that ran again uploads beside its older artifact, and the newest one counts.
//
//   node scripts/ci/run-attempts.mjs newest <downloads> <name> <destination>
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ATTEMPT = /^[1-9]\d{0,19}$/

/** The newest `<name>-<attempt>` directory up to attempt `limit`, or null. */
export function newestAttempt(directory, name, limit) {
  if (!ATTEMPT.test(limit ?? '')) throw new Error('run_attempt_required')
  const attempts = (fs.existsSync(directory) ? fs.readdirSync(directory) : [])
    .filter((entry) => entry.startsWith(`${name}-`))
    .map((entry) => entry.slice(name.length + 1))
    .filter((attempt) => ATTEMPT.test(attempt) && Number(attempt) <= Number(limit))
    .sort((a, b) => Number(b) - Number(a))
  if (attempts.length === 0) return null
  return { attempt: attempts[0], path: path.join(directory, `${name}-${attempts[0]}`) }
}

if (
  process.argv[1] &&
  fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const [action, directory, name, destination, ...extra] = process.argv.slice(2)
  if (action !== 'newest' || !destination || extra.length > 0) {
    console.error('usage: run-attempts.mjs newest <downloads> <name> <destination>')
    process.exit(2)
  }
  const newest = newestAttempt(directory, name, process.env.GITHUB_RUN_ATTEMPT)
  if (!newest) {
    console.error(`::error::No attempt of this run uploaded ${name}.`)
    process.exit(1)
  }
  fs.renameSync(newest.path, destination)
  console.log(`${name} comes from attempt ${newest.attempt}.`)
}
