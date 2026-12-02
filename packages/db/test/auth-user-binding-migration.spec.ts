// Learning path Step 104: Email signup and database identity safety.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-104-email-signup-and-database-identity-safety
// Story 8.1 AC5 test owner: the migration that binds `User` rows to Auth identities.
//
// 8.1-MIG-01 applies every earlier migration on the stub-auth database CI uses (no
// `auth.users`), seeds rows, then applies the 8.1 migration: the backfill guard skips and every
// row survives unlinked. 8.1-MIG-02 does the same on a database that carries a minimal
// `auth.users`, the shape hosted Supabase has: only a one-to-one match between a confirmed Auth
// user and a row, by lowercased address, is linked. Plan:
// _bmad-output/test-artifacts/test-design/cc81-email-signup-identity-safety-test-design.md
import { randomUUID } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const directory = resolve(__dirname, '../prisma/migrations')
const source =
  process.env.RLS_TEST_DATABASE_URL ??
  process.env.INTEGRATION_TEST_DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:54322/postgres'

const canReach = async () => {
  const probe = new Client({ connectionString: source, connectionTimeoutMillis: 2000 })
  try {
    await probe.connect()
    return true
  } catch {
    return false
  } finally {
    await probe.end().catch(() => undefined)
  }
}

const reachable = await canReach()
// A laptop with no database skips this suite, and CI with no database is a failed run.
const automated = process.env.CI === 'true' || process.env.CI === '1'

