// Learning path Step 109: Test data hygiene (the repository sweep).
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-109-test-data-hygiene
//
// Story 8.6 AC2 against real PostgreSQL. The sweep runs on a database of its own: it deletes
// EVERY namespace account in the database it is given, and the shared integration database
// holds other files' accounts while they run. Each case starts from an empty database and
// arranges its own accounts, so any one of them can run alone.
//
// The database carries minimal stand-ins for what local Supabase adds: `auth.users` and
// `storage.objects`. The storage double removes from that table, as Supabase Storage does,
// so the sweep's own check against `storage.objects` sees the removal.
import { randomUUID } from 'node:crypto'
import { PrismaClient } from '@prisma/client'
import { Client } from 'pg'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import {
  buildLookbookPostCreateInput,
  createLookbookPost,
  createTeenUser,
  createUser,
  persistUser,
} from '@couture/testing'
import {
  COMMUNITY_BUCKET,
  WARDROBE_BUCKET,
  executeSweep,
  planSweep,
  runSweep,
} from '../../../scripts/lib/synthetic-account-sweep.mjs'
import { isolatedCommunityDatabase } from './helpers/isolated-community-database.js'
import { createSchemaGate } from './helpers/schema-gate.js'
import { commentRow } from './helpers/community-comments-context.js'
import {
  insertLink,
  seedOffer,
  seedPartner,
} from './helpers/community-sponsorship-fixtures.js'

const database = isolatedCommunityDatabase()
const prisma = new PrismaClient({ datasources: { db: { url: database.url } } })
const sql = new Client({ connectionString: database.url })
// Supabase Storage deletes on its own connection and commits at once, outside any
// transaction the sweep holds; the double does the same.
const storageSql = new Client({ connectionString: database.url })

const TWO_HOURS_AGO = new Date(Date.now() - 2 * 60 * 60 * 1000)
// The shared gate (CC-8.7): an unreachable database fails the suite unless the run sets
// INTEGRATION_SCHEMA_OPTIONAL=true.
const schema = createSchemaGate('synthetic-account-sweep.integration')

type Member = { id: string; email: string }

/**
 * A storage double over `storage.objects`: removal deletes the rows, as Supabase Storage does.
 * The sweep lists objects from the same table, which is how it knows the database and the
 * storage are one stack.
 */
function databaseStorage() {
  const removed: Record<string, string[]> = {}
  return {
    removed,
    remove: async (bucket: string, paths: string[]) => {
      removed[bucket] = [...(removed[bucket] ?? []), ...paths].sort()
      await storageSql.query(
        'DELETE FROM storage.objects WHERE bucket_id = $1 AND name = ANY($2)',
        [bucket, paths]
      )
      return { data: paths, error: null }
    },
  }
}

/** The CLI body over this database, printing into arrays; the URL is only checked, never dialled. */
async function cli(argv: string[], storage = databaseStorage()) {
  const out: string[] = []
  const err: string[] = []
  const code = await runSweep({
    argv,
    env: {
      DATABASE_URL: 'postgresql://postgres:postgres@127.0.0.1:5432/postgres',
      SUPABASE_URL: 'http://127.0.0.1:54321',
      SUPABASE_SERVICE_ROLE_KEY: 'service-role-key-for-tests',
    },
    connect: () =>
      Promise.resolve({
        query: (text: string, values?: unknown[]) => sql.query(text, values),
        end: () => Promise.resolve(),
      }),
    createStorage: () => storage,
    log: (line) => out.push(line),
    error: (line) => err.push(line),
  })
  return { code, out, err, storage }
}

async function sweep(options: { includeRecent?: boolean } = {}) {
  const storage = databaseStorage()
  const plan = await planSweep({ db: sql, ...options })
  const result = await executeSweep({ db: sql, storage, plan })
  return { plan, result, removed: storage.removed }
}

async function member(
  email: string,
  { recent = false, teen = false } = {}
): Promise<Member> {
  const user = await persistUser(
    prisma,
    teen ? createTeenUser({ email }) : createUser({ email })
  )
  if (!recent)
    await prisma.user.update({
      where: { id: user.id },
      data: { created_at: TWO_HOURS_AGO },
    })
  return { id: user.id, email: user.email }
}

const label = () => randomUUID().slice(0, 8)

async function object(bucket: string, name: string): Promise<string> {
  await sql.query('INSERT INTO storage.objects (bucket_id, name) VALUES ($1, $2)', [
    bucket,
    name,
  ])
  return name
}

