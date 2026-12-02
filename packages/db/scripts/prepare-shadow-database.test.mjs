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
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  assertShadowTarget,
  MAX_DATABASE_NAME_BYTES,
  PRISMA_ENV_FILES,
  ShadowGuardError,
  shadowFailureMessage,
  prepareShadowDatabase,
  resolveShadowConnection,
  SHADOW_SETUP_SQL,
  shadowDestinationLabel,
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

  test('accepts when DATABASE_URL is unset and no Prisma env file names one', () => {
    assert.doesNotThrow(() => assertShadowTarget(SHADOW, {}, []))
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

  test('the refusal names its reason and never prints the password', () => {
    assert.throws(
      () =>
        assertShadowTarget(
          'postgresql://postgres:hunter2-secret@127.0.0.1:54322/postgres',
          {}
        ),
      (error) => {
        assert.match(error.message, /port 54322 is the local Supabase database/)
        assert.doesNotMatch(error.message, /hunter2-secret/)
        return true
      }
    )
  })
})

// Review H1 and M1: the guard checks the URL, but pg dials what its own parser resolves: query
// options (host, port, dbname, password) override the authority and PG* variables fill what is
// left empty. The config both clients use must be exactly the checked target, and no message may
// print a credential however it was supplied.
describe('effective connection (review H1)', () => {
  const BASE = 'postgresql://postgres:postgres@127.0.0.1:55432/cc_shadow'

  test('the config both clients use is the authority the guard checked', () => {
    const config = resolveShadowConnection(BASE, {})
    assert.equal(config.host, '127.0.0.1')
    assert.equal(Number(config.port), 55432)
    assert.equal(config.database, 'cc_shadow')
    assert.equal(config.user, 'postgres')
    assert.equal(
      typeof config.connectionString,
      'undefined',
      'never a raw string pg re-parses'
    )
  })

  test('assertShadowTarget returns that same config', () => {
    assert.deepEqual(assertShadowTarget(BASE, {}), resolveShadowConnection(BASE, {}))
  })

  test('PGPORT cannot move a URL without a port to the local Supabase port', () => {
    // Refusing is as safe as pinning 5432; dialing 54322 is the failure.
    let config
    try {
      config = resolveShadowConnection(
        'postgresql://postgres:postgres@127.0.0.1/cc_shadow',
        {
          PGPORT: '54322',
        }
      )
    } catch {
      return
    }
    assert.equal(Number(config.port), 5432)
  })

  test('options pg would read beyond the checked target never reach the config', () => {
    const allowed = new Set(['host', 'port', 'database', 'user', 'password', 'ssl'])
    let config
    try {
      config = resolveShadowConnection(
        `${BASE}?options=-c%20search_path%3Devil&hostaddr=10.0.0.1&dbname=postgres`,
        {}
      )
    } catch {
      return
    }
    for (const key of Object.keys(config))
      assert.ok(allowed.has(key), `unexpected ${key}`)
    assert.equal(config.database, 'cc_shadow')
  })

  for (const [name, url, env] of [
    ['a host query option', `${BASE}?host=10.20.30.40`, {}],
    ['a port query option', `${BASE}?port=54322`, {}],
    ['a socket host query option', `${BASE}?host=/var/run/postgresql`, {}],
    [
      'no host in the URL (pg would use PGHOST)',
      'postgresql:///cc_shadow',
      { PGHOST: '10.20.30.40' },
    ],
    ['no host and no PGHOST (pg would use its default)', 'postgresql:///cc_shadow', {}],
  ]) {
    test(`refuses ${name}`, () => {
      assert.throws(() => resolveShadowConnection(url, env))
      assert.throws(() => assertShadowTarget(url, env))
    })
  }

  test('a port option cannot smuggle the local Supabase port past the guard', () => {
    assert.throws(() => assertShadowTarget(`${BASE}?port=54322`, {}))
  })
})

