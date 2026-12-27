#!/usr/bin/env node
// Learning path Step 122: Expo SDK 58 upgrade and live font-scale fix.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-122-expo-sdk-58-upgrade-and-live-font-scale-fix
//
// Refuses a production mobile build when the newest nightly memory measurement of `main` is over the
// limit. The lift scripts/ci/mobile-release-hold.mjs accepts covers app code that changed after it,
// so what the nightly has measured since must count too. It only reads recorded results and takes
// seconds. A run that proves nothing (a crash, a missing reading) is passed over for an older one.
// With no measurement left in the artifacts' seven days, the lift stands.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { growthProblem } from './mobile-release-hold.mjs'

const PLATFORMS = ['android', 'ios']
// The artifact is named after its run's attempt.
const ATTEMPTS = [1, 2, 3, 4, 5]

const complete = (report) =>
  ['control', 'candidate'].every((role) => {
    const summary = report?.[role]?.summary
    return summary && !summary.problem
  })

/**
 * The newest complete measurement of `main` for one platform, or null.
 * @param {{ list: (name: string) => object[], read: (artifact: object, platform: string) => object | null }} github
 */
export function newestMeasurement(platform, github) {
  const artifacts = ATTEMPTS.flatMap((attempt) =>
    github.list(`${platform}-memory-${attempt}`)
  )
    // A fork's branch can be called main as well.
    .filter(
      ({ expired, workflow_run: run }) =>
        !expired &&
        run?.head_branch === 'main' &&
        run.head_repository_id === run.repository_id
    )
    .toSorted((a, b) => b.created_at.localeCompare(a.created_at))
  for (const artifact of artifacts) {
    const report = github.read(artifact, platform)
    if (complete(report)) return { report, run: artifact.workflow_run.id }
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

const github = {
  list: (name) =>
    JSON.parse(
      gh(['api', `repos/{owner}/{repo}/actions/artifacts?name=${name}&per_page=30`])
    ).artifacts,
  read(artifact, platform) {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'nightly-memory-'))
    try {
      const run = String(artifact.workflow_run.id)
      gh(['run', 'download', run, '--name', artifact.name, '--dir', directory])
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