async function objectNames(bucket: string): Promise<string[]> {
  const { rows } = await sql.query<{ name: string }>(
    'SELECT name FROM storage.objects WHERE bucket_id = $1 ORDER BY name',
    [bucket]
  )
  return rows.map((row) => row.name)
}

async function garment(userId: string, overrides: { uploadExpiresAt?: Date } = {}) {
  const row = await prisma.garmentItem.create({
    data: {
      user_id: userId,
      object_path: `wardrobe/${userId}/${randomUUID()}.jpg`,
      category: 'outerwear',
      material: 'denim',
      comfort_range: 'cold',
      upload_status: overrides.uploadExpiresAt ? 'pending_upload' : 'ready',
      upload_expires_at: overrides.uploadExpiresAt ?? null,
      retention_status: 'active',
    },
  })
  await object(WARDROBE_BUCKET, row.object_path!)
  return row
}

async function post(
  userId: string,
  status: 'published' | 'draft',
  overrides: { imageObjectPath?: string } = {}
) {
  const fixture = createLookbookPost(
    status === 'published'
      ? { userId, status, publishedAt: new Date(), altTextConfirmedAt: new Date() }
      : {
          userId,
          status,
          publishedAt: null,
          altTextConfirmedAt: null,
          submittedAt: null,
          moderationEngineVersion: null,
        }
  )
  if (overrides.imageObjectPath) fixture.imageObjectPath = overrides.imageObjectPath
  const row = await prisma.lookbookPost.create({
    data: buildLookbookPostCreateInput(fixture),
  })
  if (!overrides.imageObjectPath) await object(COMMUNITY_BUCKET, row.image_object_path!)
  return row
}

async function authUser(email: string, createdAt: Date) {
  await sql.query(
    'INSERT INTO auth.users (id, email, created_at) VALUES ($1::uuid, $2, $3)',
    [randomUUID(), email, createdAt]
  )
}

async function authEmails(): Promise<string[]> {
  const { rows } = await sql.query<{ email: string }>(
    'SELECT email FROM auth.users ORDER BY email'
  )
  return rows.map((row) => row.email)
}

async function userIds(): Promise<string[]> {
  return (await prisma.user.findMany({ select: { id: true } }))
    .map((row) => row.id)
    .sort()
}

