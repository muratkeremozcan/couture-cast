// Learning path Step 109: Test data hygiene (one namespace for throwaway accounts).
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-109-test-data-hygiene
//
// Story 8.6 AC1: every account an API integration, Playwright, Maestro, k6 or probe run creates
// sits in the reserved `@synthetic.test` namespace, so the repository-level sweep can find it.
// This census reads every file of those tiers and reports each email address outside the
// namespace. The seed keeps `@example.com`: its addresses are read from the seed source, so a
// spec may name a seed account it signs in as. A few durable or non-account addresses are named
// below, each with its reason, and an entry nothing uses any more fails the census too.
//
//   node scripts/ci/synthetic-account-census.mjs   exits 1 and lists every problem
//
// It runs in pr-checks.yml's typecheck job: that job runs whenever a change wakes any lane, so
// it runs for a change to every tree scanned here (scripts/ci/lanes.test.mjs holds that).
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { SYNTHETIC_EMAIL_DOMAIN } from '../lib/synthetic-account.mjs'

export const SYNTHETIC_DOMAIN = SYNTHETIC_EMAIL_DOMAIN

const repository = fileURLToPath(new URL('../../', import.meta.url))

/** The trees whose runs create accounts. A path matches when it starts with one of these. */
export const CENSUS_ROOTS = [
  'apps/api/integration/',
  'playwright/',
  'maestro/',
  'k6/',
  'packages/testing/src/',
  'packages/db/test/',
  'scripts/run-',
  'scripts/lib/',
  'scripts/e2e-',
  'scripts/probe-',
  'scripts/ops/',
  'scripts/community-screening-canary.mjs',
]

const CENSUS_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.mts',
  '.mjs',
  '.js',
  '.cjs',
  '.yaml',
  '.yml',
  '.sh',
])

/**
 * Unit tests of the scripts tiers check parsers and scrubbers, and create no account; the scripts
 * tiers are scanned for the code that does. Every other tree is scanned whole.
 */
function isScriptUnitTest(file) {
  return file.startsWith('scripts/') && /\.(test|spec)\.m?[jt]s$/.test(file)
}

/**
 * Files that define or test the namespace boundary name look-alike and seed-like domains on
 * purpose: the module's own counterexamples, the sweep spec, which seeds them into a database
 * of its own (dropped afterwards) to prove the sweep leaves them alone, and the harness
 * matcher's unit tests. None of them creates an account anywhere else.
 */
const NAMESPACE_BOUNDARY_FILES = new Set([
  'packages/testing/src/synthetic-account.ts',
  'apps/api/integration/synthetic-account-sweep.integration.spec.ts',
  // Unit tests of the harness address matcher: the old and look-alike shapes it must refuse.
  'playwright/support/helpers/real-session-harness.spec.ts',
])

/**
 * Addresses outside the namespace that stay, with why. `files` limits an entry to those files.
 * The census fails on an entry no scanned file uses, so this list cannot outlive its reasons.
 */
export const DURABLE_ADDRESSES = [
  {
    pattern: /^spotlight-author-\d+@example\.com$/,
    reason:
      'the seeded City Spotlight authors; community-spotlight.ts builds their addresses from SEEDED_SPOTLIGHT_AUTHOR_IDS',
  },
  {
    address: 'synthetic-prod-member@example.com',
    reason: 'the durable hosted production member (CC-8.1); no sweep may reach it',
  },
  {
    address: 'other@example.com',
    files: ['playwright/support/helpers/prod-synthetic-member.spec.ts'],
    reason: 'an override value for the durable hosted member, not an account',
  },
  {
    address: 'tester@example.com',
    reason: 'the Playwright AUTH_USERNAME default, a credential reference',
  },
  {
    address: 'preview.tester@couturecast.app',
    reason: 'a preview credential reference in the Playwright environments',
  },
  {
    address: 'stylist@couturecast.com',
    reason: 'a credential reference in the Playwright environments',
  },
  {
    address: 'muratkerem@gmail.com',
    files: ['playwright/tests/legal-pages.spec.ts'],
    reason: 'the contact address the legal pages publish, not an account',
  },
]

const EMAIL =
  /[A-Za-z0-9._%+$}{)(-]+@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,})\b/g

/**
 * The text an address sits in is a URL's userinfo (`postgresql://user:pass@host`), a git
 * identity (`user.email`), or a package specifier: none of those is an account.
 */