/** The 8.1 migration is the first one that adds `auth_user_id` to `User`. */
async function migrationOrder() {
  const all = (await readdir(directory, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
  for (const [index, migration] of all.entries()) {
    const sql = await readFile(resolve(directory, migration, 'migration.sql'), 'utf8')
    if (/ADD COLUMN\s+"auth_user_id"/i.test(sql)) return { all, index }
  }
  throw new Error(
    'No migration adds "auth_user_id" to "User"; the Story 8.1 migration is missing.'
  )
}

const STUB_AUTH = `
  CREATE SCHEMA auth;
  CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $fn$
    SELECT coalesce(
      nullif(current_setting('request.jwt.claim', true), ''),
      nullif(current_setting('request.jwt.claims', true), '')
    )::jsonb
  $fn$;
  GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
`

/** The columns of Supabase's `auth.users` the backfill may read. */
const MINIMAL_AUTH_USERS = `
  CREATE TABLE auth.users (
    id uuid PRIMARY KEY,
    email varchar(255),
    email_confirmed_at timestamptz,
    deleted_at timestamptz,
    is_anonymous boolean NOT NULL DEFAULT false
  );
`

type Database = { name: string; db: Client }

const admin = new Client({ connectionString: source })
const created: Database[] = []

async function prepare(withAuthUsers: boolean) {
  const name = `tea_cc81_${randomUUID().replaceAll('-', '')}`
  const target = new URL(source)
  target.pathname = `/${name}`
  await admin.query(`CREATE DATABASE "${name}" TEMPLATE template0`)
  const db = new Client({ connectionString: target.toString() })
  await db.connect()
  created.push({ name, db })
  await db.query(STUB_AUTH)
  if (withAuthUsers) await db.query(MINIMAL_AUTH_USERS)
  const { all, index } = await migrationOrder()
  for (const migration of all.slice(0, index))
    await db.query(await readFile(resolve(directory, migration, 'migration.sql'), 'utf8'))
  return {
    db,
    apply: async () =>
      db.query(await readFile(resolve(directory, all[index]!, 'migration.sql'), 'utf8')),
  }
}

async function member(db: Client, id: string, email: string) {
  await db.query('INSERT INTO "User" (id, email, updated_at) VALUES ($1, $2, now())', [
    id,
    email,
  ])
}

async function authUser(
  db: Client,
  email: string,
  options: { confirmed?: boolean; deleted?: boolean; anonymous?: boolean } = {}
) {
  const id = randomUUID()
  await db.query(
    `INSERT INTO auth.users (id, email, email_confirmed_at, deleted_at, is_anonymous)
     VALUES ($1, $2, $3, $4, $5)`,
    [
      id,
      email,
      options.confirmed === false ? null : new Date('2026-11-01T00:00:00Z'),
      options.deleted ? new Date('2026-11-02T00:00:00Z') : null,
      options.anonymous ?? false,
    ]
  )
  return id
}

async function links(db: Client) {
  const rows = await db.query<{ id: string; auth_user_id: string | null }>(
    'SELECT id, auth_user_id FROM "User" ORDER BY id'
  )
  return Object.fromEntries(rows.rows.map((row) => [row.id, row.auth_user_id]))
}

describe.runIf(reachable || automated)('Story 8.1 auth user binding migration', () => {
  beforeAll(async () => {
    if (!reachable)
      throw new Error(
        'CI is set and the test database is unreachable, so the 8.1 migration would go unproven.'
      )
    await admin.connect()
  })

  afterAll(async () => {
    if (!reachable) return
    for (const { name, db } of created) {
      await db.end().catch(() => undefined)
      await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`)
    }
    await admin.end().catch(() => undefined)
  })

  it('8.1-MIG-01: applies on the stub-auth database, keeps every row and links none', async () => {
    const { db, apply } = await prepare(false)
    await member(db, 'legacy-a', 'legacy.a@synthetic.test')
    await member(db, 'legacy-b', 'Legacy.B@Synthetic.Test')

    await apply()

    expect(await links(db)).toEqual({ 'legacy-a': null, 'legacy-b': null })
  }, 120_000)

  it('8.1-MIG-02: links only one-to-one confirmed matches by lowercased address', async () => {
    const { db, apply } = await prepare(true)
    await member(db, 'exact', 'exact@synthetic.test')
    const exact = await authUser(db, 'exact@synthetic.test')
    await member(db, 'mixed-case', 'Mixed.Case@Synthetic.Test')
    const mixed = await authUser(db, 'mixed.case@synthetic.test')
    await member(db, 'unconfirmed', 'unconfirmed@synthetic.test')
    await authUser(db, 'unconfirmed@synthetic.test', { confirmed: false })
    await member(db, 'deleted', 'deleted@synthetic.test')
    await authUser(db, 'deleted@synthetic.test', { deleted: true })
    await member(db, 'anonymous', 'anonymous@synthetic.test')
    await authUser(db, 'anonymous@synthetic.test', { anonymous: true })
    // Two rows for one address in different case: neither row is provably the owner's.
    await member(db, 'dup-row-1', 'dup.row@synthetic.test')
    await member(db, 'dup-row-2', 'DUP.ROW@synthetic.test')
    await authUser(db, 'dup.row@synthetic.test')
    // Two Auth users for one address: no single identity owns the row.
    await member(db, 'dup-auth', 'dup.auth@synthetic.test')
    await authUser(db, 'dup.auth@synthetic.test')
    await authUser(db, 'DUP.AUTH@synthetic.test')
    await member(db, 'no-auth', 'no.auth@synthetic.test')

    await apply()

    expect(await links(db)).toEqual({
      anonymous: null,
      deleted: null,
      'dup-auth': null,
      'dup-row-1': null,
      'dup-row-2': null,
      exact,
      'mixed-case': mixed,
      'no-auth': null,
      unconfirmed: null,
    })
  }, 120_000)

  it('8.1-MIG-03: one Auth identity binds at most one row', async () => {
    const { db, apply } = await prepare(false)
    await apply()
    const identity = randomUUID()
    await db.query(
      'INSERT INTO "User" (id, email, auth_user_id, updated_at) VALUES ($1, $2, $3, now())',
      ['first', 'first@synthetic.test', identity]
    )
    await expect(
      db.query(
        'INSERT INTO "User" (id, email, auth_user_id, updated_at) VALUES ($1, $2, $3, now())',
        ['second', 'second@synthetic.test', identity]
      )
    ).rejects.toMatchObject({ code: '23505' })
    // Nullable: any number of rows may still be unlinked.
    await member(db, 'unlinked-1', 'unlinked.1@synthetic.test')
    await member(db, 'unlinked-2', 'unlinked.2@synthetic.test')
  }, 120_000)
})