describe('Story 8.6 AC2: the synthetic account sweep against real PostgreSQL', () => {
  beforeAll(async () => {
    await schema.probeWith('PostgreSQL reachable', async () => {
      if (!(await database.reachable()))
        throw new Error('connection refused or timed out')
    })
    if (!schema.ready) return
    await database.migrate()
    await sql.connect()
    await storageSql.connect()
    await sql.query(`
      CREATE TABLE auth.users (
        id uuid PRIMARY KEY,
        email text,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE SCHEMA storage;
      CREATE TABLE storage.objects (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        bucket_id text NOT NULL,
        name text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (bucket_id, name)
      )`)
  }, 120_000)

  beforeEach(async (context) => {
    if (!schema.check(context)) return
    // A database of its own, emptied for each case: the "User" truncate cascades to every
    // row an account owns. AuditLog refuses a TRUNCATE by trigger, so triggers stand down for
    // this one statement, which only this throwaway database ever sees.
    await sql.query(`
      BEGIN;
      SET LOCAL session_replication_role = replica;
      TRUNCATE "User", auth.users, storage.objects CASCADE;
      COMMIT;`)
  })

  afterAll(async () => {
    await prisma.$disconnect()
    if (schema.ready) await Promise.all([sql.end(), storageSql.end()])
    await database.drop()
  })

  it('plans only the namespace accounts outside the grace window and writes nothing', async () => {
    const run = label()
    const seed = await member(`seed-${run}@example.com`)
    const a = await member(`sweep-a-${run}@synthetic.test`)
    const b = await member(`SWEEP-B-${run}@Synthetic.Test`)
    const young = await member(`sweep-young-${run}@synthetic.test`, { recent: true })
    await garment(a.id)
    await authUser(a.email, TWO_HOURS_AGO)

    const storage = databaseStorage()
    const plan = await planSweep({ db: sql })

    expect([...plan.accounts].sort()).toEqual([a.id, b.id].sort())
    expect(plan.recentAccounts).toEqual([young.id])
    expect(storage.removed).toEqual({})
    expect(await userIds()).toEqual([seed.id, a.id, b.id, young.id].sort())
    expect(await objectNames(WARDROBE_BUCKET)).toHaveLength(1)
    expect(await authEmails()).toEqual([a.email])
  })

  it('deletes namespace accounts with their rows, objects and Auth users, and nothing else', async () => {
    const run = label()
    const seed = await member(`seed-${run}@example.com`)
    const seedTeen = await member(`seed-teen-${run}@example.com`, { teen: true })
    const a = await member(`sweep-a-${run}@synthetic.test`)
    const b = await member(`SWEEP-B-${run}@Synthetic.Test`)
    const young = await member(`sweep-young-${run}@synthetic.test`, { recent: true })
    const lookAlikes = [
      await member(`look-${run}@synthetic.test.example.com`),
      await member(`look-${run}@notsynthetic.test`),
      await member(`look-${run}@sub.synthetic.test`),
    ]

    const seedPost = await post(seed.id, 'published')
    const seedGarment = await garment(seed.id)
    const published = await post(a.id, 'published')
    const draft = await post(a.id, 'draft')
    await prisma.communityComment.createMany({
      data: [commentRow({ post_id: seedPost.id, user_id: a.id })],
    })
    await prisma.communityReaction.create({
      data: { user_id: a.id, post_id: seedPost.id, selection: 'love' },
    })
    await prisma.guardianConsent.create({
      data: { guardian_id: a.id, teen_id: seedTeen.id, status: 'granted' },
    })
    const aGarment = await garment(a.id)
    const bGarment = await garment(b.id)
    const youngGarment = await garment(young.id)
    await prisma.auditLog.create({
      data: { user_id: a.id, event_type: 'synthetic_sweep_fixture' },
    })
    const selfie = await object(WARDROBE_BUCKET, `wardrobe/${a.id}/palette/selfie.jpg`)
    const staged = await object(
      WARDROBE_BUCKET,
      `staging/${a.id}/garment/${randomUUID()}.jpg`
    )
    const held = await object(WARDROBE_BUCKET, `held/${b.id}/garment.jpg`)
    const neighbour = await object(
      WARDROBE_BUCKET,
      `wardrobe/${a.id}x/not-a-member-folder.jpg`
    )

    await authUser(a.email, TWO_HOURS_AGO)
    await authUser(b.email, TWO_HOURS_AGO)
    await authUser(young.email, new Date())
    await authUser(`orphan-${run}@synthetic.test`, TWO_HOURS_AGO)
    await authUser(seed.email, TWO_HOURS_AGO)
    await authUser(lookAlikes[0]!.email, TWO_HOURS_AGO)

    const { result, removed } = await sweep()

    expect(await userIds()).toEqual(
      [seed.id, seedTeen.id, young.id, ...lookAlikes.map((row) => row.id)].sort()
    )
    expect(result.deleted.User).toBe(2)
    expect(await prisma.lookbookPost.count({ where: { user_id: a.id } })).toBe(0)
    expect(await prisma.communityComment.count({ where: { user_id: a.id } })).toBe(0)
    expect(await prisma.communityReaction.count({ where: { user_id: a.id } })).toBe(0)
    expect(await prisma.guardianConsent.count({ where: { guardian_id: a.id } })).toBe(0)
    expect(await prisma.auditLog.count({ where: { user_id: a.id } })).toBe(0)

    expect(
      await prisma.lookbookPost.findUniqueOrThrow({ where: { id: seedPost.id } })
    ).toMatchObject({
      user_id: seed.id,
      status: 'published',
      image_object_path: seedPost.image_object_path,
    })
    expect(await prisma.garmentItem.count({ where: { id: seedGarment.id } })).toBe(1)

    expect(removed[WARDROBE_BUCKET]).toEqual(
      [aGarment.object_path!, bGarment.object_path!, selfie, staged, held].sort()
    )
    expect(removed[COMMUNITY_BUCKET]).toEqual(
      [published.image_object_path!, draft.image_object_path!].sort()
    )
    expect(await objectNames(WARDROBE_BUCKET)).toEqual(
      [seedGarment.object_path!, youngGarment.object_path!, neighbour].sort()
    )
    expect(await objectNames(COMMUNITY_BUCKET)).toEqual([seedPost.image_object_path])

    expect(result.authDeleted).toBe(3)
    expect(await authEmails()).toEqual(
      [young.email, seed.email, lookAlikes[0]!.email].sort()
    )

    // A second run finds nothing.
    const again = await sweep()
    expect(again.plan.accounts).toEqual([])
    expect(again.plan.authUsers).toBe(0)
    expect(again.result.deleted.User ?? 0).toBe(0)
    expect(again.removed).toEqual({})
  })

  it('takes a recent account with --include-recent, and still never a seed', async () => {
    const run = label()
    const seed = await member(`seed-${run}@example.com`)
    const young = await member(`sweep-young-${run}@synthetic.test`, { recent: true })
    await authUser(young.email, new Date())
    await authUser(seed.email, new Date())

    const { plan } = await sweep({ includeRecent: true })

    expect(plan.accounts).toEqual([young.id])
    expect(await userIds()).toEqual([seed.id])
    expect(await authEmails()).toEqual([seed.email])
  })

  // Review High 1: a post published through screening has a screening_passed event naming
  // its image. The image goes, the event stays with its pointer cleared, and a path another
  // surviving post still names stays.
  it('removes a screened post image, keeps its history without the path, and keeps a shared path', async () => {
    const run = label()
    const seed = await member(`seed-${run}@example.com`)
    const a = await member(`sweep-a-${run}@synthetic.test`)
    const screened = await post(a.id, 'published')
    const event = await prisma.moderationEvent.create({
      data: {
        post_id: screened.id,
        origin_post_id: screened.id,
        action: 'screening_passed',
        image_object_path: screened.image_object_path,
      },
    })
    const seedPost = await post(seed.id, 'published')
    const sharing = await post(a.id, 'published', {
      imageObjectPath: seedPost.image_object_path!,
    })

    const { removed } = await sweep()

    expect(
      await prisma.lookbookPost.count({
        where: { id: { in: [screened.id, sharing.id] } },
      })
    ).toBe(0)
    expect(removed[COMMUNITY_BUCKET]).toEqual([screened.image_object_path])
    expect(await objectNames(COMMUNITY_BUCKET)).toEqual([seedPost.image_object_path])
    expect(
      await prisma.moderationEvent.findUniqueOrThrow({ where: { id: event.id } })
    ).toMatchObject({ action: 'screening_passed', image_object_path: null })
  })

  it('prints a dry run through the CLI and writes nothing, naming no email', async () => {
    const run = label()
    const a = await member(`sweep-a-${run}@synthetic.test`)
    await garment(a.id)
    await authUser(a.email, TWO_HOURS_AGO)

    const { code, out, storage } = await cli([])

    expect(code).toBe(0)
    expect(out.join('\n')).toMatch(
      /Accounts to sweep: 1[\s\S]*Dry run: nothing was deleted/
    )
    expect(out.join('\n')).not.toContain(a.email)
    expect(storage.removed).toEqual({})
    expect(await userIds()).toEqual([a.id])
    expect(await objectNames(WARDROBE_BUCKET)).toHaveLength(1)
    expect(await authEmails()).toEqual([a.email])
  })

  // Review Medium 1: --no-storage is for a database without Storage; here it would orphan
  // every object the swept rows name.
  it('refuses --apply --no-storage on a database that has storage.objects', async () => {
    const run = label()
    const a = await member(`sweep-a-${run}@synthetic.test`)
    await garment(a.id)

    const { code, err } = await cli(['--apply', '--no-storage'])

    expect(code).toBe(1)
    expect(err.join('\n')).toMatch(/storage\.objects/)
    expect(await userIds()).toEqual([a.id])
    expect(await objectNames(WARDROBE_BUCKET)).toHaveLength(1)
  })

  // Review Medium 4: a storage client of another stack answers success and removes nothing
  // here; the sweep checks this database's storage.objects and deletes no row.
  it('deletes no row when the storage client removed nothing from this database', async () => {
    const run = label()
    const a = await member(`sweep-a-${run}@synthetic.test`)
    await garment(a.id)
    const otherStack = {
      remove: (_bucket: string, paths: string[]) =>
        Promise.resolve({ data: paths, error: null }),
    }
    const plan = await planSweep({ db: sql })

    await expect(executeSweep({ db: sql, storage: otherStack, plan })).rejects.toThrow()

    expect(await userIds()).toEqual([a.id])
    expect(await prisma.garmentItem.count({ where: { user_id: a.id } })).toBe(1)
  })

  // Review High 2: a SQL failure after the objects went rolls the rows back, and a rerun
  // finishes what is left.
  it('rolls the rows back when SQL fails after storage removal, and a rerun finishes', async () => {
    const run = label()
    const a = await member(`sweep-a-${run}@synthetic.test`)
    const owned = await garment(a.id)
    const failing = {
      query: (text: string, values?: unknown[]) =>
        /^\s*DELETE FROM\s+(public\.)?"User"/.test(text)
          ? Promise.reject(new Error('injected failure on the User delete'))
          : sql.query(text, values as unknown[]),
    }
    const storage = databaseStorage()
    const plan = await planSweep({ db: sql })

    await expect(executeSweep({ db: failing, storage, plan })).rejects.toThrow(/injected/)

    expect(await userIds()).toEqual([a.id])
    expect(await prisma.garmentItem.count({ where: { user_id: a.id } })).toBe(1)
    expect(await objectNames(WARDROBE_BUCKET)).toEqual([])
    expect(storage.removed[WARDROBE_BUCKET]).toEqual([owned.object_path])

    const again = await sweep()
    expect(again.result.deleted.User).toBe(1)
    expect(await userIds()).toEqual([])
  })

  // Review Medium 5: an account that ended a sponsorship on a post the sweep keeps is an
  // operator of durable data; the sweep leaves it and the sponsorship alone, and sweeps a
  // plain namespace account beside it as usual.
  it('skips an account that operated a sponsorship on a post it does not sweep', async () => {
    const run = label()
    const seed = await member(`seed-${run}@example.com`)
    const operator = await member(`operator-${run}@example.com`)
    const synthetic = await member(`sweep-op-${run}@synthetic.test`)
    await member(`sweep-plain-${run}@synthetic.test`)
    const seedPost = await post(seed.id, 'published')
    const partner = await seedPartner(prisma)
    const offer = await seedOffer(prisma, partner.id)
    const link = await insertLink(prisma, {
      postId: seedPost.id,
      offerId: offer.id,
      createdById: operator.id,
      startsAt: TWO_HOURS_AGO,
      ended: { at: new Date(), byId: synthetic.id, reason: 'campaign_ended' },
    })

    await sweep()

    expect(await userIds()).toEqual([seed.id, operator.id, synthetic.id].sort())
    expect(
      await prisma.communityPostSponsorship.findUniqueOrThrow({ where: { id: link } })
    ).toMatchObject({
      post_id: seedPost.id,
      created_by_id: operator.id,
      ended_by_id: synthetic.id,
    })
  })

  // Review Medium 2: an account with an upload still open could write an object after the
  // sweep removed the others; it waits for a later run.
  it('defers an account whose upload window is still open', async () => {
    const run = label()
    const open = await member(`sweep-open-${run}@synthetic.test`)
    const settled = await member(`sweep-settled-${run}@synthetic.test`)
    const pending = await garment(open.id, {
      uploadExpiresAt: new Date(Date.now() + 60 * 60 * 1000),
    })
    await garment(settled.id)

    await sweep()

    expect(await userIds()).toEqual([open.id])
    expect(await objectNames(WARDROBE_BUCKET)).toEqual([pending.object_path])
  })

  // Review High 2: what apply deletes is re-decided under lock at apply time, not taken
  // from a plan that may be stale.
  it('leaves an account that left the namespace between plan and apply', async () => {
    const run = label()
    const moved = await member(`sweep-moved-${run}@synthetic.test`)
    const stays = await member(`sweep-stays-${run}@synthetic.test`)
    const movedGarment = await garment(moved.id)
    await garment(stays.id)
    const storage = databaseStorage()
    const plan = await planSweep({ db: sql })
    expect([...plan.accounts].sort()).toEqual([moved.id, stays.id].sort())

    await prisma.user.update({
      where: { id: moved.id },
      data: { email: `moved-${run}@example.com` },
    })
    await executeSweep({ db: sql, storage, plan })

    expect(await userIds()).toEqual([moved.id])
    expect(await prisma.garmentItem.count({ where: { user_id: moved.id } })).toBe(1)
    expect(await objectNames(WARDROBE_BUCKET)).toEqual([movedGarment.object_path])
  })

  it('keeps an Auth user that gained an app account between plan and apply', async () => {
    const run = label()
    const email = `sweep-federated-${run}@synthetic.test`
    await authUser(email, TWO_HOURS_AGO)
    const storage = databaseStorage()
    const plan = await planSweep({ db: sql })
    expect(plan.authUsers).toBe(1)

    // A federated sign-up completes for that identity after the plan was made.
    await member(email, { recent: true })
    await executeSweep({ db: sql, storage, plan })

    expect(await authEmails()).toEqual([email])
  })
})
