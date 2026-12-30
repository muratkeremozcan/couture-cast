// Learning path Step 118: GitHub Actions cache budget.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-118-github-actions-cache-budget
//
// Story CC-8.15: the rule each Actions cache key family follows. The families themselves are
// listed once, in scripts/ci/cache-families.mjs (re-exported here). The repository holds 10 GB of cache; past that GitHub evicts the least
// recently used entries, and on 2026-12-02 that removed main's own entries, so new pull requests
// missed the weekly Ubuntu package cache and one run spent its whole 600 s package install bound (9a12fced8).
//
// - MAIN_ONLY: content that does not depend on the branch. Every ref restores main's entry; only
//   main saves (main pushes, nightly runs, dispatches on main, and the Monday refresh in
//   .github/workflows/actions-cache-refresh.yml). A step that saves one of these keys is
//   `actions/cache/save` whose `if:` ANDs `github.ref == 'refs/heads/main'`; never the combined
//   `actions/cache`, whose post step saves on every ref. `setup-gradle` sets `cache-read-only`
//   explicitly, and only GRADLE_WRITERS write.
// - PR_SAVED: content that follows the branch (a lockfile, a native fingerprint). A pull request
//   that changes it saves its own entry, which counts toward the budget and is deleted when the
//   pull request closes (scripts/ci/prune-actions-cache.mjs --closed-pr).
// - ACTION_SAVED: keys a third-party action saves inside itself, with no cache step of ours.
// - Not cached at all, for the budget: the pr-mobile-e2e AVD snapshot (1.72 GB; each shard
//   cold-boots, about 17 s more) and Gradle's artifact transforms (excluded from the writer).
//
// scripts/ci/cache-policy.test.mjs holds every cache step under .github to this list, and the
// story spec's inventory comes from `node scripts/ci/cache-policy.mjs inventory <listing.tsv>`.
import { readFileSync, readdirSync, existsSync, realpathSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse } from 'yaml'
import {
  ACTION_SAVED,
  GRADLE_WRITER,
  GRADLE_WRITER_READ_ONLY,
  GRADLE_WRITERS,
  MAIN_ONLY,
  MAIN_REF,
  PR_SAVED,
} from './cache-families.mjs'

export {
  ACTION_SAVED,
  GRADLE_WRITER,
  GRADLE_WRITER_READ_ONLY,
  GRADLE_WRITERS,
  MAIN_ONLY,
  MAIN_REF,
  PR_SAVED,
}

/** The family a key or key prefix belongs to, with its class, or null when no list names it. */
export function classifyKey(key) {
  for (const [kind, list] of [
    ['main-only', MAIN_ONLY],
    ['pr-saved', PR_SAVED],
    ['action-saved', ACTION_SAVED],
  ])
    for (const family of list)
      if (String(key).startsWith(family.prefix)) return { kind, family }
  return null
}

const unwrap = (expression) => {
  const text = String(expression ?? '').trim()
  const match = /^\$\{\{([\s\S]*)\}\}$/.exec(text)
  return (match ? match[1] : text).trim()
}

/** Splits an expression on a top-level operator, outside parentheses and quotes. */
function splitTop(text, operator) {
  const parts = []
  let depth = 0
  let quote = false
  let start = 0
  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    if (char === "'") quote = !quote
    if (quote) continue
    if (char === '(') depth++
    else if (char === ')') depth--
    else if (depth === 0 && text.startsWith(operator, i)) {
      parts.push(text.slice(start, i).trim())
      start = i + operator.length
      i += operator.length - 1
    }
  }
  parts.push(text.slice(start).trim())
  return parts
}

/** Drops parentheses that enclose the whole expression. */
function stripParens(text) {
  let value = text.trim()
  while (value.startsWith('(')) {
    let depth = 0
    let close = -1
    for (let i = 0; i < value.length; i++) {
      if (value[i] === '(') depth++
      else if (value[i] === ')' && --depth === 0) {
        close = i
        break
      }
    }
    if (close !== value.length - 1) break
    value = value.slice(1, -1).trim()
  }
  return value
}

