#!/usr/bin/env node
// Learning path Step 115: CI coverage gaps.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-115-ci-coverage-gaps
/**
 * Story 8.8 AC2 (review BH22): the dependency audit gate for the two production trees this repo
 * ships from the API workspace.
 *
 * - `api`: `npm audit --omit=dev --workspace apps/api --json`, the API's production tree with
 *   the workspace packages it depends on.
 * - `community-worker`: the tree the worker image ships, which is what
 *   `scripts/lib/worker-prune.mjs --image community` assembles inside apps/api/Dockerfile.community-worker.
 *   Every installed package.json of that output is sent to the npm bulk advisory endpoint, the
 *   database `npm audit` itself reads, so both scans judge by the same advisories.
 *
 * A high or critical advisory blocks unless scripts/ci/dependency-audit-exceptions.json lists it:
 * one entry per advisory (GHSA id) in one package, with the reason it stays and its upstream fix
 * (a version, issue or pull request). A listed advisory the scans no longer report fails as stale,
 * so the list shrinks as fixes land. No entry expires: a calendar date would turn an unrelated
 * pull request red. Severities come from the advisory JSON and never from an exit code, and
 * anything the gate cannot read (a registry error, non-JSON output, an `error` key) fails it.
 *
 *   node scripts/ci/dependency-audit.mjs [--worker-tree <prune output>] [--exceptions <file>]
 *
 * Without --worker-tree it runs the prune script into a temporary directory, which needs the
 * Prisma client generated and apps/api built.
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
export const EXCEPTIONS_FILE = path.join(
  root,
  'scripts/ci/dependency-audit-exceptions.json'
)
export const BULK_ADVISORY_URL =
  'https://registry.npmjs.org/-/npm/v1/security/advisories/bulk'
export const BLOCKING_SEVERITIES = new Set(['high', 'critical'])
const GHSA = /^GHSA(-[a-z0-9]{4}){3}$/
const PACKAGE_NAME = /^(@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*$/i

/** The advisory id: the GHSA id of the advisory URL, else npm's numeric source id. */
function advisoryId(url, fallback) {
  const match = /\/(GHSA-[\w-]+)$/i.exec(String(url ?? ''))
  if (match) return match[1]
  if (fallback === undefined || fallback === null)
    throw new Error('advisory without an id')
  return String(fallback)
}

function requireSeverity(value, where) {
  if (!['info', 'low', 'moderate', 'high', 'critical'].includes(value))
    throw new Error(`${where}: unreadable severity ${JSON.stringify(value)}`)
  return value
}

/** The two trees the gate scans; every exception names the one it is about. */
export const SCOPES = ['api', 'community-worker']
/** Scope, package and advisory: what one exception covers and one finding is. */
const findingKey = (entry) => `${entry.scope}\u0000${entry.package}\u0000${entry.id}`

const isRecord = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

