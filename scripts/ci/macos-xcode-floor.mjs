#!/usr/bin/env node
// Learning path Step 119: Expo SDK 56 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-119-expo-sdk-56-upgrade
//
// Story 6.15c AC1 (spec-6-15 Step 2 entry criterion, D14): SDK 56 needs Xcode 26.4 or later, and
// `macos-15` tops out at 26.3. ios-native-jobs.yml already selects its Xcode per job (guarded by
// scripts/ci/ios-native-workflow.mjs). Every other macOS job compiles our iOS or watchOS code too
// (the accessibility focus XCTest, the share and photo-save Swift packages, the watchOS prebuild
// build), so each must run on `macos-26` and, before anything else, select Xcode 26.4 or later with
// the same step ios-native-jobs.yml's `ios-build` uses. A copy of that step, byte for byte, keeps
// one selector whose behavior scripts/ci/ios-native-workflow.test.mjs already proves.
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { parse } from 'yaml'

export const WORKFLOW_DIR = '.github/workflows'
// Guarded job by job in scripts/ci/ios-native-workflow.mjs (XCODE_CHOICES).
export const JOBS_WORKFLOW = 'ios-native-jobs.yml'
export const RUNNER = 'macos-26'
export const XCODE = '26.4+'

/**
 * The runner labels a job can land on. CodeRabbit (PR 350): `runs-on: ${{ matrix.os }}` resolves
 * through the job's matrix, its values and its `include` rows, so a `macos-15` entry is checked;
 * any other value is taken as written.
 */
export function runnerValues(job) {
  const runsOn = job?.['runs-on'] ?? ''
  const key =
    typeof runsOn === 'string' && /^\$\{\{\s*matrix\.([\w-]+)\s*\}\}$/.exec(runsOn)?.[1]
  if (!key) return [runsOn]
  const matrix = job.strategy?.matrix ?? {}
  const listed = matrix[key]
  const values = [
    ...(Array.isArray(listed) ? listed : listed === undefined ? [] : [listed]),
    ...(Array.isArray(matrix.include) ? matrix.include : [])
      .map((row) => row?.[key])
      .filter((value) => value !== undefined),
  ]
  return values.length ? values : [runsOn]
}

const isMacosRunner = (value) => /macos/i.test(JSON.stringify(value))
export const isMacos = (job) => runnerValues(job).some(isMacosRunner)
const isCheckout = (step) => String(step?.uses ?? '').startsWith('actions/checkout@')

/** The selector step every macOS job copies: `ios-build`'s, which takes Xcode 26.4 or later. */
export function canonicalSelector(workflows) {
  const build = workflows[JOBS_WORKFLOW]?.jobs?.['ios-build']
  const step = build?.steps?.find((row) => row.id === 'xcode')
  if (!step || step.env?.XCODE !== XCODE || typeof step.run !== 'string')
    throw new Error(`${JOBS_WORKFLOW} ios-build has no Xcode ${XCODE} selector step`)
  return step.run
}

/**
 * Why the macOS jobs outside ios-native-jobs.yml could build with an Xcode below 26.4.
 *
 * @param {Record<string, any>} workflows parsed workflows keyed by file name
 */
export function macosXcodeProblems(workflows) {
  const selector = canonicalSelector(workflows)
  const problems = []
  for (const [file, workflow] of Object.entries(workflows)) {
    if (file === JOBS_WORKFLOW) continue
    for (const [name, job] of Object.entries(workflow?.jobs ?? {})) {
      if (!isMacos(job)) continue
      const where = `${file} ${name}`
      const runners = runnerValues(job)
      if (!runners.every(isMacosRunner)) {
        problems.push(
          `${where}: split mixed macOS and non-macOS runners into separate jobs`
        )
        continue
      }
      for (const runner of runners)
        if (runner !== RUNNER)
          problems.push(`${where}: runs on ${JSON.stringify(runner)}, not ${RUNNER}`)
      const steps = job.steps ?? []
      const first = steps.findIndex((step) => !isCheckout(step))
      const step = steps[first]
      if (step?.id !== 'xcode') {
        problems.push(
          `${where}: the first step after checkout must be the Xcode selector (id: xcode)`
        )
        continue
      }
      if (step.if !== undefined)
        problems.push(`${where}: the Xcode selector must not be conditional`)
      if (step.env?.XCODE !== XCODE)
        problems.push(`${where}: the Xcode selector must take XCODE '${XCODE}'`)
      if (step.run !== selector)
        problems.push(
          `${where}: the Xcode selector must be ${JOBS_WORKFLOW} ios-build's step, unchanged`
        )
    }
  }
  return problems
}

export function readWorkflows(dir = WORKFLOW_DIR) {
  return Object.fromEntries(
    fs
      .readdirSync(dir)
      .filter((file) => /\.ya?ml$/.test(file))
      .map((file) => [file, parse(fs.readFileSync(path.join(dir, file), 'utf8'))])
  )
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href
) {
  const problems = macosXcodeProblems(readWorkflows())
  if (problems.length) {
    console.error(problems.join('\n'))
    process.exitCode = 1
  } else console.log(`Every macOS job selects Xcode ${XCODE} on ${RUNNER}.`)
}