const MAIN_TEST =
  /^(?:github\.ref\s*==\s*'refs\/heads\/main'|'refs\/heads\/main'\s*==\s*github\.ref)$/

/**
 * True when an `if:` cannot hold unless `test` matches one of its terms: a top-level AND chain with
 * such a term. Any top-level OR fails.
 */
export function requiresTerm(condition, test) {
  const text = stripParens(unwrap(condition))
  if (!text) return false
  if (splitTop(text, '||').length > 1) return false
  return splitTop(text, '&&').some((term) => test.test(stripParens(term)))
}

/** True when a step `if:` runs only on main: `github.ref == 'refs/heads/main'` is required. */
export const requiresMainRef = (condition) => requiresTerm(condition, MAIN_TEST)

/**
 * True when a setup action's `cache` input is off unless the ref is main: absent, empty, false,
 * or `<main guard> && <value> || ''|false`.
 */
export function setupCacheMainOnly(value) {
  if (value === undefined || value === null || value === false) return true
  const text = unwrap(value)
  if (text === '' || text === "''" || text === 'false') return true
  const alternatives = splitTop(text, '||')
  if (alternatives.length === 1) return requiresMainRef(text)
  if (alternatives.length !== 2 || !["''", 'false'].includes(alternatives[1]))
    return false
  return requiresMainRef(alternatives[0])
}

const SETUP_ACTIONS = {
  'gradle/actions/setup-gradle': 'gradle-',
  'actions/setup-node': 'node-cache-',
  'actions/setup-go': 'setup-go-',
  'actions/setup-java': 'setup-java-',
}
const CACHE_ACTIONS = ['actions/cache', 'actions/cache/restore', 'actions/cache/save']

/**
 * A setup action's `cache` input. actions/setup-go caches unless told not to (its `cache` input
 * defaults to true); setup-node and setup-java cache only when `cache` names a package manager.
 */
function setupCacheInput(action, step) {
  if (action === 'gradle/actions/setup-gradle') return undefined
  const raw = step.with?.cache
  return action === 'actions/setup-go' && raw === undefined ? true : raw
}
const cacheOff = (input) =>
  input === undefined || input === '' || input === false || input === 'false'

// playwright-smart-parallelization restores its timing history and pins in its plan step and
// saves them in its finish step.
const ACTION_CACHE_ACTIONS = [
  'muratkeremozcan/playwright-smart-parallelization',
  'muratkeremozcan/playwright-smart-parallelization/finish',
]
const ACTION_CACHE_ACTIONS_KEY = 'psp-'

const actionName = (uses) => String(uses ?? '').replace(/@.*$/, '')

/** The workflow and composite action files under `root`, relative. */
export function cacheFiles(root) {
  const workflows = path.join(root, '.github/workflows')
  const actions = path.join(root, '.github/actions')
  return [
    ...readdirSync(workflows)
      .filter((file) => /\.ya?ml$/.test(file))
      .map((file) => `.github/workflows/${file}`),
    ...readdirSync(actions)
      .map((dir) => `.github/actions/${dir}/action.yml`)
      .filter((file) => existsSync(path.join(root, file))),
  ].sort()
}

/** Every value a job's matrix gives `name`, from its axes and its include entries. */
function matrixValues(matrix, name) {
  if (!matrix || typeof matrix !== 'object') return []
  const values = Array.isArray(matrix[name]) ? [...matrix[name]] : []
  for (const entry of Array.isArray(matrix.include) ? matrix.include : [])
    if (entry && name in entry) values.push(entry[name])
  return [...new Set(values.map(String))]
}

/** The run text once for each matrix value it names, so a key script's arguments are concrete. */
function expandMatrix(run, matrix) {
  const names = [...run.matchAll(/\$\{\{\s*matrix\.([\w-]+)\s*\}\}/g)].map(
    (match) => match[1]
  )
  let texts = [run]
  for (const name of new Set(names)) {
    const values = matrixValues(matrix, name)
    if (!values.length) return null
    const pattern = new RegExp(`\\$\\{\\{\\s*matrix\\.${name}\\s*\\}\\}`, 'g')
    texts = texts.flatMap((text) => values.map((value) => text.replace(pattern, value)))
  }
  return texts
}

