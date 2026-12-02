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
 *   `scripts/prune-community-worker-deps.mjs` assembles inside apps/api/Dockerfile.community-worker.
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
      if (typeof via === 'string') continue
      if (!isRecord(via)) throw new Error(`${scope}: unreadable advisory in ${name}`)
      findings.push({
        scope,
        id: advisoryId(via.url, via.source),
        package: String(via.name ?? name),
        severity: requireSeverity(via.severity, `${scope} ${name}`),
        title: String(via.title ?? ''),
        url: String(via.url ?? ''),
      })
    }
  }
  return unique(findings)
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
    for (const field of ['id', 'package', 'reason', 'upstreamFix'])
      if (typeof entry[field] !== 'string' || entry[field].trim() === '')
        throw new Error(`${where} (${entry.id ?? 'no id'}): ${field} is required`)
    if (!GHSA.test(entry.id))
      throw new Error(`${where}: id must be one GHSA advisory id, got ${entry.id}`)
    if (!PACKAGE_NAME.test(entry.package))
      throw new Error(`${where}: package must name one package, got ${entry.package}`)
    const key = `${entry.package}\u0000${entry.id}`
    if (seen.has(key))
      throw new Error(`${where}: duplicate of ${entry.package} ${entry.id}`)
    seen.add(key)
  }
  return entries
}

/**
 * The verdict: high and critical findings no exception lists block; an exception that matches
 * no finding of either scan is stale; the rest of the listed findings are excepted.
 */
export function evaluateFindings(findings, exceptions) {
  const listed = new Set(exceptions.map((entry) => `${entry.package}\u0000${entry.id}`))
  const reported = new Set(
    findings.map((finding) => `${finding.package}\u0000${finding.id}`)
  )
  const blocking = []
  const excepted = []
  for (const finding of findings) {
    if (!BLOCKING_SEVERITIES.has(finding.severity)) continue
    if (listed.has(`${finding.package}\u0000${finding.id}`)) excepted.push(finding)
    else blocking.push(finding)
  }
  const stale = exceptions.filter(
    (entry) => !reported.has(`${entry.package}\u0000${entry.id}`)
  )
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

function apiFindings() {
  const result = spawnSync(
    'npm',
    ['audit', '--omit=dev', '--workspace', 'apps/api', '--json'],
    { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }
  )
  if (result.error) throw new Error(`api: npm audit did not run: ${result.error.message}`)
  // The exit code says only whether something was found; the JSON says what.
  return npmAuditFindings(result.stdout, 'api')
}

async function workerFindings(tree) {
  const body = workerPackageSet(tree)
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
  let json
  try {
    json = JSON.parse(text)
  } catch {
    throw new Error(
      `community-worker: bulk advisory response is not JSON: ${text.slice(0, 200)}`
    )
  }
  return {
    packages: Object.keys(body).length,
    findings: bulkAdvisoryFindings(json, 'community-worker'),
  }
}

/** The worker tree the Dockerfile ships, assembled by its own prune step. */
function pruneWorkerTree() {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-worker-audit-'))
  const result = spawnSync(
    process.execPath,
    ['scripts/prune-community-worker-deps.mjs', '--out', out, '--json'],
    { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }
  )
  if (result.status !== 0) throw new Error('the community worker prune step failed')
  return out
}

function readExceptions(file) {
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
  return validateExceptions(Array.isArray(raw) ? raw : raw?.exceptions)
}

const describeFinding = (finding) =>
  `${finding.severity} ${finding.package} ${finding.id} [${finding.scope}] ${finding.title} ${finding.url}`

export async function main(argv = process.argv.slice(2)) {
  const option = (name) => {
    const at = argv.indexOf(`--${name}`)
    return at < 0 ? undefined : argv[at + 1]
  }
  const exceptions = readExceptions(path.resolve(option('exceptions') ?? EXCEPTIONS_FILE))
  const givenTree = option('worker-tree')
  const tree = givenTree ? path.resolve(givenTree) : pruneWorkerTree()
  try {
    const api = apiFindings()
    const worker = await workerFindings(tree)
    console.log(
      `api: ${api.length} advisories; community-worker: ${worker.findings.length} advisories across ${worker.packages} packages`
    )
    const verdict = evaluateFindings([...api, ...worker.findings], exceptions)
    for (const finding of verdict.excepted) {
      const entry = exceptions.find(
        (candidate) =>
          candidate.id === finding.id && candidate.package === finding.package
      )
      console.log(
        `excepted: ${describeFinding(finding)}\n  upstream fix: ${entry.upstreamFix}`
      )
    }
    for (const finding of verdict.blocking)
      console.error(`::error::unlisted ${describeFinding(finding)}`)
    for (const entry of verdict.stale)
      console.error(
        `::error::stale exception: ${entry.package} ${entry.id} is no longer reported; remove it from scripts/ci/dependency-audit-exceptions.json`
      )
    if (verdict.blocking.length || verdict.stale.length) {
      process.exitCode = 1
      return
    }
    console.log(
      'Dependency audit passed: no unlisted high or critical advisory, no stale exception.'
    )
  } finally {
    if (!givenTree) fs.rmSync(tree, { recursive: true, force: true })
  }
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