describe('credentials never reach a message (review M1)', () => {
  const SECRET = 'SYNTHETIC-SECRET-8f3a91'
  const messageOf = (fn) => {
    try {
      fn()
    } catch (error) {
      return String(error?.message)
    }
    return ''
  }

  test('the destination label is host:port/database only', () => {
    const config = resolveShadowConnection(
      `postgresql://user-${SECRET}:${SECRET}@127.0.0.1:55432/cc_shadow`,
      {}
    )
    assert.equal(shadowDestinationLabel(config), '127.0.0.1:55432/cc_shadow')
  })

  for (const [name, url] of [
    [
      'authority password, refused port',
      `postgresql://postgres:${SECRET}@127.0.0.1:54322/cc_shadow`,
    ],
    [
      'authority password, refused name',
      `postgresql://postgres:${SECRET}@127.0.0.1:55432/postgres`,
    ],
    [
      'query password, refused name',
      `postgresql://postgres@127.0.0.1:55432/postgres?password=${SECRET}`,
    ],
    [
      'query password, refused port',
      `postgresql://postgres@127.0.0.1:54322/cc_shadow?password=${SECRET}`,
    ],
    [
      'query password, host override',
      `postgresql://postgres@127.0.0.1:55432/cc_shadow?password=${SECRET}&host=10.0.0.9`,
    ],
    ['user carrying the secret', `postgresql://${SECRET}@127.0.0.1:54322/cc_shadow`],
  ]) {
    test(`refusal with ${name} prints no credential`, () => {
      const message = messageOf(() => assertShadowTarget(url, {}))
      assert.ok(message, 'refused')
      assert.ok(!message.includes(SECRET), message)
    })
  }

  test('a DATABASE_URL clash names no credential from either URL', () => {
    const message = messageOf(() =>
      assertShadowTarget(`postgresql://postgres:${SECRET}@127.0.0.1:55432/cc_shadow`, {
        DATABASE_URL: `postgresql://other:${SECRET}-main@127.0.0.1:55432/cc_shadow`,
      })
    )
    assert.match(message, /DATABASE_URL/)
    assert.ok(!message.includes(SECRET), message)
  })
})