/** The family whose producer script (and arguments) the run text calls, or null. */
function producerFamily(run) {
  for (const family of [...MAIN_ONLY, ...PR_SAVED])
    for (const source of family.producers) {
      if (typeof source !== 'object') continue
      if (run.includes(source.script) && (!source.args || run.includes(source.args)))
        return { prefix: family.prefix, via: source.script }
    }
  return null
}

/**
 * The key prefix a step's key text resolves to: the literal text before the first expression,
 * or, for `${{ steps.<id>.outputs.<name> }}` and `${{ needs.<job>.outputs.<name> }}`, the
 * producing step's key (a restore step's own key, a producer script named in its `run:` with
 * every matrix value it may take, or the key it echoes from its env).
 *
 * @param {unknown} keyText
 * @param {{ steps: any[], jobs?: Record<string, any>, matrix?: any }} context
 * @returns {{ prefix: string, via: string } | null}
 */
export function resolveKey(keyText, context, seen = new Set()) {
  const text = String(keyText ?? '').trim()
  const literal = /^([^$]*)/.exec(text)[1].trim()
  if (literal) return { prefix: literal, via: 'literal' }
  const needs = /^\$\{\{\s*needs\.([\w-]+)\.outputs\.([\w-]+)\s*\}\}/.exec(text)
  if (needs) return resolveNeeds(needs[1], needs[2], context, seen)
  const reference = /^\$\{\{\s*steps\.([\w-]+)\.outputs\.([\w-]+)\s*\}\}/.exec(text)
  return reference ? resolveStepOutput(reference[1], context, seen) : null
}

/** A `needs.<job>.outputs.<name>` key: the output's own key, resolved inside that job. */
function resolveNeeds(jobId, name, { jobs = {} }, seen) {
  const job = jobs[jobId]
  const output = job?.outputs?.[name]
  if (!output || seen.has(`needs.${jobId}`)) return null
  seen.add(`needs.${jobId}`)
  return resolveKey(
    output,
    { steps: job.steps ?? [], jobs, matrix: job.strategy?.matrix },
    seen
  )
}

/** A `steps.<id>.outputs.<name>` key: what the producing step keys or prints. */
function resolveStepOutput(id, context, seen) {
  if (seen.has(id)) return null
  seen.add(id)
  const producer = context.steps.find((step) => step?.id === id)
  if (!producer) return null
  if (CACHE_ACTIONS.includes(actionName(producer.uses)))
    return resolveKey(producer.with?.key, context, seen)
  const runs = expandMatrix(String(producer.run ?? ''), context.matrix)
  const found = runs?.map(producerFamily) ?? []
  if (found.length && found.every((one) => one && one.prefix === found[0].prefix))
    return found[0]
  // A step that echoes a key built from another step's output, through its env.
  for (const value of Object.values(producer.env ?? {})) {
    const nested = resolveKey(value, context, seen)
    if (nested) return { ...nested, via: `${nested.via} via steps.${id}` }
  }
  return null
}

/**
 * Every cache-touching step in the workflow and composite action files.
 *
 * @param {string[]} files relative paths
 * @param {(file: string) => string} read
 */
