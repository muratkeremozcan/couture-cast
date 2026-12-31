#!/usr/bin/env node
// The start of the Mobilewright lane: which tests run on which emulators.
// Learning path Step 138: A sharded Mobilewright lane with burn-in.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-138-a-sharded-mobilewright-lane-with-burn-in
// Learning path Step 145: Mobilewright as the pull request gate.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-145-mobilewright-as-the-pull-request-gate
//
// It writes plan.json and the job matrix. A pull request burns in its changed specs, and runs the
// whole accepted suite once when it changes anything else the mobilewright lane reads. A manual run
// picks its own specs. Playwright loads every spec to list it, so this needs the installed packages
// and the built shared ones. scripts/ci/mobilewright-lane.mjs compares the plan with what ran.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { listTests } from '../../mobilewright/support/tests.mjs'
import {
  select,
  shardCommand,
  shardCount,
} from '../../playwright/scripts/burn-in-changed.ts'
import { classify, laneInputs, matchesAny, readWorkspaceDependencies } from './lanes.mjs'
import { outputFile } from './mobilewright-lane.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const defaultInputs = laneInputs(readWorkspaceDependencies(root))

/** The fewest emulators for the whole suite. It takes more by itself as the ports add tests. */
export const SUITE_SHARDS = 6
/**
 * Test runs one emulator takes. On 2026-12-30 a hosted runner took 500 s for 13 tests, so ten runs
 * end well inside the 12 minutes run.mjs allows.
 */
const RUNS_PER_SHARD = 10
const BURN_IN_REPEATS = 5
/**
 * The most emulators one run takes, over all its groups. It is what the 300 sign-ins need. A
 * burn-in that needs more repeats each test less often, and the names of its jobs say so. A change
 * too large for even one repeat of each test fails the plan.
 */
const MAX_JOBS = 20
const SIGN_IN_RUNNERS = 20

/** Each Playwright project with its phone, its timing history and its fewest emulators for the whole suite. */
const PROJECTS = [
  {
    project: 'android',
    label: 'Android',
    profile: 'pixel_6',
    api: 36,
    target: 'google_apis_playstore',
    history: 'mobilewright-android',
    shards: SUITE_SHARDS,
  },
  // Drawn for the small phone.
  {
    project: 'visual',
    label: 'Visual',
    profile: 'small_phone',
    api: 34,
    target: 'google_apis',
    history: 'mobilewright-visual',
    shards: 1,
  },
  // The specs read the cache of a Release app, which only root can, and a Play image has no root.
  // One of them sends a card to the receiver app, which these jobs build.
  {
    project: 'share',
    label: 'Share',
    profile: 'pixel_6',
    api: 36,
    target: 'google_apis',
    history: 'mobilewright-share',
    shards: 1,
    receiver: true,
  },
]

/**
 * What the library picks. Only a changed spec counts here. A change to
 * a file that specs share runs the whole suite once instead.
 */
const BURN_IN = {
  testPatterns: ['tests/**/*.spec.ts'],
  skipBurnInPatterns: ['!tests/**/*.spec.ts'],
  burnInTestPercentage: 1,
}

const SPECS = ['mobilewright/tests/**/*.spec.ts']
/** What the lane reads and no emulator run does. The plan job itself runs the unit tests. */
const NOT_ON_DEVICE = ['**/*.md', '**/*.test.mjs', 'mobilewright/coverage/**']

/**
 * Whether a change needs the whole accepted suite: it wakes the `mobilewright` lane in
 * `scripts/ci/lanes.mjs` through a file other than a spec or a file no emulator reads.
 */
export const needsSuite = (changed, inputs = defaultInputs) =>
  changed.some(
    (file) =>
      classify(file, inputs).lanes.includes('mobilewright') &&
      !matchesAny(file, [...SPECS, ...NOT_ON_DEVICE])
  )

/**
 * One group of tests for each project that has any, with a job for each of its shards.
 * @param {string} id
 * @param {string} kind follows the project in the name of the job
 * @param {string[]} args the Playwright arguments that choose and repeat the tests
 * @param {(runs: number, project: { shards: number }) => number} shards
 */
function groupsOf(id, kind, args, shards, list) {
  return PROJECTS.flatMap((entry) => {
    const { project, profile, api, target, history, receiver } = entry
    const chosen = [`--project=${project}`, ...args]
    const tests = list(chosen).map(({ id: test, file, title }) => ({
      id: test,
      file,
      title,
    }))
    if (!tests.length) return []
    const label = `${entry.label} ${kind}`
    const total = Math.min(shards(tests.length, entry), tests.length)
    const jobs = Array.from({ length: total }, (_, index) => ({
      id: `${project}-${id}-${index + 1}`,
      name: total > 1 ? `${label}, shard ${index + 1} of ${total}` : label,
      profile,
      api,
      target,
      history,
      ...(receiver && { receiver }),
      // One argument a line, so none of them passes through a shell.
      args: shardCommand(['test', ...chosen], `${index + 1}/${total}`)
        .slice(1)
        .join('\n'),
    }))
    return [{ label, tests, jobs }]
  })
}

const bySize = (runs) => shardCount(runs, { perShard: RUNS_PER_SHARD, max: Infinity })
const jobsIn = (groups) => groups.flatMap(({ jobs }) => jobs).length