/** Drops repeated (package, advisory) pairs, keeping the first. */
function unique(findings) {
  const seen = new Set()
  return findings.filter((finding) => {
    const key = `${finding.package}\u0000${finding.id}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/**
 * Findings from `npm audit --json` output (auditReportVersion 2). Advisory objects sit in each
 * vulnerable entry's `via`; a string there only points at another vulnerable package, and an
 * entry's own severity is inherited, so only the advisory objects count.
 */
export function npmAuditFindings(text, scope) {
  let report
  try {
    report = JSON.parse(text)
  } catch {
    throw new Error(`${scope}: npm audit printed no JSON (${String(text).slice(0, 200)})`)
  }
  if (!isRecord(report)) throw new Error(`${scope}: npm audit JSON is not an object`)
  if (report.error !== undefined)
    throw new Error(`${scope}: npm audit failed: ${JSON.stringify(report.error)}`)
  if (!isRecord(report.vulnerabilities))
    throw new Error(`${scope}: npm audit JSON has no vulnerabilities object`)
  const findings = []
  for (const [name, entry] of Object.entries(report.vulnerabilities)) {
    if (!isRecord(entry) || !Array.isArray(entry.via))
      throw new Error(`${scope}: unreadable vulnerability entry ${name}`)
    for (const via of entry.via) {
      const finding = viaFinding(report.vulnerabilities, scope, name, entry, via)
      if (finding) findings.push(finding)
    }
  }
  return unique(findings)
}

/**
 * One `via` item: an advisory object becomes a finding. A string points at another vulnerable
 * package, whose entry carries the advisory; one with no entry of its own means the report lost
 * that advisory, so it throws.
 */
function viaFinding(vulnerabilities, scope, name, entry, via) {
  if (typeof via === 'string') {
    if (!isRecord(vulnerabilities[via]))
      throw new Error(
        `${scope}: ${name} names ${via} as its cause, and the report has no entry for ${via}`
      )
    return null
  }
  if (!isRecord(via)) throw new Error(`${scope}: unreadable advisory in ${name}`)
  return {
    scope,
    id: advisoryId(via.url, via.source),
    package: String(via.name ?? name),
    severity: requireSeverity(via.severity, `${scope} ${name}`),
    title: String(via.title ?? ''),
    url: String(via.url ?? ''),
    range: typeof via.range === 'string' ? via.range : undefined,
    nodes: Array.isArray(entry.nodes) ? entry.nodes.map(String) : [],
  }
}

/**
 * Throws unless an `npm audit` run completed against the registry: it exited 0 (nothing found)
 * or 1 (something found) on its own, with no signal, and npm was not in offline mode, where it
 * answers a valid empty report without asking the registry.
 */
export function assertAuditRunCompleted({ status, signal, offline }) {
  if (signal) throw new Error(`api: npm audit was terminated by ${signal}`)
  if (status !== 0 && status !== 1)
    throw new Error(`api: npm audit exited ${status ?? 'without a status'}`)
  if (offline)
    throw new Error('api: npm is in offline mode; the audit never read the registry')
}

/** The lockfile path a package `name` resolves to from `from`, as Node resolves it. */
function resolveLockPath(packages, from, name) {
  let base = from
  for (;;) {
    const candidate = `${base ? `${base}/` : ''}node_modules/${name}`
    if (packages[candidate]) return candidate
    if (!base) return null
    const nested = base.lastIndexOf('/node_modules/')
    base = nested >= 0 ? base.slice(0, nested) : ''
  }
}

/**
 * Review L4: the lockfile paths the API ships, following only production edges (dependencies,
 * optional and peer dependencies) from the workspace, through workspace links. `npm audit
 * --omit=dev --workspace` also keeps the API's dev-only packages that another workspace uses in
 * production, so its findings are held to this set.
 *
 * @param {{ packages: Record<string, object> }} lockfile parsed package-lock.json (v2 or v3)
 * @param {string} workspace the workspace's lockfile path
 * @returns {Set<string>}
 */
export function apiProductionInventory(lockfile, workspace = 'apps/api') {
  const packages = lockfile?.packages
  if (!isRecord(packages) || !isRecord(packages[workspace]))
    throw new Error(`the lockfile has no ${workspace} entry`)
  const inventory = new Set()
  const visited = new Set()
  const visit = (location) => {
    if (visited.has(location)) return
    visited.add(location)
    const entry = packages[location]
    if (entry.link) return visit(entry.resolved)
    if (location !== workspace) inventory.add(location)
    const edges = {
      ...entry.peerDependencies,
      ...entry.optionalDependencies,
      ...entry.dependencies,
    }
    for (const name of Object.keys(edges)) {
      const target = resolveLockPath(packages, location, name)
      if (target) visit(target)
      else if (
        !entry.optionalDependencies?.[name] &&
        !entry.peerDependenciesMeta?.[name]?.optional
      )
        throw new Error(`${location} needs ${name}, which the lockfile does not hold`)
    }
  }
  visit(workspace)
  return inventory
}

/** The findings whose vulnerable package is installed on a production path of the API. */
export function withinInventory(findings, inventory) {
  return findings.filter(
    (finding) =>
      !Array.isArray(finding.nodes) ||
      finding.nodes.length === 0 ||
      finding.nodes.some((node) => inventory.has(node))
  )
}

const VERSION = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/

function parseVersion(text) {
  const match = VERSION.exec(String(text ?? '').trim())
  if (!match) return null
  return { parts: match.slice(1, 4).map(Number), prerelease: match[4] ?? null }
}

/** Compares two release versions; a prerelease sorts before its release. */
function compareVersions(a, b) {
  for (let index = 0; index < 3; index++)
    if (a.parts[index] !== b.parts[index]) return a.parts[index] - b.parts[index]
  if (a.prerelease === b.prerelease) return 0
  if (a.prerelease === null) return 1
  if (b.prerelease === null) return -1
  return a.prerelease < b.prerelease ? -1 : 1
}

/**
 * Whether `version` falls in an advisory range as npm writes them: comparator sets joined by
 * `||`, each a space-separated list of `<`, `<=`, `>`, `>=` or `=` bounds (or a bare version,
 * or `*`). Throws when the range or the version cannot be read, so an unreadable advisory
 * never reads as out of range.
 */
export function satisfiesAdvisoryRange(version, range) {
  const parsed = parseVersion(version)
  if (!parsed) throw new Error(`unreadable version ${JSON.stringify(version)}`)
  if (typeof range !== 'string' || range.trim() === '')
    throw new Error(`unreadable advisory range ${JSON.stringify(range)}`)
  return range.split('||').some((set) => {
    const comparators = set.trim().split(/\s+/).filter(Boolean)
    if (comparators.length === 0)
      throw new Error(`unreadable advisory range ${JSON.stringify(range)}`)
    return comparators.every((comparator) => {
      if (comparator === '*') return true
      const match = /^(<=|>=|<|>|=)?(.+)$/.exec(comparator)
      const bound = parseVersion(match?.[2])
      if (!bound) throw new Error(`unreadable advisory range ${JSON.stringify(range)}`)
      const order = compareVersions(parsed, bound)
      switch (match[1] ?? '=') {
        case '<':
          return order < 0
        case '<=':
          return order <= 0
        case '>':
          return order > 0
        case '>=':
          return order >= 0
        default:
          return order === 0
      }
    })
  })
}

/**
 * Review (CodeRabbit, PR 344): npm lists every installed copy of a package under one entry, so
 * a high or critical advisory counts only when a copy on a production path of the API has a
 * version inside that advisory's own range. A finding with no node list, no readable range or a
 * production copy with no readable version makes the scan incomplete, and it throws. Moderate
 * and low findings, which never block, keep the package-level check of `withinInventory`.
 *
 * @param {Array<{ severity: string, package: string, id: string, range?: string, nodes?: string[] }>} findings
 * @param {{ inventory: Set<string>, lockfile: { packages: Record<string, { version?: string }> } }} production
 */
export function productionFindings(findings, { inventory, lockfile }) {
  return findings.filter((finding) => {
    if (!BLOCKING_SEVERITIES.has(finding.severity))
      return withinInventory([finding], inventory).length > 0
    if (!Array.isArray(finding.nodes) || finding.nodes.length === 0)
      throw new Error(
        `api: incomplete scan: ${finding.package} ${finding.id} names no installed path`
      )
    return finding.nodes
      .filter((node) => inventory.has(node))
      .some((node) => {
        const version = lockfile.packages?.[node]?.version
        try {
          return satisfiesAdvisoryRange(version, finding.range)
        } catch (error) {
          throw new Error(
            `api: incomplete scan: ${finding.package} ${finding.id} at ${node}: ${error.message}`
          )
        }
      })
  })
}

/** Findings from the npm bulk advisory endpoint: `{ package: [advisory, ...] }`. */
export function bulkAdvisoryFindings(json, scope) {
  if (!isRecord(json))
    throw new Error(`${scope}: bulk advisory response is not an object`)
  if (json.error !== undefined)
    throw new Error(
      `${scope}: bulk advisory request failed: ${JSON.stringify(json.error)}`
    )
  const findings = []
  for (const [name, advisories] of Object.entries(json)) {
    if (!Array.isArray(advisories))
      throw new Error(`${scope}: advisories for ${name} are not a list`)
    for (const advisory of advisories) {
      if (!isRecord(advisory))
        throw new Error(`${scope}: unreadable advisory for ${name}`)
      findings.push({
        scope,
        id: advisoryId(advisory.url, advisory.id),
        package: name,
        severity: requireSeverity(advisory.severity, `${scope} ${name}`),
        title: String(advisory.title ?? ''),
        url: String(advisory.url ?? ''),
      })
    }
  }
  return unique(findings)
}

/**
 * Every entry names one advisory (a GHSA id) in one package, why it stays and its upstream fix.
 * Returns the entries; throws on the first broken one.
 */
export function validateExceptions(entries) {
  if (!Array.isArray(entries)) throw new Error('the exceptions file must hold a list')
  const seen = new Set()
  for (const [index, entry] of entries.entries()) {
    const where = `exception ${index + 1}`
    if (!isRecord(entry)) throw new Error(`${where} is not an object`)
    for (const field of ['id', 'package', 'reason', 'upstreamFix', 'scope'])
      if (typeof entry[field] !== 'string' || entry[field].trim() === '')
        throw new Error(`${where} (${entry.id ?? 'no id'}): ${field} is required`)
    if (!SCOPES.includes(entry.scope))
      throw new Error(
        `${where} (${entry.id}): scope must be one of ${SCOPES.join(', ')}, got ${entry.scope}`
      )
    if (!GHSA.test(entry.id))
      throw new Error(`${where}: id must be one GHSA advisory id, got ${entry.id}`)
    if (!PACKAGE_NAME.test(entry.package))
      throw new Error(`${where}: package must name one package, got ${entry.package}`)
    const key = findingKey(entry)
    if (seen.has(key))
      throw new Error(
        `${where}: duplicate of ${entry.scope} ${entry.package} ${entry.id}`
      )
    seen.add(key)
  }
  return entries
}

/**
 * The verdict, per scan: a high or critical finding blocks unless an exception lists it in that
 * scan's scope (an API rationale never clears the worker tree, or the reverse); an exception its
 * own scan no longer reports is stale; the rest of the listed findings are excepted.
 */
export function evaluateFindings(findings, exceptions) {
  const listed = new Set(exceptions.map(findingKey))
  const reported = new Set(findings.map(findingKey))
  const blocking = []
  const excepted = []
  for (const finding of findings) {
    if (!BLOCKING_SEVERITIES.has(finding.severity)) continue
    if (listed.has(findingKey(finding))) excepted.push(finding)
    else blocking.push(finding)
  }
  const stale = exceptions.filter((entry) => !reported.has(findingKey(entry)))
  return { blocking, stale, excepted }
}

/** The package directories directly inside one node_modules, scoped ones included. */
function packageDirectories(nodeModules) {
  const directories = []
  for (const entry of fs.readdirSync(nodeModules, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue
    const full = path.join(nodeModules, entry.name)
    // Workspace packages are symlinks into the tree; they are this repo's code.
    if (entry.isSymbolicLink() || !entry.isDirectory()) continue
    if (entry.name.startsWith('@')) {
      for (const scoped of fs.readdirSync(full, { withFileTypes: true }))
        if (scoped.isDirectory() && !scoped.isSymbolicLink())
          directories.push(path.join(full, scoped.name))
    } else directories.push(full)
  }
  return directories
}

/**
 * `{ name: [versions] }` of every package installed in a prune output: each node_modules package
 * and the node_modules nested inside it, at any depth, wherever the output keeps one.
 */
export function workerPackageSet(directory) {
  if (!fs.existsSync(directory))
    throw new Error(`worker tree ${directory} does not exist`)
  const set = {}
  const add = (name, version) => {
    set[name] ??= []
    if (!set[name].includes(version)) set[name].push(version)
  }
  const visitNodeModules = (nodeModules) => {
    for (const packageDirectory of packageDirectories(nodeModules)) {
      const manifest = path.join(packageDirectory, 'package.json')
      if (fs.existsSync(manifest)) {
        const { name, version } = JSON.parse(fs.readFileSync(manifest, 'utf8'))
        if (typeof name === 'string' && typeof version === 'string') add(name, version)
      }
      const nested = path.join(packageDirectory, 'node_modules')
      if (fs.existsSync(nested)) visitNodeModules(nested)
    }
  }
  // node_modules directories outside packages: the root one and the workspaces' own.
  const walk = (current) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.isSymbolicLink()) continue
      const full = path.join(current, entry.name)
      if (entry.name === 'node_modules') visitNodeModules(full)
      else walk(full)
    }
  }
  walk(directory)
  if (Object.keys(set).length === 0)
    throw new Error(`worker tree ${directory} holds no installed package`)
  return set
}

/** Whether npm is configured offline, where `npm audit` never asks the registry. */
function npmOffline() {
  if (/^(true|1)$/i.test(process.env.npm_config_offline ?? '')) return true
  const result = spawnSync('npm', ['config', 'get', 'offline'], {
    cwd: root,
    encoding: 'utf8',
  })
  if (result.status !== 0 || result.signal)
    throw new Error('api: npm config get offline did not complete')
  return result.stdout.trim() === 'true'
}

/** The API's production findings: npm's workspace audit, held to the production inventory. */
function apiFindings({ auditJson, lockfile }) {
  let text = auditJson
  if (text === undefined) {
    const offline = npmOffline()
    const result = spawnSync(
      'npm',
      ['audit', '--omit=dev', '--workspace', 'apps/api', '--json'],
      { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }
    )
    if (result.error)
      throw new Error(`api: npm audit did not run: ${result.error.message}`)
    // The exit code says only whether something was found (0 or 1); the JSON says what.
    assertAuditRunCompleted({ status: result.status, signal: result.signal, offline })
    text = result.stdout
  }
  return productionFindings(npmAuditFindings(text, 'api'), {
    inventory: apiProductionInventory(lockfile),
    lockfile,
  })
}

/** The bulk advisory response for the worker tree's package set. */
async function fetchWorkerAdvisories(body) {
  const response = await fetch(BULK_ADVISORY_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(60_000),
  })
  const text = await response.text()
  if (!response.ok)
    throw new Error(
      `community-worker: bulk advisory request answered ${response.status}: ${text.slice(0, 200)}`
    )
  try {
    return JSON.parse(text)
  } catch {
    throw new Error(
      `community-worker: bulk advisory response is not JSON: ${text.slice(0, 200)}`
    )
  }
}

/**
 * The prune command apps/api/Dockerfile.community-worker runs. CC-8.10 merged the two worker prune
 * scripts into scripts/lib/worker-prune.mjs; PR 347 run 46871732887 failed the audit because it
 * still spawned the deleted scripts/prune-community-worker-deps.mjs.
 */
export const WORKER_PRUNE_ARGS = Object.freeze([
  'scripts/lib/worker-prune.mjs',
  '--image',
  'community',
])

/**
 * The worker tree the Dockerfile ships, assembled by its own prune step. `run` and `tmpRoot` are
 * injectable so a test can prove a failed or killed prune leaves no partial tree behind.
 */
export function pruneWorkerTree({ run = spawnSync, tmpRoot = os.tmpdir() } = {}) {
  const out = fs.mkdtempSync(path.join(tmpRoot, 'cc-worker-audit-'))
  const result = run(process.execPath, [...WORKER_PRUNE_ARGS, '--out', out, '--json'], {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  if (result.status !== 0 || result.signal) {
    // Only this function's own temporary output; a caller's --worker-tree is never touched.
    fs.rmSync(out, { recursive: true, force: true })
    throw new Error('the community worker prune step failed')
  }
  return out
}

function readExceptions(file) {
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
  return validateExceptions(Array.isArray(raw) ? raw : raw?.exceptions)
}

const describeFinding = (finding) =>
  `${finding.severity} ${finding.package} ${finding.id} [${finding.scope}] ${finding.title} ${finding.url}`

/**
 * The gate. `--api-audit-json <file>` reads a saved `npm audit --json` report instead of running
 * npm, and `--worker-advisories-json <file>` a saved bulk advisory response instead of pruning
 * and asking the registry, so a test can drive each scan's verdict offline. `--lockfile <file>`
 * names the lockfile the API inventory comes from (package-lock.json by default).
 */
/** The options `main` reads; each takes one value. */
export const AUDIT_OPTIONS = Object.freeze([
  'exceptions',
  'lockfile',
  'worker-tree',
  'api-audit-json',
  'worker-advisories-json',
])

/**
 * `--name value` pairs. An unknown option, a repeated one, a stray argument, or an option whose
 * value is missing or is itself an option throws: a defaulted input must mean the option was
 * omitted, never that its value was lost.
 */
export function parseAuditArgs(argv) {
  const options = {}
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index]
    const name = arg.startsWith('--') ? arg.slice(2) : null
    if (!name || !AUDIT_OPTIONS.includes(name))
      throw new Error(
        `unknown argument ${arg}; options are --${AUDIT_OPTIONS.join(', --')}`
      )
    if (name in options) throw new Error(`--${name} is given twice`)
    const value = argv[index + 1]
    if (value === undefined || value === '' || value.startsWith('--'))
      throw new Error(`--${name} needs a value`)
    options[name] = value
    index++
  }
  return options
}

export async function main(argv = process.argv.slice(2)) {
  const options = parseAuditArgs(argv)
  const option = (name) => options[name]
  const readText = (name) => {
    const file = option(name)
    return file === undefined ? undefined : fs.readFileSync(path.resolve(file), 'utf8')
  }
  const exceptions = readExceptions(path.resolve(option('exceptions') ?? EXCEPTIONS_FILE))
  const lockfile = JSON.parse(
    fs.readFileSync(
      path.resolve(option('lockfile') ?? path.join(root, 'package-lock.json')),
      'utf8'
    )
  )
  const api = apiFindings({ auditJson: readText('api-audit-json'), lockfile })
  const savedWorker = readText('worker-advisories-json')
  let worker
  if (savedWorker !== undefined) {
    let json
    try {
      json = JSON.parse(savedWorker)
    } catch {
      throw new Error('community-worker: the saved bulk advisory response is not JSON')
    }
    worker = {
      packages: 'saved',
      findings: bulkAdvisoryFindings(json, 'community-worker'),
    }
  } else {
    const givenTree = option('worker-tree')
    const tree = givenTree ? path.resolve(givenTree) : pruneWorkerTree()
    try {
      const body = workerPackageSet(tree)
      worker = {
        packages: Object.keys(body).length,
        findings: bulkAdvisoryFindings(
          await fetchWorkerAdvisories(body),
          'community-worker'
        ),
      }
    } finally {
      if (!givenTree) fs.rmSync(tree, { recursive: true, force: true })
    }
  }
  console.log(
    `api: ${api.length} production advisories; community-worker: ${worker.findings.length} advisories across ${worker.packages} packages`
  )
  const verdict = evaluateFindings([...api, ...worker.findings], exceptions)
  for (const finding of verdict.excepted) {
    const entry = exceptions.find(
      (candidate) =>
        candidate.scope === finding.scope &&
        candidate.id === finding.id &&
        candidate.package === finding.package
    )
    console.log(
      `excepted: ${describeFinding(finding)}\n  upstream fix: ${entry.upstreamFix}`
    )
  }
  for (const finding of verdict.blocking)
    console.error(`::error::unlisted ${describeFinding(finding)}`)
  for (const entry of verdict.stale)
    console.error(
      `::error::stale exception: ${entry.scope} ${entry.package} ${entry.id} is no longer reported by its scan; remove it from scripts/ci/dependency-audit-exceptions.json`
    )
  if (verdict.blocking.length || verdict.stale.length) {
    process.exitCode = 1
    return
  }
  console.log(
    'Dependency audit passed: no unlisted high or critical advisory, no stale exception.'
  )
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href
) {
  main().catch((error) => {
    console.error(`::error::dependency audit could not complete: ${error.message}`)
    process.exitCode = 1
  })
}
