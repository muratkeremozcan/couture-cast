#!/usr/bin/env node
// Learning path Step 122: Expo SDK 58 upgrade and live font-scale fix.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-122-expo-sdk-58-upgrade-and-live-font-scale-fix
//
// Refuses a production mobile build when the newest nightly memory measurement of `main` is over the
// limit. The lift scripts/ci/mobile-release-hold.mjs accepts covers app code that changed after it,
// so what the nightly has measured since must count too. It only reads recorded results and takes
// seconds. A run that proves nothing (a crash, a missing reading) is passed over for an older one.
// With no measurement left in the artifacts' seven days, the lift stands.
//
// The nightly measurement is off (owner, 2026-12-29): the two memory runs drive Maestro, so they
// start by manual dispatch only until story CC-10.20 brings the nightly one back. Until then the
// lift stands once the last measurement expires, and a manual run of main still counts here.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { growthProblem } from './mobile-release-hold.mjs'

const PLATFORMS = ['android', 'ios']
// GitHub allows a re-run for 30 days, and its artifacts then live for 7.
const RUN_DAYS = 37

const complete = (report) =>
  ['control', 'candidate'].every((role) => {
    const summary = report?.[role]?.summary
    return summary && !summary.problem
  })

/** The attempt in `<platform>-memory-<attempt>`, or 0 for any other artifact. */
const attemptOf = ({ name }, platform) =>
  Number(new RegExp(`^${platform}-memory-(\\d+)$`).exec(name)?.[1] ?? 0)

/**
 * The newest complete measurement of `main` for one platform, or null.
 * @param {{ runs: (platform: string) => object[], artifacts: (run: object) => object[],
 *   read: (run: object, artifact: object, platform: string) => object | null }} github
 */
export function newestMeasurement(platform, github) {
  const runs = github
    .runs(platform)
    // A fork's branch can be called main as well.
    .filter(
      (run) => run.head_branch === 'main' && run.head_repository?.id === run.repository.id
    )
    .toSorted((a, b) => b.created_at.localeCompare(a.created_at))
  for (const run of runs) {
    const measurements = github
      .artifacts(run)
      .filter((artifact) => !artifact.expired && attemptOf(artifact, platform) > 0)
      .toSorted((a, b) => attemptOf(b, platform) - attemptOf(a, platform))
    for (const artifact of measurements) {
      const report = github.read(run, artifact, platform)
      if (complete(report)) return { report, run: run.id }
    }
  }
  return null
}

/** @returns {{ allowed: boolean, lines: string[] }} */
export function nightlyVerdict(github) {
  let allowed = true
  const lines = PLATFORMS.map((platform) => {
    const newest = newestMeasurement(platform, github)
    if (!newest) return `${platform}: no recent measurement of main, the lift stands`
    const { control, candidate } = newest.report
    const problem = growthProblem(platform, {
      control: control.summary,
      candidate: candidate.summary,
    })
    if (problem) allowed = false
    return `${platform}: ${problem ?? 'within the limit'} (run ${newest.run})`
  })
  return { allowed, lines }
}

function gh(args) {
  const result = spawnSync('gh', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  if (result.status !== 0)
    throw new Error(`gh ${args[0]} failed: ${(result.stderr ?? '').trim()}`)
  return result.stdout
}

/** Every item of a paged GitHub list. */
const pages = (endpoint, key) =>
  JSON.parse(
    gh(['api', '--paginate', '--slurp', `repos/{owner}/{repo}/actions/${endpoint}`])
  ).flatMap((page) => page[key])

const github = {
  runs(platform) {
    const since = new Date(Date.now() - RUN_DAYS * 86_400_000).toISOString()
    return pages(
      `workflows/${platform}-native.yml/runs?branch=main&created=%3E%3D${since}&per_page=100`,
      'workflow_runs'
    )
  },
  artifacts: (run) => pages(`runs/${run.id}/artifacts?per_page=100`, 'artifacts'),
  read(run, artifact, platform) {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'nightly-memory-'))
    try {
      gh(['run', 'download', String(run.id), '--name', artifact.name, '--dir', directory])
      const file = path.join(directory, `memory-${platform}.json`)
      return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null
    } finally {
      fs.rmSync(directory, { recursive: true, force: true })
    }
  },
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href
) {
  const { allowed, lines } = nightlyVerdict(github)
  for (const line of lines) console.log(`nightly-memory: ${line}`)
  process.exitCode = allowed ? 0 : 1
}
