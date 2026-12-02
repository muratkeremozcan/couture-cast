#!/usr/bin/env node
// Learning path Step 115: CI coverage gaps.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-115-ci-coverage-gaps
/**
 * Story 8.8 AC3: prepares the Prisma shadow database (`SHADOW_DATABASE_URL`, read by
 * `shadowDatabaseUrl` in prisma/schema.prisma) so `prisma migrate diff --from-migrations` and
 * `prisma migrate dev` can replay every migration.
 *
 * 20260420113000_add_guardian_shared_rls_policies creates `LANGUAGE sql` functions whose bodies
 * call `auth.jwt()`. PostgreSQL validates a sql function body when it is created, so on a plain
 * server the replay stops at P3006 (`schema "auth" does not exist`). This script creates the one
 * thing Prisma cannot: the `auth` schema with an `auth.jwt()` STUB that returns whatever
 * `request.jwt.claims` holds. It behaves nothing like Supabase's function, which is right for a
 * shadow database (it only replays migrations to compute a diff) and wrong anywhere else, so the
 * script refuses any target that is DATABASE_URL, the local Supabase port 54322, or a database
 * whose name does not contain `shadow`. The roles the migrations grant to (anon, authenticated,
 * service_role) are created only when the server lacks them. Every statement is idempotent;
 * Prisma's own reset of the shadow drops only the schemas the migrations own, so `auth` stays.
 *
 *   SHADOW_DATABASE_URL=postgresql://.../cc_shadow npm run db:shadow:prepare -w @couture/db
 *
 * The database itself is created when missing, through the server's `postgres` database.
 */
import fs from 'node:fs'
import { pathToFileURL } from 'node:url'
import pg from 'pg'

export const SUPABASE_LOCAL_DB_PORT = '54322'

/** A URL with its password masked, for messages. */
function redacted(url) {
  const copy = new URL(url.href)
  if (copy.password) copy.password = '***'
  return copy.href
}

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1', '[::1]'])
const normalizedHost = (hostname) => (LOOPBACK.has(hostname) ? 'loopback' : hostname)

/** Host, port and database: what makes two URLs the same database. */
function identity(url) {
  return [
    normalizedHost(url.hostname),
    url.port || '5432',
    decodeURIComponent(url.pathname.replace(/^\/+|\/+$/g, '')),
  ].join('|')
}

function parsePostgresUrl(value, label) {
  if (typeof value !== 'string' || value.trim() === '')
    throw new Error(`${label} is required`)
  let url
  try {
    url = new URL(value.trim())
  } catch {
    throw new Error(`${label} is not a URL`)
  }
  if (!['postgres:', 'postgresql:'].includes(url.protocol))
    throw new Error(`${label} must be a postgres URL, got ${url.protocol}`)
  return url
}

/**
 * Throws unless `shadowUrl` names a database that may hold the auth.jwt() stub: not the one
 * DATABASE_URL names (user, password, query and localhost/127.0.0.1 spelling ignored), not on
 * the local Supabase port, and named as a shadow. Messages never carry a password.
 */
export function assertShadowTarget(shadowUrl, env = process.env) {
  const target = parsePostgresUrl(shadowUrl, 'SHADOW_DATABASE_URL')
  const database = decodeURIComponent(target.pathname.replace(/^\/+|\/+$/g, ''))
  if (target.port === SUPABASE_LOCAL_DB_PORT)
    throw new Error(
      `Refusing ${redacted(target)}: port ${SUPABASE_LOCAL_DB_PORT} is the local Supabase database, which tests and the app read`
    )
  if (!/shadow/i.test(database))
    throw new Error(
      `Refusing ${redacted(target)}: the database name must contain "shadow", so a stub auth.jwt() never lands in a database anything reads`
    )
  if (env.DATABASE_URL) {
    let main
    try {
      main = parsePostgresUrl(env.DATABASE_URL, 'DATABASE_URL')
    } catch {
      main = null
    }
    if (main && identity(main) === identity(target))
      throw new Error(
        `Refusing ${redacted(target)}: it is the database DATABASE_URL names; the shadow must be its own database`
      )
  }
  return target
}

/**
 * Idempotent setup: the roles only when missing (cluster-wide, so a local Supabase server
 * already has them), the auth schema, the stub and its usage grant.
 */
export const SHADOW_SETUP_SQL = `
DO $roles$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    CREATE ROLE service_role NOLOGIN BYPASSRLS;
  END IF;
END
$roles$;
CREATE SCHEMA IF NOT EXISTS auth;
CREATE OR REPLACE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $fn$
  SELECT coalesce(
    nullif(current_setting('request.jwt.claim', true), ''),
    nullif(current_setting('request.jwt.claims', true), ''),
    '{}'
  )::jsonb
$fn$;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
`

async function ensureDatabase(target) {
  const admin = new URL(target.href)
  admin.pathname = '/postgres'
  const client = new pg.Client({ connectionString: admin.href })
  await client.connect()
  try {
    const name = decodeURIComponent(target.pathname.replace(/^\/+|\/+$/g, ''))
    const { rowCount } = await client.query(
      'SELECT 1 FROM pg_database WHERE datname = $1',
      [name]
    )
    if (rowCount === 0) {
      await client.query(`CREATE DATABASE "${name.replaceAll('"', '""')}"`)
      return true
    }
    return false
  } finally {
    await client.end()
  }
}

export async function prepareShadowDatabase(shadowUrl, env = process.env) {
  const target = assertShadowTarget(shadowUrl, env)
  const created = await ensureDatabase(target)
  const client = new pg.Client({ connectionString: target.href })
  await client.connect()
  try {
    await client.query(SHADOW_SETUP_SQL)
  } finally {
    await client.end()
  }
  console.log(
    `Shadow database ${redacted(target)} ${created ? 'created and ' : ''}prepared: auth.jwt() stub and roles in place.`
  )
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href
) {
  prepareShadowDatabase(process.env.SHADOW_DATABASE_URL).catch((error) => {
    console.error(`db:shadow:prepare: ${error.message}`)
    process.exitCode = 1
  })
}
