// Learning path Step 109: Test data hygiene (the repository sweep).
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-109-test-data-hygiene
//
// The sweep's pure rules: what it refuses before any connection, how it reads a database URL
// for the driver, how it fences the storage client to one origin, and what it prints.
// apps/api/integration/synthetic-account-sweep.integration.spec.ts runs the planner and the
// apply against real PostgreSQL, where the SQL itself is what is under test.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  COMMUNITY_BUCKET,
  SweepRefusal,
  WARDROBE_BUCKET,
  assertLocalTargets,
  describePlan,
  describeResult,
  namespacePredicate,
  originBoundFetch,
  parseSweepArgs,
  pgConnectionConfig,
  runSweep,
  wardrobeFolders,
} from './synthetic-account-sweep.mjs'

const LOCAL_DB = 'postgresql://postgres:s3cret-pass@127.0.0.1:54322/postgres'
const LOCAL_SUPABASE = 'http://127.0.0.1:54321'
const SERVICE_KEY = 'service-role-key-for-tests'

/** Runs the CLI body with a database that must never be reached. */
async function sweep({ argv, env }) {
  const out = []
  const err = []
  let connected = 0
  const db = {
    statements: [],
    query: () => Promise.reject(new Error('the database was reached')),
    end: () => Promise.resolve(),
  }
  const code = await runSweep({
    argv,
    env,
    connect: async () => {
      connected += 1
      return db
    },
    createStorage: () => ({
      remove: () => Promise.reject(new Error('storage was reached')),
    }),
    log: (line) => out.push(line),
    error: (line) => err.push(line),
  })
  return { code, out, err, connected, db }
}

// --- the local-only guard -------------------------------------------------------------------

test('the three loopback forms pass for the database and the storage URL', () => {
  for (const host of ['127.0.0.1', 'localhost', '[::1]']) {
    const targets = assertLocalTargets({
      env: {
        DATABASE_URL: `postgresql://postgres:p@${host}:54322/postgres`,
        SUPABASE_URL: `http://${host}:54321`,
        SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY,
      },
      apply: true,
      storage: true,
    })
    assert.equal(targets.databaseUrl, `postgresql://postgres:p@${host}:54322/postgres`)
    assert.equal(targets.supabaseUrl, `http://${host}:54321`)
  }
})

const REFUSED_DATABASES = [
  [
    'a hosted Supabase database',
    'postgresql://postgres:s3cret-pass@db.abcdefgh.supabase.co:5432/postgres',
  ],
  [
    'the Supabase pooler',
    'postgresql://postgres.abc:s3cret-pass@aws-0-us-east-1.pooler.supabase.com:6543/postgres',
  ],
  [
    'a host that starts with a loopback address',
    'postgresql://u:s3cret-pass@127.0.0.1.evil.example:5432/db',
  ],
  [
    'a host that starts with localhost',
    'postgresql://u:s3cret-pass@localhost.supabase.co:5432/db',
  ],
  [
    'a second userinfo that hides the real host',
    'postgresql://u@localhost:s3cret-pass@db.supabase.co:5432/db',
  ],
  [
    'a host query override',
    'postgresql://u:s3cret-pass@127.0.0.1:5432/db?host=db.supabase.co',
  ],
  [
    'a hostaddr query override',
    'postgresql://u:s3cret-pass@localhost:5432/db?hostaddr=10.1.2.3',
  ],
  [
    'an upper-case host override',
    'postgresql://u:s3cret-pass@localhost:5432/db?HOST=db.supabase.co',
  ],
  ['an empty host', 'postgresql:///postgres'],
  ['another loopback-looking address', 'postgresql://u:s3cret-pass@127.0.0.2:5432/db'],
  ['the any address', 'postgresql://u:s3cret-pass@0.0.0.0:5432/db'],
  ['a container name', 'postgresql://u:s3cret-pass@postgres:5432/db'],
  ['another protocol', 'mysql://u:s3cret-pass@127.0.0.1:3306/db'],
  ['text that is not a URL', 'not a url s3cret-pass'],
  ['an empty value', '   '],
  ['no value', undefined],
]

