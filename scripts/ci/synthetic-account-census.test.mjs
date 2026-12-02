// Learning path Step 109: Test data hygiene (one namespace for throwaway accounts).
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-109-test-data-hygiene
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { after, test } from 'node:test'
import { SYNTHETIC_EMAIL_DOMAIN } from '../lib/synthetic-account.mjs'
import { execFileSync } from 'node:child_process'
import os from 'node:os'
import path from 'node:path'
import {
  CENSUS_ROOTS,
  DURABLE_ADDRESSES,
  RANDOM_EMAIL_GENERATOR,
  addressesOutsideNamespace,
  censusFiles,
  censusProblems,
} from './synthetic-account-census.mjs'

const addresses = (text) => addressesOutsideNamespace(text).map((found) => found.address)

/** A throwaway repository: every census root holds one clean file, the seed one address. */
const fixtureRoots = []
after(() => {
  for (const root of fixtureRoots) fs.rmSync(root, { recursive: true, force: true })
})

function fixtureRepo(extra = {}, { durable = true } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'synthetic-census-'))
  fixtureRoots.push(root)
  execFileSync('git', ['init', '-q'], { cwd: root })
  const files = {
    'packages/db/prisma/seeds/fixture-seed.ts':
      "export const seed = { email: 'seed1@example.com' }",
    ...Object.fromEntries(
      CENSUS_ROOTS.map((prefix) => [
        prefix.endsWith('/')
          ? `${prefix}fixture.ts`
          : prefix.endsWith('.mjs')
            ? prefix
            : `${prefix}fixture.mjs`,
        "const email = `fx-${id}@synthetic.test`\nconst seed = 'seed1@example.com'",
      ])
    ),
  }
  if (durable)
    for (const [index, entry] of DURABLE_ADDRESSES.entries()) {
      const file = entry.files?.[0] ?? `${CENSUS_ROOTS[0]}durable-${index}.ts`
      const address = entry.address ?? 'spotlight-author-1@example.com'
      files[file] = `${files[file] ?? ''}\nconst durable = '${address}'`
    }
  for (const [file, text] of Object.entries({ ...files, ...extra })) {
    if (text === null) {
      delete files[file]
      continue
    }
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
    fs.writeFileSync(path.join(root, file), text)
  }
  return root
}

test('a clean repository has no problem, read through git including new files', () => {
  const root = fixtureRepo()
  assert.deepEqual(censusProblems(root), [])
  assert.ok(censusFiles(root).length >= CENSUS_ROOTS.length)
})

test('an address outside the namespace in any tier is a problem naming file and line', () => {
  const tier = `${CENSUS_ROOTS.find((prefix) => prefix.startsWith('k6'))}load.ts`
  const root = fixtureRepo({
    [tier]: 'const a = 1\nconst email = `${p}+${n}@k6.couturecast.test`',
  })
  assert.deepEqual(
    censusProblems(root).map((line) => line.split(' is outside')[0]),
    [`${tier}:2 \${p}+\${n}@k6.couturecast.test`]
  )
})