/** The changed specs, five times each or as often as fits on this many emulators. */
function burnInGroups(files, emulators, list) {
  for (let repeats = BURN_IN_REPEATS; ; repeats--) {
    const fewer =
      repeats < BURN_IN_REPEATS ? ` with ${repeats} of ${BURN_IN_REPEATS} repeats` : ''
    const groups = groupsOf(
      'burn-in',
      `burn-in${fewer}`,
      [...files, `--repeat-each=${repeats}`, '--retries=0'],
      // One changed test still gets a fresh emulator for each of its repeats.
      (runs) => Math.max(repeats, bySize(runs)),
      list
    )
    if (jobsIn(groups) <= emulators || repeats === 1) return groups
  }
}

/**
 * The groups of a run.
 * @param {{ specs?: string, repeat?: number, runners?: number, signIns?: number,
 *   burnIn?: string[], suite?: boolean }} wanted `burnIn` holds the filters that select the
 *   changed specs.
 * @param {(args: string[]) => { id: string, file: string, title: string }[]} list
 */
export function planGroups(
  { specs = '', repeat = 1, runners = 0, signIns = 0, burnIn, suite = !burnIn },
  list
) {
  const chosen = specs.split(/\s+/).filter(Boolean)
  if (chosen.some((spec) => spec.startsWith('-')))
    throw new Error('mobilewright_plan: `specs` takes file filters, no options')
  for (const [name, count, least] of [
    ['repeat', repeat, 1],
    ['runners', runners, 0],
    ['sign-ins', signIns, 0],
  ])
    if (!Number.isInteger(count) || count < least)
      throw new Error(`mobilewright_plan: ${name} is no count`)
  const groups = []
  if (signIns)
    groups.push(
      ...groupsOf(
        'sign-ins',
        'sign-ins',
        [
          'auth/signin.spec.ts',
          '--grep=signs in with an emailed code',
          `--repeat-each=${signIns * SIGN_IN_RUNNERS}`,
        ],
        () => SIGN_IN_RUNNERS,
        list
      )
    )
  else if (chosen.length || repeat > 1 || runners)
    groups.push(
      ...groupsOf(
        'chosen',
        'chosen specs',
        [...chosen, `--repeat-each=${repeat}`],
        (runs) => runners || bySize(runs),
        list
      )
    )
  else {
    // A port story adds its tests, and the suite takes the emulators they need.
    const enough = (runs, { shards }) => Math.max(shards, bySize(runs))
    const whole = suite ? groupsOf('specs', 'specs', [], enough, list) : []
    if (burnIn) groups.push(...burnInGroups(burnIn, MAX_JOBS - jobsIn(whole), list))
    groups.push(...whole)
  }
  if (!groups.length) throw new Error('mobilewright_plan: no test to run')
  if (jobsIn(groups) > MAX_JOBS)
    throw new Error(
      `mobilewright_plan: this needs ${jobsIn(groups)} emulators, and one run takes ${MAX_JOBS}. ` +
        'Change fewer specs at once, or lower `repeat` or `runners`.'
    )
  return groups
}

const git = (repository, ...args) =>
  execFileSync('git', args, { cwd: repository, encoding: 'utf8' }).trim()

/** A filter for one spec, whatever characters its name holds. Playwright reads it as a pattern. */
const filterFor = (file) => `/tests/${file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`

/** What the change against `base` burns in, and whether it needs the whole suite. */
export async function planChange(base, repository = root) {
  const changed = git(
    repository,
    ...['diff', '--no-renames', '--name-only', '-z', `${base}...HEAD`]
  )
    .split('\0')
    .filter(Boolean)
  const framework = path.join(repository, 'mobilewright')
  // The library reads the Playwright project it stands in.
  const before = process.cwd()
  process.chdir(framework)
  const selection = await select({ config: BURN_IN, baseBranch: base }).finally(() =>
    process.chdir(before)
  )
  const projects = PROJECTS.map(({ project }) => `--project=${project}`)
  const files = selection
    ? new Set(
        listTests(framework, [...projects, ...selection.command.slice(1)]).map(
          ({ file }) => file
        )
      )
    : new Set()
  // A change that selects nothing, such as a deleted spec, still runs the suite.
  if (!files.size) return { suite: true }
  return {
    suite: needsSuite(changed),
    burnIn: [...files].map(filterFor),
  }
}

async function plan(env) {
  const wanted = env.BASE
    ? await planChange(git(root, 'rev-parse', env.BASE))
    : {
        specs: env.SPECS,
        repeat: Number(env.REPEAT || 1),
        runners: Number(env.RUNNERS || 0),
        signIns: Number(env.SIGN_INS || 0),
      }
  const groups = planGroups(wanted, (args) =>
    listTests(path.join(root, 'mobilewright'), args)
  )
  fs.mkdirSync(path.dirname(outputFile('plan.json')), { recursive: true })
  fs.writeFileSync(outputFile('plan.json'), JSON.stringify(groups))
  for (const { label, tests, jobs } of groups)
    console.log(`${label}: ${tests.length} test runs on ${jobs.length} emulators`)
  const matrix = groups.flatMap((planned) => planned.jobs)
  if (env.GITHUB_OUTPUT)
    fs.appendFileSync(env.GITHUB_OUTPUT, `jobs=${JSON.stringify(matrix)}\n`)
}

if (
  process.argv[1] &&
  fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)
)
  await plan(process.env)