export function cacheSteps(files, read) {
  const records = []
  for (const file of files) {
    const document = parse(read(file)) ?? {}
    const jobs = document.jobs
      ? Object.entries(document.jobs)
      : [['(composite)', { steps: document.runs?.steps ?? [] }]]
    for (const [job, body] of jobs) {
      const steps = body?.steps ?? []
      steps.forEach((step, index) => {
        const action = actionName(step?.uses)
        const name = step?.name ?? step?.id ?? `step ${index + 1}`
        const where = { file, job, step: name, runsOn: body?.['runs-on'] }
        if (CACHE_ACTIONS.includes(action)) {
          const resolved = resolveKey(step.with?.key, {
            steps,
            jobs: document.jobs ?? {},
            matrix: body?.strategy?.matrix,
          })
          records.push({
            ...where,
            action,
            key: resolved?.prefix ?? null,
            keyText: String(step.with?.key ?? ''),
            if: step.if,
            restores: action !== 'actions/cache/save',
            saves: action !== 'actions/cache/restore',
          })
        } else if (action in SETUP_ACTIONS) {
          const input = setupCacheInput(action, step)
          if (action !== 'gradle/actions/setup-gradle' && cacheOff(input)) return
          records.push({
            ...where,
            action,
            key: SETUP_ACTIONS[action],
            keyText: SETUP_ACTIONS[action],
            if: step.if,
            cache: input,
            readOnly: step.with?.['cache-read-only'],
            restores: true,
            saves: true,
          })
        } else if (ACTION_CACHE_ACTIONS.includes(action)) {
          // A third-party action that restores and saves its own cache keys (ACTION_SAVED).
          records.push({
            ...where,
            action,
            key: ACTION_CACHE_ACTIONS_KEY,
            keyText: ACTION_CACHE_ACTIONS_KEY,
            if: step.if,
            restores: true,
            saves: true,
          })
        } else if (action.startsWith('./.github/actions/')) {
          records.push({
            ...where,
            action,
            uses: action.slice(2),
            key: null,
            composite: true,
          })
        }
      })
    }
  }
  return records
}

/**
 * Every breach of the policy, each naming file, job and step.
 *
 * @param {ReturnType<typeof cacheSteps>} records
 */
export function policyViolations(records) {
  const problems = []
  for (const record of records) {
    if (record.composite) continue
    const found = record.key ? classifyKey(record.key) : null
    const at = `${record.file} job ${record.job} step "${record.step}"`
    // A setup action's own cache (setup-go, setup-node) is in no list since Step 118 dropped those
    // caches; one that saves off main says so first.
    if (!found && record.action in SETUP_ACTIONS && !setupCacheMainOnly(record.cache))
      problems.push(`${at}: ${record.action} cache input saves ${record.key} off main`)
    else if (!found)
      problems.push(
        `${at}: key ${record.keyText || '(none)'} is in no list of scripts/ci/cache-policy.mjs`
      )
    else if (found.kind === 'main-only') {
      const problem = mainOnlyProblem(record)
      if (problem) problems.push(`${at}: ${problem}`)
    }
  }
  return problems
}

/** Why a step that touches a main-only key could save it off main, or null when it cannot. */
function mainOnlyProblem(record) {
  if (record.action === 'gradle/actions/setup-gradle') {
    const writer = GRADLE_WRITERS.some(
      (one) => record.file === one.file && record.job === one.job
    )
    const ok = writer
      ? record.readOnly === GRADLE_WRITER_READ_ONLY
      : record.readOnly === true || record.readOnly === 'true'
    return ok
      ? null
      : `setup-gradle must set cache-read-only: ${writer ? GRADLE_WRITER_READ_ONLY : 'true'}`
  }
  if (record.action in SETUP_ACTIONS)
    return setupCacheMainOnly(record.cache)
      ? null
      : `${record.action} cache input saves ${record.key} off main`
  if (record.action === 'actions/cache')
    return `main-only key ${record.key} under combined actions/cache, which saves on every ref`
  if (record.action === 'actions/cache/save' && !requiresMainRef(record.if))
    return `saves main-only key ${record.key} without github.ref == '${MAIN_REF}' in its if`
  return null
}

/** Every family each list names that no step produces, so the lists stay exact. */
export function staleFamilies(records) {
  const used = new Set(
    records
      .filter((record) => record.key)
      .map((record) => classifyKey(record.key)?.family.prefix)
  )
  return [...MAIN_ONLY, ...PR_SAVED, ...ACTION_SAVED]
    .map((family) => family.prefix)
    .filter((prefix) => !used.has(prefix))
}