function isNotAnAccount(text, start) {
  const lineStart = text.lastIndexOf('\n', start) + 1
  const before = text.slice(lineStart, start)
  const token = before.split(/[\s'"`(,=]/).pop() ?? ''
  if (token.includes('://')) return true
  if (/user\.email['"]?\s*[,=]\s*['"]?$/.test(before) || /user\.email=$/.test(before))
    return true
  return false
}

/**
 * A domain written on its own, to be joined onto a local part elsewhere:
 * `id + '@example.com'`, `` `@${domain}` `` excluded since it names no domain.
 */
const DOMAIN_ONLY = /(?<=['"`])@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,})\b/g

/** Every address in `text` that is outside the namespace: `{ line, address, domain }`. */
export function addressesOutsideNamespace(text) {
  const found = []
  for (const match of text.matchAll(EMAIL)) {
    const domain = match[1]
    if (domain.toLowerCase() === SYNTHETIC_DOMAIN) continue
    const at = match.index + match[0].indexOf('@')
    const local = match[0].slice(0, match[0].indexOf('@')).replace(/^[(]+/, '')
    if (!/[A-Za-z0-9}]$/.test(local)) continue
    if (isNotAnAccount(text, match.index)) continue
    const line = text.slice(0, at).split('\n').length
    found.push({ line, address: `${local}@${domain}`, domain })
  }
  for (const match of text.matchAll(DOMAIN_ONLY)) {
    const domain = match[1]
    if (domain.toLowerCase() === SYNTHETIC_DOMAIN) continue
    const lineStart = text.lastIndexOf('\n', match.index) + 1
    // A comment that names a domain documents it; only code joins one onto an id.
    if (/^\s*(\/\/|\*|\/\*|#)/.test(text.slice(lineStart, match.index))) continue
    const line = text.slice(0, match.index).split('\n').length
    found.push({ line, address: `@${domain}`, domain })
  }
  return found
}

/** A random-domain generator: Faker's email builders mint ordinary consumer domains. */
export const RANDOM_EMAIL_GENERATOR =
  /\bfaker\s*\.\s*internet\s*\.\s*(email|exampleEmail)\s*\(/g

/** The seed's literal addresses, read from its source. */
export function seedAddresses(root = repository) {
  const seeds = path.join(root, 'packages/db/prisma/seeds')
  const addresses = new Set()
  for (const entry of fs.readdirSync(seeds, { recursive: true })) {
    const file = path.join(seeds, String(entry))
    if (!/\.(ts|mjs|js)$/.test(file) || !fs.statSync(file).isFile()) continue
    for (const match of fs
      .readFileSync(file, 'utf8')
      .matchAll(/['"]([^'"\s`$]+@[^'"\s`$]+)['"]/g)) {
      addresses.add(match[1].toLowerCase())
    }
  }
  return addresses
}

/** Tracked and new files under the census roots, repository-relative. */
export function censusFiles(root = repository) {
  const listed = execFileSync(
    'git',
    ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
    { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }
  )
  return listed
    .split('\0')
    .filter(Boolean)
    .filter((file) => CENSUS_ROOTS.some((prefix) => file.startsWith(prefix)))
    .filter((file) => CENSUS_EXTENSIONS.has(path.extname(file)))
    .filter((file) => !isScriptUnitTest(file) && !NAMESPACE_BOUNDARY_FILES.has(file))
    .filter((file) => fs.existsSync(path.join(root, file)))
}

function durableEntry(file, address) {
  const lower = address.toLowerCase()
  return DURABLE_ADDRESSES.find(
    (entry) =>
      (entry.pattern
        ? entry.pattern.test(lower)
        : entry.address.toLowerCase() === lower) &&
      (!entry.files || entry.files.includes(file))
  )
}

/**
 * The census: `violations` are addresses outside the namespace that are neither the seed's nor
 * named above, plus every random-domain generator; `unusedDurable` are named entries nothing uses.
 */
export function runCensus(root = repository) {
  const seed = seedAddresses(root)
  const used = new Set()
  const violations = []
  for (const file of censusFiles(root)) {
    const text = fs.readFileSync(path.join(root, file), 'utf8')
    for (const found of addressesOutsideNamespace(text)) {
      if (seed.has(found.address.toLowerCase())) continue
      const entry = durableEntry(file, found.address)
      if (entry) {
        used.add(entry)
        continue
      }
      violations.push({ file, ...found })
    }
    for (const match of text.matchAll(RANDOM_EMAIL_GENERATOR)) {
      const line = text.slice(0, match.index).split('\n').length
      violations.push({ file, line, address: match[0], domain: 'random' })
    }
  }
  const unusedDurable = DURABLE_ADDRESSES.filter((entry) => !used.has(entry))
  return { violations, unusedDurable, seed }
}

/**
 * Everything wrong with the tree, one line each: addresses outside the namespace, named entries
 * nothing uses, a census root with no file to read (a renamed tree would pass empty), and a seed
 * address outside `@example.com` (the seed must stay out of the sweepable namespace).
 */
export function censusProblems(root = repository) {
  const { violations, unusedDurable, seed } = runCensus(root)
  const files = censusFiles(root)
  return [
    ...violations.map(
      (found) =>
        `${found.file}:${found.line} ${found.address} is outside @${SYNTHETIC_DOMAIN}; move it into the namespace with its prefix as the label, or name a durable address with its reason`
    ),
    ...unusedDurable.map(
      (entry) =>
        `durable entry ${entry.address ?? String(entry.pattern)} is used nowhere; remove it`
    ),
    ...CENSUS_ROOTS.filter(
      (prefix) => !files.some((file) => file.startsWith(prefix))
    ).map((prefix) => `no file under ${prefix} was scanned`),
    ...(seed.size === 0 ? ['no seed address was found'] : []),
    ...[...seed]
      .filter((address) => !address.endsWith('@example.com'))
      .map((address) => `seed address ${address} must stay on @example.com`),
  ]
}

if (
  process.argv[1] &&
  fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const problems = censusProblems()
  for (const problem of problems) console.log(`::error::${problem}`)
  if (problems.length > 0) process.exitCode = 1
  else
    console.log(
      `Every account address in ${censusFiles().length} files is in the namespace.`
    )
}