for (const [label, databaseUrl] of REFUSED_DATABASES) {
  test(`DATABASE_URL is refused before any connection: ${label}`, async () => {
    const run = await sweep({ argv: [], env: { DATABASE_URL: databaseUrl } })
    assert.equal(run.code, 1)
    assert.equal(run.connected, 0)
    assert.equal(run.db.statements.length, 0)
    assert.equal(run.err.length, 1)
    assert.match(run.err[0], /^Refusing: DATABASE_URL /)
    assert.doesNotMatch(run.err.join('\n'), /s3cret-pass/)
  })
}

for (const variable of ['PGHOST', 'PGHOSTADDR']) {
  test(`a non-loopback ${variable} is refused even with a local DATABASE_URL`, async () => {
    const run = await sweep({
      argv: [],
      env: { DATABASE_URL: LOCAL_DB, [variable]: 'db.abcdefgh.supabase.co' },
    })
    assert.equal(run.code, 1)
    assert.equal(run.connected, 0)
    assert.match(run.err[0], new RegExp(`^Refusing: ${variable} `))
  })
  test(`a loopback ${variable} passes`, () => {
    assert.equal(
      assertLocalTargets({
        env: { DATABASE_URL: LOCAL_DB, [variable]: '127.0.0.1' },
        apply: false,
        storage: false,
      }).databaseUrl,
      LOCAL_DB
    )
  })
}

test('a hosted SUPABASE_URL is refused even when storage is skipped', async () => {
  for (const argv of [[], ['--no-storage'], ['--apply', '--no-storage']]) {
    const run = await sweep({
      argv,
      env: {
        DATABASE_URL: LOCAL_DB,
        SUPABASE_URL: 'https://abcdefgh.supabase.co',
        SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY,
      },
    })
    assert.equal(run.code, 1, argv.join(' '))
    assert.equal(run.connected, 0)
    assert.match(run.err[0], /^Refusing: SUPABASE_URL /)
    assert.doesNotMatch(run.err[0], new RegExp(SERVICE_KEY))
  }
})

test('--apply that sweeps storage refuses without a local SUPABASE_URL and service role key', () => {
  assert.throws(
    () =>
      assertLocalTargets({ env: { DATABASE_URL: LOCAL_DB }, apply: true, storage: true }),
    (error) => error instanceof SweepRefusal && error.variable === 'SUPABASE_URL'
  )
  assert.throws(
    () =>
      assertLocalTargets({
        env: { DATABASE_URL: LOCAL_DB, SUPABASE_URL: LOCAL_SUPABASE },
        apply: true,
        storage: true,
      }),
    (error) =>
      error instanceof SweepRefusal && error.variable === 'SUPABASE_SERVICE_ROLE_KEY'
  )
  assert.deepEqual(
    assertLocalTargets({ env: { DATABASE_URL: LOCAL_DB }, apply: true, storage: false }),
    { databaseUrl: LOCAL_DB, supabaseUrl: null, serviceRoleKey: null }
  )
})

test('an unknown option refuses before any connection', async () => {
  const run = await sweep({ argv: ['--aply'], env: { DATABASE_URL: LOCAL_DB } })
  assert.equal(run.code, 1)
  assert.equal(run.connected, 0)
  assert.throws(() => parseSweepArgs(['--force']), SweepRefusal)
  assert.deepEqual(parseSweepArgs([]), {
    apply: false,
    includeRecent: false,
    storage: true,
    help: false,
  })
})

// --- the namespace ----------------------------------------------------------------------------

test('the SQL namespace predicate binds the domain and rejects a second @', () => {
  assert.equal(
    namespacePredicate('u.email', 2),
    "(lower(split_part(u.email, '@', 2)) = $2 AND split_part(u.email, '@', 1) <> '' AND u.email NOT LIKE '%@%@%')"
  )
})

test('wardrobe folders are exact per-member folders and refuse ids that could escape them', () => {
  assert.deepEqual(
    wardrobeFolders(['old-a', '../seed', 'a/b', '', 'x'.repeat(129), 'ok_1']),
    [
      'wardrobe/old-a',
      'staging/old-a',
      'held/old-a',
      'wardrobe/ok_1',
      'staging/ok_1',
      'held/ok_1',
    ]
  )
})

// --- the driver and the storage client --------------------------------------------------

