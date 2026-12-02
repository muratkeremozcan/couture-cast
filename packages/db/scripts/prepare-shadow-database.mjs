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
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parse as parseEnvFile } from 'dotenv'
import pg from 'pg'
// pg's own connection-string parser: query options such as `host`, `port` or `password` override
// the URL's authority there, so the target is checked the way pg will dial it.
import { parse as parseConnectionString } from 'pg-connection-string'

export const SUPABASE_LOCAL_DB_PORT = '54322'
/** PostgreSQL truncates identifiers past this many bytes, which could drop `shadow`. */
export const MAX_DATABASE_NAME_BYTES = 63

/** A refusal this script makes on purpose; its message is safe to print. */
export class ShadowGuardError extends Error {
  constructor(message) {
    super(message)
    this.name = 'ShadowGuardError'
  }
}

const packageDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
/** Where the Prisma CLI reads DATABASE_URL from when the environment has none. */
export const PRISMA_ENV_FILES = [
  path.join(packageDirectory, '.env'),
  path.join(packageDirectory, 'prisma', '.env'),
]

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1', '[::1]'])
const normalizedHost = (host) => (LOOPBACK.has(host) ? 'loopback' : host)
const databaseOf = (url) => decodeURIComponent(url.pathname.replace(/^\/+|\/+$/g, ''))

function parsePostgresUrl(value, label) {
  if (typeof value !== 'string' || value.trim() === '')
    throw new ShadowGuardError(`${label} is required`)
  let url
  try {
    url = new URL(value.trim())
  } catch {
    throw new ShadowGuardError(`${label} is not a URL`)
  }
  if (!['postgres:', 'postgresql:'].includes(url.protocol))
    throw new ShadowGuardError(`${label} must be a postgres URL, got ${url.protocol}`)
  return url
}

/**
 * Where pg would connect for `url`: the parsed connection string, with what it leaves empty
 * filled from the PG* variables and pg's defaults, as pg fills it.
 */
function effectiveTarget(url, env) {
  const parsed = parseConnectionString(url.href)
  const user = parsed.user || env.PGUSER || env.USER || ''
  return {
    parsed,
    host: parsed.host || env.PGHOST || 'localhost',
    port: String(parsed.port || env.PGPORT || 5432),
    database: parsed.database || env.PGDATABASE || user,
    user,
  }
}

/** `host:port/database` of a resolved config: the only description messages ever print. */
export function shadowDestinationLabel(config) {
  return `${config.host}:${config.port}/${config.database}`
}

/**
 * The pg client config for the shadow database: host, port and database exactly as the URL's
 * authority names them, user and password as pg resolves them, and pg's TLS options. Throws
 * when a query option or a PG* default would make pg dial anything else, or when the target is
 * a socket path. Both connections the script opens use this config (the admin one with the
 * database swapped for `postgres`), so the checked target is the one connected to.
 */
export function resolveShadowConnection(shadowUrl, env = process.env) {
  const url = parsePostgresUrl(shadowUrl, 'SHADOW_DATABASE_URL')
  const checked = {
    host: url.hostname,
    port: url.port || '5432',
    database: databaseOf(url),
  }
  if (!checked.host) throw new ShadowGuardError('SHADOW_DATABASE_URL must name its host')
  // pg reads a port of 0 as unset and dials PGPORT or 5432 instead of the checked one.
  if (
    !/^\d+$/.test(checked.port) ||
    Number(checked.port) < 1 ||
    Number(checked.port) > 65535
  )
    throw new ShadowGuardError(
      `Refusing ${shadowDestinationLabel(checked)}: the port must be 1 to 65535`
    )
  const effective = effectiveTarget(url, env)
  const label = shadowDestinationLabel(checked)
  if (effective.host.startsWith('/'))
    throw new ShadowGuardError(
      `Refusing ${label}: a socket path is not a checked network target`
    )
  if (
    normalizedHost(effective.host.replace(/^\[|\]$/g, '')) !==
      normalizedHost(checked.host.replace(/^\[|\]$/g, '')) ||
    effective.port !== checked.port ||
    effective.database !== checked.database
  )
    throw new ShadowGuardError(
      `Refusing ${label}: connection options would connect pg to a different host, port or database`
    )
  const config = {
    host: effective.host,
    port: Number(effective.port),
    database: effective.database,
    user: effective.user,
  }
  const password = effective.parsed.password || env.PGPASSWORD
  if (password) config.password = password
  if (effective.parsed.ssl !== undefined) config.ssl = effective.parsed.ssl
  return config
}

/**
 * Throws unless `shadowUrl` names a database that may hold the auth.jwt() stub: not the one
 * DATABASE_URL names (user, password, query and localhost/127.0.0.1 spelling ignored), not on
 * the local Supabase port, and named as a shadow. Returns the validated pg client config.
 * Messages carry only host, port and database.
 */