/** The jobs that reach each step, following composite actions to the workflow jobs using them. */
function restoringJobs(records) {
  const byAction = new Map()
  for (const record of records)
    if (record.job === '(composite)')
      byAction.set(path.dirname(record.file), [
        ...(byAction.get(path.dirname(record.file)) ?? []),
        record,
      ])
  // A composite step guarded to Linux (node-dependencies restores only there) is reached only from
  // jobs that run on Linux; a runner expression that names only macOS or Windows runners does not.
  const runsOnLinux = (record) => {
    const runsOn = [record.runsOn ?? ''].flat().join(' ')
    return !/macos|windows/i.test(runsOn) || /ubuntu|linux/i.test(runsOn)
  }
  const callers = (dir, linuxOnly, seen = new Set()) => {
    if (seen.has(dir)) return []
    seen.add(dir)
    return records
      .filter((record) => record.composite && record.uses === dir)
      .flatMap((record) =>
        record.job === '(composite)'
          ? callers(path.dirname(record.file), linuxOnly, seen)
          : !linuxOnly || runsOnLinux(record)
            ? [`${path.basename(record.file)}:${record.job}`]
            : []
      )
  }
  const jobs = new Map()
  for (const record of records) {
    if (record.composite || !record.key || !record.restores) continue
    const prefix = classifyKey(record.key)?.family.prefix ?? record.key
    const linuxOnly = /runner\.os\s*==\s*'Linux'/.test(String(record.if ?? ''))
    const names =
      record.job === '(composite)'
        ? callers(path.dirname(record.file), linuxOnly)
        : [`${path.basename(record.file)}:${record.job}`]
    jobs.set(prefix, new Set([...(jobs.get(prefix) ?? []), ...names]))
  }
  return jobs
}

/**
 * The AC1 inventory as a Markdown table: family, class, measured size per ref from a cache
 * listing (`id ref key bytes created accessed`, tab separated), and the jobs that restore it.
 */
export function inventoryMarkdown(records, listing = '', { summary = false } = {}) {
  const sizes = new Map()
  for (const line of listing.split('\n').filter(Boolean)) {
    const [, ref, key, bytes] = line.split('\t')
    const family = classifyKey(key)?.family.prefix ?? key
    const entry = sizes.get(family) ?? new Map()
    entry.set(ref, (entry.get(ref) ?? 0) + Number(bytes))
    sizes.set(family, entry)
  }
  const gb = (bytes) => `${(bytes / 1e9).toFixed(2)} GB`
  const jobs = restoringJobs(records)
  const rows = [
    '| Key prefix | Class | Measured size by ref | Saved by | Restored by |',
    '|---|---|---|---|---|',
  ]
  for (const [kind, list, savers] of [
    ['main-only', MAIN_ONLY, `\`${MAIN_REF}\` only`],
    ['PR-saved', PR_SAVED, 'any ref on a miss'],
    ['action-saved', ACTION_SAVED, 'the action, any ref'],
  ])
    for (const family of list) {
      const measured = [...(sizes.get(family.prefix) ?? new Map())]
        .map(([ref, bytes]) => `${ref} ${gb(bytes)}`)
        .join('; ')
      const restorers = [...(jobs.get(family.prefix) ?? [])].sort()
      // The summary names each family's workflows and counts its jobs, for a readable table.
      const workflows = [...new Set(restorers.map((job) => job.split(':')[0]))]
      const restoredBy = summary
        ? `${restorers.length} jobs in ${workflows.length} workflows`
        : restorers.join(', ')
      rows.push(
        `| \`${family.prefix}\` | ${kind} | ${measured || 'none listed'} | ${savers} | ${
          restoredBy || '-'
        } |`
      )
    }
  return rows.join('\n')
}

if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1])) {
  const root = fileURLToPath(new URL('../../', import.meta.url))
  const read = (file) => readFileSync(path.join(root, file), 'utf8')
  const records = cacheSteps(cacheFiles(root), read)
  const [command, ...rest] = process.argv.slice(2)
  const listing = rest.find((arg) => !arg.startsWith('--'))
  if (command === 'inventory') {
    console.log(
      inventoryMarkdown(records, listing ? readFileSync(listing, 'utf8') : '', {
        summary: rest.includes('--summary'),
      })
    )
  } else if (command === 'check') {
    const problems = [
      ...policyViolations(records),
      ...staleFamilies(records).map((p) => `stale family ${p}`),
    ]
    for (const problem of problems) console.error(`::error::${problem}`)
    process.exit(problems.length ? 1 : 0)
  } else {
    console.error(
      'usage: node scripts/ci/cache-policy.mjs inventory [listing.tsv] [--summary] | check'
    )
    process.exit(2)
  }
}