test('the driver gets the bare IPv6 loopback, not the bracketed URL host', () => {
  assert.deepEqual(
    pgConnectionConfig('postgresql://postgres:p%40ss@[::1]:54322/postgres'),
    {
      host: '::1',
      port: 54322,
      user: 'postgres',
      password: 'p@ss',
      database: 'postgres',
    }
  )
  assert.deepEqual(pgConnectionConfig('postgres://localhost/app'), {
    host: 'localhost',
    port: 5432,
    user: undefined,
    password: undefined,
    database: 'app',
  })
})

test('the storage fetch stays on the validated origin and never follows a redirect', async () => {
  const calls = []
  const fetchImpl = (input, init) => {
    calls.push({ input: String(input?.url ?? input), init })
    return Promise.resolve(new Response('{}'))
  }
  const bound = originBoundFetch('http://127.0.0.1:54321', fetchImpl)

  await bound('http://127.0.0.1:54321/storage/v1/object/wardrobe-images', {
    method: 'DELETE',
    headers: { apikey: SERVICE_KEY },
  })
  await bound(new URL('http://127.0.0.1:54321/storage/v1/bucket'))
  await bound(new Request('http://127.0.0.1:54321/storage/v1/object/list/x'))
  assert.equal(calls.length, 3)
  for (const call of calls) assert.equal(call.init.redirect, 'error')
  assert.equal(calls[0].init.method, 'DELETE')

  for (const elsewhere of [
    'https://abcdefgh.supabase.co/storage/v1/object/wardrobe-images',
    'http://127.0.0.1:54322/storage/v1/object',
    'http://localhost:54321/storage/v1/object',
    'https://127.0.0.1:54321/storage/v1/object',
    'not a url',
  ]) {
    await assert.rejects(
      bound(elsewhere, { headers: { apikey: SERVICE_KEY } }),
      /refused/
    )
  }
  assert.equal(calls.length, 3)
})

// --- what it prints ------------------------------------------------------------------------

const PLAN = {
  includeRecent: false,
  graceMinutes: 60,
  cutoff: '2026-12-01 23:00:00',
  accounts: ['old-a', 'old-b'],
  recentAccounts: ['young'],
  deferred: [{ id: 'open', reason: 'GarmentItem upload window open' }],
  tables: [
    { table: 'public."GarmentItem"', column: 'user_id', action: 'cascade', rows: 4 },
  ],
  wardrobeFolders: ['wardrobe/old-a'],
  storageBacked: true,
  buckets: { [WARDROBE_BUCKET]: ['wardrobe/old-a/g.jpg'], [COMMUNITY_BUCKET]: [] },
  communityPaths: [],
  communityPathsKept: 1,
  authCandidates: ['3f02b98a-36ee-435c-b997-7e712d26b796'],
  authUsers: 1,
  authHasCreatedAt: true,
}

test('the plan prints counts, ids and deferrals, never an email or a URL', () => {
  const printed = describePlan(PLAN).join('\n')
  assert.match(printed, /Accounts to sweep: 2/)
  assert.match(printed, /account old-a/)
  assert.match(printed, /Skipped inside the 60-minute grace window: 1/)
  assert.match(printed, /deferred open: GarmentItem upload window open/)
  assert.match(printed, /wardrobe-images: 1/)
  assert.match(printed, /Auth users: 1/)
  assert.doesNotMatch(printed, /@(?!synthetic\.test)|:\/\//)
  assert.match(
    describePlan({ ...PLAN, storageBacked: false, buckets: null, authUsers: null }).join(
      '\n'
    ),
    /no storage\.objects[\s\S]*Auth users: skipped/
  )
})

test('the result prints only tables it deleted from', () => {
  const printed = describeResult({
    removed: { [WARDROBE_BUCKET]: 1, [COMMUNITY_BUCKET]: 0 },
    deleted: { User: 2, GarmentItem: 0, AuditLog: 1 },
    deferred: [],
    authDeleted: 1,
    authKept: 1,
  }).join('\n')
  assert.match(printed, /User: 2/)
  assert.match(printed, /AuditLog: 1/)
  assert.doesNotMatch(printed, /GarmentItem/)
  assert.match(printed, /auth users: 1 \(kept, an app account holds the address: 1\)/)
})