export function assertShadowTarget(
  shadowUrl,
  env = process.env,
  envFiles = PRISMA_ENV_FILES
) {
  const config = resolveShadowConnection(shadowUrl, env)
  const label = shadowDestinationLabel(config)
  if (String(config.port) === SUPABASE_LOCAL_DB_PORT)
    throw new ShadowGuardError(
      `Refusing ${label}: port ${SUPABASE_LOCAL_DB_PORT} is the local Supabase database, which tests and the app read`
    )
  if (Buffer.byteLength(config.database, 'utf8') > MAX_DATABASE_NAME_BYTES)
    throw new ShadowGuardError(
      `Refusing ${label}: the database name is over ${MAX_DATABASE_NAME_BYTES} bytes, and PostgreSQL would truncate it`
    )
  if (!/shadow/i.test(config.database))
    throw new ShadowGuardError(
      `Refusing ${label}: the database name must contain "shadow", so a stub auth.jwt() never lands in a database anything reads`
    )
  const mainUrl = databaseUrlFor(env, envFiles)
  if (mainUrl !== undefined) {
    // An unreadable DATABASE_URL cannot be told apart from the shadow, so it refuses.
    const main = parsePostgresUrl(mainUrl, 'DATABASE_URL')
    const effective = effectiveTarget(main, env)
    const hosts = new Set(
      [main.hostname || 'localhost', effective.host].map(normalizedHost)
    )
    // The authority's port (Prisma's 5432 when absent) and the one pg would dial.
    const ports = new Set([main.port || '5432', effective.port])
    const databases = new Set([databaseOf(main), effective.database])
    if (
      hosts.has(normalizedHost(config.host)) &&
      ports.has(String(config.port)) &&
      databases.has(config.database)
    )
      throw new ShadowGuardError(
        `Refusing ${label}: it is the database DATABASE_URL names; the shadow must be its own database`
      )
  }
  return config
}

/**
 * DATABASE_URL as the Prisma CLI would see it: the environment's, else the first one a Prisma
 * .env file of this package sets, else undefined.
 */
function databaseUrlFor(env, envFiles) {
  if (env.DATABASE_URL !== undefined && env.DATABASE_URL !== '') return env.DATABASE_URL
  for (const file of envFiles) {
    if (!fs.existsSync(file)) continue
    const value = parseEnvFile(fs.readFileSync(file)).DATABASE_URL
    if (value) return value
  }
  return undefined
}

/** Marks the stub this script owns, so it never replaces an auth.jwt() someone else made. */
export const SHADOW_STUB_MARKER = 'couture-cast shadow stub (db:shadow:prepare)'

/**
 * Idempotent setup: the roles only when missing (cluster-wide, so a local Supabase server
 * already has them), the auth schema, the stub and its usage grant. An auth.jwt() that does
 * not carry SHADOW_STUB_MARKER is someone else's (Supabase's real one, for one), and the setup
 * raises instead of replacing it.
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
DO $guard$
BEGIN
  IF to_regprocedure('auth.jwt()') IS NOT NULL
    AND coalesce(obj_description(to_regprocedure('auth.jwt()'), 'pg_proc'), '')
      <> '${SHADOW_STUB_MARKER}' THEN
    RAISE EXCEPTION 'auth.jwt() exists and is not the shadow stub; refusing to replace it';
  END IF;
END
$guard$;
CREATE OR REPLACE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $fn$
  SELECT coalesce(
    nullif(current_setting('request.jwt.claim', true), ''),
    nullif(current_setting('request.jwt.claims', true), ''),
    '{}'
  )::jsonb
$fn$;
COMMENT ON FUNCTION auth.jwt() IS '${SHADOW_STUB_MARKER}';
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
`

async function ensureDatabase(config) {
  const client = new pg.Client({ ...config, database: 'postgres' })
  await client.connect()
  try {
    const { rowCount } = await client.query(
      'SELECT 1 FROM pg_database WHERE datname = $1',
      [config.database]
    )
    if (rowCount === 0) {
      await client.query(`CREATE DATABASE "${config.database.replaceAll('"', '""')}"`)
      return true
    }
    return false
  } finally {
    await client.end()
  }
}

/**
 * What a failure prints: a refusal's own message, the stub guard's fixed reason, or only the
 * error code of anything else. A driver message can echo connection details, so it never prints.
 */
export function shadowFailureMessage(error) {
  if (error instanceof ShadowGuardError) return error.message
  if (error?.code === 'P0001')
    return 'auth.jwt() exists and is not the shadow stub; refusing to replace it'
  return `the shadow database could not be prepared (${error?.code ?? 'no error code'})`
}

export async function prepareShadowDatabase(shadowUrl, env = process.env) {
  const config = assertShadowTarget(shadowUrl, env)
  const created = await ensureDatabase(config)
  const client = new pg.Client(config)
  await client.connect()
  try {
    await client.query(SHADOW_SETUP_SQL)
  } finally {
    await client.end()
  }
  console.log(
    `Shadow database ${shadowDestinationLabel(config)} ${created ? 'created and ' : ''}prepared: auth.jwt() stub and roles in place.`
  )
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href
) {
  prepareShadowDatabase(process.env.SHADOW_DATABASE_URL).catch((error) => {
    console.error(`db:shadow:prepare: ${shadowFailureMessage(error)}`)
    process.exitCode = 1
  })
}
