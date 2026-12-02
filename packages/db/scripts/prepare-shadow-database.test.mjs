// Learning path Step 115: CI coverage gaps.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-115-ci-coverage-gaps
// Story 8.8 AC3: `db:shadow:prepare` creates the `auth` schema and the `auth.jwt()` STUB that
// `prisma migrate diff --from-migrations` needs to replay 20260420113000. The stub behaves
// nothing like Supabase's function, so the script must never touch a database anything reads:
// it refuses DATABASE_URL, the local Supabase port and any database not named as a shadow.
// The SQL runs on every CI job, so it must be idempotent.
//
// The real-database half runs only when SHADOW_PREPARE_TEST_URL points at a disposable
// database (an isolated pg17 from scripts/integration-postgres.mjs); CI's db-drift job runs
// the prepare step twice against its own service, which proves the same property there.
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  assertShadowTarget,
  prepareShadowDatabase,
  SHADOW_SETUP_SQL,
} from './prepare-shadow-database.mjs'

const SHADOW = 'postgresql://postgres:postgres@127.0.0.1:55432/cc_shadow'

describe('shadow target guard', () => {
  test('accepts a loopback database named as a shadow', () => {
    assert.doesNotThrow(() =>
      assertShadowTarget(SHADOW, {
        DATABASE_URL: 'postgresql://postgres:postgres@127.0.0.1:55432/cc_main',
      })
    )
  })

  test('accepts when DATABASE_URL is unset', () => {
    assert.doesNotThrow(() => assertShadowTarget(SHADOW, {}))
  })

  test('refuses a missing or empty target', () => {
    assert.throws(() => assertShadowTarget(undefined, {}))
    assert.throws(() => assertShadowTarget('', {}))
    assert.throws(() => assertShadowTarget('   ', {}))
  })

  test('refuses a target that is not a postgres URL', () => {
    assert.throws(() => assertShadowTarget('not a url', {}))
    assert.throws(() => assertShadowTarget('mysql://root@127.0.0.1:3306/cc_shadow', {}))
  })

  test('refuses the DATABASE_URL target, also when only the spelling differs', () => {
    assert.throws(
      () => assertShadowTarget(SHADOW, { DATABASE_URL: SHADOW }),
      /DATABASE_URL/
    )
    // Same host, port and database: query parameters and a trailing slash do not make it a
    // different database.
    assert.throws(
      () =>
        assertShadowTarget(SHADOW, {
          DATABASE_URL:
            'postgresql://other:secret@127.0.0.1:55432/cc_shadow?schema=public',
        }),
      /DATABASE_URL/
    )
    assert.throws(
      () =>
        assertShadowTarget(SHADOW, {
          DATABASE_URL: 'postgres://postgres:postgres@localhost:55432/cc_shadow',
        }),
      /DATABASE_URL/
    )
  })

  test('refuses the local Supabase port 54322 whatever the database name', () => {
    assert.throws(() =>
      assertShadowTarget('postgresql://postgres:postgres@127.0.0.1:54322/cc_shadow', {})
    )
    assert.throws(() =>
      assertShadowTarget('postgresql://postgres:postgres@localhost:54322/shadow', {})
    )
  })

  test('refuses a database whose name lacks shadow', () => {
    for (const name of ['postgres', 'couture', 'cc_main', 'shady_main']) {
      assert.throws(
        () =>
          assertShadowTarget(
            `postgresql://postgres:postgres@127.0.0.1:55432/${name}`,
            {}
          ),
        new RegExp('shadow'),
        name
      )
    }
    // `shadow` in the user, password or host does not count: only the database name does.
    assert.throws(() =>
      assertShadowTarget('postgresql://shadow:shadow@shadow.local:55432/postgres', {})
    )
  })

  test('the refusal never prints the password', () => {
    try {
      assertShadowTarget(
        'postgresql://postgres:hunter2-secret@127.0.0.1:54322/postgres',
        {}
      )
      assert.fail('should refuse')
    } catch (error) {
      assert.doesNotMatch(String(error?.message), /hunter2-secret/)
    }
  })
})