// CodeRabbit PR 344 review: the port pg would dial, the 63-byte name PostgreSQL would truncate
// to, the DATABASE_URL Prisma reads from packages/db/.env, and pg errors that can quote
// credentials.
describe('guard edges (CodeRabbit)', () => {
  const at = (database, port = 55432) =>
    `postgresql://postgres:postgres@127.0.0.1:${port}/${database}`

  test('refuses port 0, which pg would treat as its default', () => {
    assert.throws(
      () => resolveShadowConnection(at('cc_shadow', 0), {}),
      /the port must be 1 to 65535/
    )
  })

  test('refuses a name PostgreSQL would truncate, by UTF-8 bytes', () => {
    assert.equal(MAX_DATABASE_NAME_BYTES, 63)
    const fits = `cc_shadow_${'x'.repeat(63 - 10)}`
    assert.equal(Buffer.byteLength(fits), 63)
    assert.doesNotThrow(() => assertShadowTarget(at(fits), {}, []))
    assert.throws(
      () => assertShadowTarget(at(`${fits}x`), {}, []),
      /the database name is over 63 bytes, and PostgreSQL would truncate it/
    )
    // 'é' is two bytes: 29 of them plus 'shadow_' is 65 bytes in 36 characters.
    const wide = encodeURIComponent(`shadow_${'é'.repeat(29)}`)
    assert.throws(() => assertShadowTarget(at(wide), {}, []), /over 63 bytes/)
  })

  describe('DATABASE_URL from the Prisma env files', () => {
    const withEnvFile = (body, run) => {
      const dir = mkdtempSync(path.join(os.tmpdir(), 'cc88-prisma-env-'))
      const file = path.join(dir, '.env')
      writeFileSync(file, body)
      try {
        return run([file])
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    }

    test('the defaults are the two files the Prisma CLI reads', () => {
      assert.deepEqual(
        PRISMA_ENV_FILES.map((file) =>
          path.relative(path.resolve(import.meta.dirname, '..'), file)
        ),
        ['.env', path.join('prisma', '.env')]
      )
    })

    test('a file DATABASE_URL naming the shadow is refused when the environment has none', () => {
      withEnvFile(`DATABASE_URL="${at('cc_shadow')}"\n`, (files) => {
        assert.throws(
          () => assertShadowTarget(at('cc_shadow'), {}, files),
          /DATABASE_URL/
        )
      })
    })

    test('the environment DATABASE_URL wins over the file', () => {
      withEnvFile(`DATABASE_URL="${at('cc_shadow')}"\n`, (files) => {
        assert.doesNotThrow(() =>
          assertShadowTarget(at('cc_shadow'), { DATABASE_URL: at('cc_main') }, files)
        )
      })
    })

    test('a file without DATABASE_URL passes', () => {
      withEnvFile('OTHER=1\n', (files) => {
        assert.doesNotThrow(() => assertShadowTarget(at('cc_shadow'), {}, files))
      })
    })
  })

  test('an unparseable DATABASE_URL is refused, never ignored', () => {
    assert.throws(
      () => assertShadowTarget(at('cc_shadow'), { DATABASE_URL: 'not a url' }, []),
      /DATABASE_URL is not a URL/
    )
    assert.throws(
      () => assertShadowTarget(at('cc_shadow'), { DATABASE_URL: 'mysql://r@h/db' }, []),
      /DATABASE_URL must be a postgres URL/
    )
  })

  test('a DATABASE_URL whose pg-effective port is the shadow port is the same database', () => {
    assert.throws(
      () =>
        assertShadowTarget(
          at('cc_shadow'),
          { DATABASE_URL: 'postgresql://postgres@127.0.0.1:5432/cc_shadow?port=55432' },
          []
        ),
      /DATABASE_URL/
    )
    // Its authority default (5432) is checked too.
    assert.throws(
      () =>
        assertShadowTarget(
          at('cc_shadow', 5432),
          { DATABASE_URL: 'postgresql://postgres@localhost/cc_shadow' },
          []
        ),
      /DATABASE_URL/
    )
  })

  test('every guard refusal is a ShadowGuardError', () => {
    for (const url of [at('cc_shadow', 54322), at('postgres'), at('cc_shadow', 0)]) {
      assert.throws(() => assertShadowTarget(url, {}, []), ShadowGuardError, url)
    }
  })

  describe('failure messages', () => {
    const SECRET = 'SYNTHETIC-pg-secret-77'
    test('a guard refusal prints its own message', () => {
      assert.equal(shadowFailureMessage(new ShadowGuardError('Refusing x')), 'Refusing x')
    })
    test('the stub refusal (P0001) prints the fixed refusal', () => {
      assert.equal(
        shadowFailureMessage(
          Object.assign(new Error(`raw ${SECRET}`), { code: 'P0001' })
        ),
        'auth.jwt() exists and is not the shadow stub; refusing to replace it'
      )
    })
    test('any other pg error prints its code only, never its text', () => {
      const message = shadowFailureMessage(
        Object.assign(new Error(`password authentication failed: ${SECRET}`), {
          code: '28P01',
        })
      )
      assert.equal(message, 'the shadow database could not be prepared (28P01)')
      assert.equal(
        shadowFailureMessage(new Error(`connect ${SECRET}`)),
        'the shadow database could not be prepared (no error code)'
      )
    })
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
    // Each CREATE ROLE sits inside its own role's guard, and there is no other.
    assert.equal((sql.match(/CREATE ROLE\b/gi) ?? []).length, 3)
    for (const role of ['anon', 'authenticated', 'service_role']) {
      assert.match(
        sql,
        new RegExp(
          `IF NOT EXISTS \\(SELECT 1 FROM pg_roles WHERE rolname = '${role}'\\) THEN\\s*CREATE ROLE ${role}\\b`
        ),
        `${role} is created only inside its own guard`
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
/** The database a URL names, decoded, as pg sees it. */
const databaseName = (url) => decodeURIComponent(new URL(url).pathname.slice(1))
/** A Postgres identifier, quoted with embedded quotes doubled. */
const quoted = (name) => `"${name.replaceAll('"', '""')}"`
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
          await client.query(
            `DROP DATABASE IF EXISTS ${quoted(databaseName(target.href))}`
          )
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

    test('refuses to replace an auth.jwt() that is not the stub, and leaves it untouched', async () => {
      const { default: pg } = await import('pg')
      const target = new URL(liveUrl)
      target.pathname = `/${target.pathname.slice(1)}_real_${process.pid}`
      const admin = new URL(liveUrl)
      admin.pathname = '/postgres'
      const sql = async (url, text) => {
        const client = new pg.Client({ connectionString: url })
        await client.connect()
        try {
          return await client.query(text)
        } finally {
          await client.end()
        }
      }
      const name = quoted(databaseName(target.href))
      await sql(admin.href, `DROP DATABASE IF EXISTS ${name}`)
      await sql(admin.href, `CREATE DATABASE ${name}`)
      try {
        await sql(
          target.href,
          'CREATE SCHEMA auth; CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT \'{"real":true}\'::jsonb $$'
        )
        await assert.rejects(
          () => prepareShadowDatabase(target.href, {}),
          /auth\.jwt\(\) exists and is not the shadow stub/
        )
        const { rows } = await sql(target.href, "SELECT auth.jwt() ->> 'real' AS real")
        assert.equal(rows[0].real, 'true', 'the real function is unchanged')
      } finally {
        await sql(admin.href, `DROP DATABASE IF EXISTS ${name}`)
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
      assert.equal(result.status, 1, result.stderr)
      assert.match(
        result.stderr,
        /^db:shadow:prepare: Refusing .*the database name must contain "shadow"/m
      )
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