test('a Faker email generator is a problem', () => {
  const tier = `${CENSUS_ROOTS[0]}faker.ts`
  const root = fixtureRepo({ [tier]: 'const email = faker.internet.email()' })
  assert.match(censusProblems(root).join('\n'), /faker\.internet\.email\(/)
})

test('script unit tests and the namespace boundary files are not scanned', () => {
  const lib = CENSUS_ROOTS.find((prefix) => prefix.startsWith('scripts/lib'))
  const root = fixtureRepo({
    [`${lib}parser.test.mjs`]: "const sample = 'x@example.org'",
  })
  assert.deepEqual(censusProblems(root), [])
})

test('a named durable address nothing uses is a problem', () => {
  const problems = censusProblems(fixtureRepo({}, { durable: false }))
  assert.equal(problems.length, DURABLE_ADDRESSES.length)
  for (const line of problems) assert.match(line, /^durable entry .+ is used nowhere/)
})

test('a census root with nothing to read is a problem, so a renamed tree cannot pass empty', () => {
  const maestro = CENSUS_ROOTS.find((prefix) => prefix.startsWith('maestro'))
  const root = fixtureRepo({ [`${maestro}fixture.ts`]: null })
  assert.deepEqual(censusProblems(root), [`no file under ${maestro} was scanned`])
})

test('a seed address outside @example.com is a problem', () => {
  const root = fixtureRepo({
    'packages/db/prisma/seeds/fixture-seed.ts':
      "export const seed = { email: 'seed1@synthetic.test' }",
  })
  assert.ok(
    censusProblems(root).includes(
      'seed address seed1@synthetic.test must stay on @example.com'
    )
  )
})

test('each shape a tier used before the convergence is caught', () => {
  const planted = [
    'email: `${uuid}@example.test`',
    'email: `community-e2e-${suffix}@example.com`',
    'const email = `${prefix}+${Date.now()}@k6.couturecast.test`',
    'email: `${randomUUID()}@cc68.test`',
    'email: `actor-${id}@sponsorship.test`',
    'email: `cc614-${label}@erasure.test`',
    'email: `${testPrefix}@couture-cast.test`',
    'email: `community-canary+${runId}@couturecast.invalid`',
    "email: 'member@gmail.com'",
  ].join('\n')
  assert.deepEqual(addresses(planted), [
    '${uuid}@example.test',
    'community-e2e-${suffix}@example.com',
    '${prefix}+${Date.now()}@k6.couturecast.test',
    '${randomUUID()}@cc68.test',
    'actor-${id}@sponsorship.test',
    'cc614-${label}@erasure.test',
    '${testPrefix}@couture-cast.test',
    'community-canary+${runId}@couturecast.invalid',
    'member@gmail.com',
  ])
})

test('a domain joined onto an id elsewhere, and a domain that starts with a digit, are caught', () => {
  assert.deepEqual(
    addresses(
      [
        "const email = id + '@example.com'",
        'const domain = "@example.test"',
        "email: 'member@1password.example'",
        "const fine = id + '@synthetic.test'",
      ].join('\n')
    ),
    ['member@1password.example', '@example.com', '@example.test']
  )
})

test('a look-alike of the namespace is outside it', () => {
  assert.deepEqual(
    addresses(
      [
        "'a@synthetic.test.example.com'",
        "'a@notsynthetic.test'",
        "'a@sub.synthetic.test'",
      ].join('\n')
    ),
    ['a@synthetic.test.example.com', 'a@notsynthetic.test', 'a@sub.synthetic.test']
  )
})

test('the namespace in any case, URL userinfo, git identities and package versions pass', () => {
  assert.deepEqual(
    addresses(
      [
        'email: `fx-${id}@synthetic.test`',
        "email: 'Case.Variant@Synthetic.Test'",
        "url: 'postgresql://postgres:secret@db.example.com:5432/postgres'",
        "redis: 'rediss://default:pw@redis.example.com:6379'",
        "run('-c', 'user.email=t@t.invalid', 'commit')",
        "git('config', 'user.email', 'fixture@example.invalid')",
        "'react@18.3.1'",
        "import { test } from '@playwright/test'",
        '// a comment that names `@example.com` documents, it creates nothing',
      ].join('\n')
    ),
    []
  )
})

test('the line number points at the address', () => {
  assert.deepEqual(addressesOutsideNamespace("a\nb\nemail: 'x@example.com'\n"), [
    { line: 3, address: 'x@example.com', domain: 'example.com' },
  ])
})

test('a Faker email generator is a random domain', () => {
  const text =
    'const email = faker.internet.email()\nconst b = faker . internet . exampleEmail()'
  assert.equal([...text.matchAll(RANDOM_EMAIL_GENERATOR)].length, 2)
})

test('the namespace is one domain in the TypeScript and the Node copies', () => {
  assert.equal(SYNTHETIC_EMAIL_DOMAIN, 'synthetic.test')
  const typescript = fs.readFileSync(
    new URL('../../packages/testing/src/synthetic-account.ts', import.meta.url),
    'utf8'
  )
  assert.match(typescript, /export const SYNTHETIC_EMAIL_DOMAIN = 'synthetic\.test'/)
})