describe('shadow setup SQL', () => {
  const sql = SHADOW_SETUP_SQL

  test('creates the auth schema idempotently', () => {
    assert.match(sql, /CREATE SCHEMA IF NOT EXISTS\s+"?auth"?/i)
  })

  test('creates the auth.jwt() stub idempotently, returning jsonb from request.jwt.claims', () => {
    assert.match(sql, /CREATE OR REPLACE FUNCTION\s+"?auth"?\."?jwt"?\s*\(\s*\)/i)
    assert.match(sql, /RETURNS\s+jsonb/i)
    assert.match(sql, /request\.jwt\.claims/)
  })

  test('creates anon, authenticated and service_role only when missing', () => {
    for (const role of ['anon', 'authenticated', 'service_role']) {
      assert.match(sql, new RegExp(`'${role}'`), role)
    }
    // Role creation sits behind a pg_roles existence check, never a bare CREATE ROLE that
    // fails on a server that has them (local Supabase) or a second run.
    assert.match(sql, /pg_roles/)
    for (const statement of sql.match(/CREATE ROLE[^;]*;/gi) ?? []) {
      assert.ok(
        /IF NOT EXISTS[\s\S]*pg_roles/i.test(sql),
        `unguarded role creation: ${statement}`
      )
    }
  })

  test('never drops anything and never touches public, private or storage', () => {
    assert.doesNotMatch(sql, /\bDROP\b/i)
    assert.doesNotMatch(sql, /\b(public|private|storage)\./i)
  })

  test('never grants or revokes against CURRENT_USER (supautils segfault)', () => {
    assert.doesNotMatch(sql, /(GRANT|REVOKE)[^;]*CURRENT_USER/i)
  })
})

const liveUrl = process.env.SHADOW_PREPARE_TEST_URL
describe(
  'shadow setup on a disposable database',
  { skip: !liveUrl && 'SHADOW_PREPARE_TEST_URL unset' },
  () => {
    test('creates the database when missing, runs twice, and leaves one working auth.jwt()', async () => {
      const { default: pg } = await import('pg')
      // A fresh database per run, next to the one the job names, so "created when missing" is
      // exercised every time and nothing from a previous run is reused.
      const target = new URL(liveUrl)
      target.pathname = `/${target.pathname.slice(1)}_${process.pid}`
      const admin = new URL(liveUrl)
      admin.pathname = '/postgres'
      const drop = async () => {
        const client = new pg.Client({ connectionString: admin.href })
        await client.connect()
        try {
          await client.query(`DROP DATABASE IF EXISTS "${target.pathname.slice(1)}"`)
        } finally {
          await client.end()
        }
      }
      await drop()
      try {
        await prepareShadowDatabase(target.href, {})
        await prepareShadowDatabase(target.href, {})
        const client = new pg.Client({ connectionString: target.href })
        await client.connect()
        try {
          await client.query(
            'SELECT set_config(\'request.jwt.claims\', \'{"sub":"x"}\', false)'
          )
          const { rows } = await client.query("SELECT auth.jwt() ->> 'sub' AS sub")
          assert.equal(rows[0].sub, 'x')
          const functions = await client.query(
            `SELECT count(*)::int AS n FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname = 'auth' AND p.proname = 'jwt'`
          )
          assert.equal(functions.rows[0].n, 1)
          const roles = await client.query(
            "SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role')"
          )
          assert.equal(roles.rowCount, 3)
        } finally {
          await client.end()
        }
      } finally {
        await drop()
      }
    })

    test('the CLI refuses a guarded target and creates nothing', async () => {
      const { spawnSync } = await import('node:child_process')
      const { fileURLToPath } = await import('node:url')
      const script = fileURLToPath(
        new URL('./prepare-shadow-database.mjs', import.meta.url)
      )
      const refused = new URL(liveUrl)
      refused.pathname = '/cc_main_guard_probe'
      const result = spawnSync(process.execPath, [script], {
        env: { ...process.env, SHADOW_DATABASE_URL: refused.href },
        encoding: 'utf8',
      })
      assert.notEqual(result.status, 0)
      assert.match(result.stderr, /shadow/)
      const { default: pg } = await import('pg')
      const admin = new URL(liveUrl)
      admin.pathname = '/postgres'
      const client = new pg.Client({ connectionString: admin.href })
      await client.connect()
      try {
        const { rowCount } = await client.query(
          "SELECT 1 FROM pg_database WHERE datname = 'cc_main_guard_probe'"
        )
        assert.equal(rowCount, 0)
      } finally {
        await client.end()
      }
    })
  }
)
