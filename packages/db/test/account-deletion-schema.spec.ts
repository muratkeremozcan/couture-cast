// Learning path Step 129: Delete my account.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-129-delete-my-account
// Story 8.17 criterion 9: the foreign keys that used to block an account from being deleted.
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { afterAll, describe, expect, it } from 'vitest'
import { Pool, type PoolClient } from 'pg'

const databaseUrl =
  process.env.RLS_TEST_DATABASE_URL ??
  process.env.DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:54322/postgres'

const adminPool = new Pool({ connectionString: databaseUrl, max: 2 })

/** Runs `work` in a transaction that is always rolled back, so the suite leaves nothing behind. */
async function rolledBack(work: (client: PoolClient) => Promise<void>) {
  const client = await adminPool.connect()
  try {
    await client.query('BEGIN')
    await work(client)
  } finally {
    await client.query('ROLLBACK')
    client.release()
  }
}

async function insertUser(client: PoolClient, label: string) {
  const id = `${label}-${randomUUID()}`
  await client.query(
    'INSERT INTO public."User" ("id", "email", "updated_at") VALUES ($1, $2, NOW())',
    [id, `${id}@synthetic.test`]
  )
  return id
}

/** The guards a direct member delete needs, members and posts, as product code takes them. */
const guard = (client: PoolClient, members: string[], posts: string[] = []) =>
  client.query('SELECT community_privacy_guards($1::text[], $2::text[], true)', [
    members,
    posts,
  ])

const insertRequest = (
  client: PoolClient,
  row: {
    userId: string | null
    authUserId?: string | null
    state?: string
    step?: string
    completed?: boolean
  }
) =>
  client.query(
    `INSERT INTO public."AccountDeletionRequest"
       ("id", "reference", "user_id", "auth_user_id", "state", "step", "next_attempt_at",
        "requested_at", "complete_by", "completed_at")
     VALUES ($1, $2, $3, $4, $5::"AccountDeletionState", $6::"AccountDeletionStep",
        NOW(), NOW(), NOW(), CASE WHEN $7::boolean THEN NOW() END)`,
    [
      randomUUID(),
      randomUUID(),
      row.userId,
      row.authUserId ?? null,
      row.state ?? 'in_progress',
      row.step ?? 'identity',
      row.completed ?? false,
    ]
  )

const migration = (name: string) =>
  readFile(new URL(`../prisma/migrations/${name}/migration.sql`, import.meta.url), 'utf8')
const REQUEST = '20261226150000_account_deletion_request'
const SWAP = '20261226150100_account_deletion_references'
const VALIDATE = '20261226150200_validate_sponsorship_references'

/** Whether each constraint the story replaced has been checked against the existing rows. */
const replacedConstraints = async (client: PoolClient) => {
  const { rows } = await client.query<{ conname: string; convalidated: boolean }>(
    `SELECT conname, convalidated FROM pg_constraint
      WHERE conrelid = 'public."CommunityPostSponsorship"'::regclass
        AND conname ~ '_(created_by_id_fkey|ended_by_id_fkey|end_state_check)$'
      ORDER BY conname`
  )
  return rows.map((row) => row.convalidated)
}

describe('account deletion schema', { concurrent: false }, () => {
  afterAll(async () => {
    await adminPool.end()
  })

  it('[8.17-DB-01] deletes a member who has audit rows and keeps those rows unchanged', () =>
    rolledBack(async (client) => {
      const userId = await insertUser(client, 'audited')
      const auditId = randomUUID()
      await client.query(
        `INSERT INTO public."AuditLog" ("id", "user_id", "event_type", "event_data", "ip_address")
         VALUES ($1, $2, 'consent_granted', '{"kept":true}'::jsonb, '203.0.113.9')`,
        [auditId, userId]
      )
      const read = () =>
        client.query('SELECT * FROM public."AuditLog" WHERE "id" = $1', [auditId])
      const before = (await read()).rows

      await guard(client, [userId])
      await client.query('DELETE FROM public."User" WHERE "id" = $1', [userId])

      expect(before).toHaveLength(1)
      expect((await read()).rows).toEqual(before)
    }))

  it('[8.17-DB-02] keeps an ended sponsorship, with its date and reason, after its staff account goes', () =>
    rolledBack(async (client) => {
      const staff = await insertUser(client, 'staff')
      const author = await insertUser(client, 'author')
      const run = randomUUID()
      await client.query(
        `INSERT INTO public."CommercePartner"
           ("id", "slug", "display_name", "allowed_host", "webhook_secret_ref", "updated_at")
         VALUES ($1, $1, 'Partner', 'partner.test', 'COMMERCE_PARTNER_TEST_WEBHOOK_SECRET', NOW())`,
        [`partner-${run}`]
      )
      await client.query(
        `INSERT INTO public."AffiliateOffer"
           ("id", "partner_id", "garment_category", "comfort_range", "locale_region", "title",
            "deep_link_template", "effective_from", "updated_at")
         VALUES ($1, $2, 'top', 'mild', 'US', 'Offer', 'https://partner.test/{clickToken}', NOW(), NOW())`,
        [`offer-${run}`, `partner-${run}`]
      )
      const postId = `post-${run}`
      await guard(client, [author], [postId])
      await client.query(
        'INSERT INTO public."LookbookPost" ("id", "user_id", "updated_at") VALUES ($1, $2, NOW())',
        [postId, author]
      )
      await client.query(
        `INSERT INTO public."CommunityPostSponsorship"
           ("id", "post_id", "offer_id", "starts_at", "created_by_id", "create_reason",
            "ended_at", "ended_by_id", "end_reason", "updated_at")
         VALUES ($1, $2, $3, NOW(), $4, 'owner_pick', NOW(), $4, 'campaign_ended', NOW())`,
        [`link-${run}`, postId, `offer-${run}`, staff]
      )

      await guard(client, [staff])
      await client.query('DELETE FROM public."User" WHERE "id" = $1', [staff])

      const { rows } = await client.query(
        `SELECT "created_by_id", "ended_by_id", "end_reason", "ended_at" IS NOT NULL AS ended
           FROM public."CommunityPostSponsorship" WHERE "id" = $1`,
        [`link-${run}`]
      )
      expect(rows).toEqual([
        {
          created_by_id: null,
          ended_by_id: null,
          end_reason: 'campaign_ended',
          ended: true,
        },
      ])
    }))

  it('[8.17-DB-03] still refuses to delete a member who owns a garment', () =>
    rolledBack(async (client) => {
      const userId = await insertUser(client, 'owner')
      await client.query(
        'INSERT INTO public."GarmentItem" ("id", "user_id", "updated_at") VALUES ($1, $2, NOW())',
        [randomUUID(), userId]
      )
      await guard(client, [userId])
      await expect(
        client.query('DELETE FROM public."User" WHERE "id" = $1', [userId])
      ).rejects.toMatchObject({ code: '23503' })
    }))

  it('[8.17-DB-04] allows one open request per member and one per sign-in identity', () =>
    rolledBack(async (client) => {
      const first = await insertUser(client, 'first')
      const second = await insertUser(client, 'second')
      await insertRequest(client, { userId: first, authUserId: 'auth-one' })
      await client.query('SAVEPOINT before_duplicate')
      await expect(insertRequest(client, { userId: first })).rejects.toMatchObject({
        code: '23505',
      })
      await client.query('ROLLBACK TO SAVEPOINT before_duplicate')
      await expect(
        insertRequest(client, { userId: second, authUserId: 'auth-one' })
      ).rejects.toMatchObject({ code: '23505' })
    }))

  it('[8.17-DB-05] refuses a finished request that still names a member or an identity', () =>
    rolledBack(async (client) => {
      const userId = await insertUser(client, 'finished')
      const done = { state: 'complete', step: 'done', completed: true }
      for (const row of [
        { ...done, userId },
        { ...done, userId: null, authUserId: 'auth-left' },
        { ...done, userId: null, completed: false },
        { userId, state: 'in_progress', step: 'done' },
      ]) {
        await client.query('SAVEPOINT before_bad_row')
        await expect(insertRequest(client, row)).rejects.toMatchObject({ code: '23514' })
        await client.query('ROLLBACK TO SAVEPOINT before_bad_row')
      }
      await insertRequest(client, { ...done, userId: null })
    }))

  it('[8.17-DB-06] gives client roles no access to the request table', async () => {
    const { rows } = await adminPool.query(
      `SELECT c.relrowsecurity AS rls,
              (SELECT count(*)::int FROM pg_policies
                WHERE schemaname = 'public' AND tablename = 'AccountDeletionRequest') AS policies,
              has_table_privilege('anon', c.oid, 'SELECT, INSERT, UPDATE, DELETE') AS anon,
              has_table_privilege('authenticated', c.oid, 'SELECT, INSERT, UPDATE, DELETE') AS member
         FROM pg_class c WHERE c.oid = 'public."AccountDeletionRequest"'::regclass`
    )
    expect(rows).toEqual([{ rls: true, policies: 0, anon: false, member: false }])
  })

  it('[8.17-DB-07] swaps the sponsorship constraints without checking rows under the exclusive lock', () =>
    rolledBack(async (client) => {
      expect(await replacedConstraints(client)).toEqual([true, true, true])
      await client.query(await migration(SWAP))
      expect(await replacedConstraints(client)).toEqual([false, false, false])
      await client.query(await migration(VALIDATE))
      expect(await replacedConstraints(client)).toEqual([true, true, true])
    }))

  it(
    '[8.17-DB-08] gives up the swap instead of queueing every reader behind a long one',
    () =>
      rolledBack(async (reader) => {
        await reader.query('SELECT 1 FROM public."CommunityPostSponsorship" LIMIT 1')
        await rolledBack(async (client) => {
          await client.query("SET LOCAL statement_timeout = '30s'")
          await expect(client.query(await migration(SWAP))).rejects.toMatchObject({
            code: '55P03',
          })
        })
      }),
    40_000
  )

  it(
    '[8.17-DB-11] gives up the new request table instead of queueing every write to User',
    () =>
      rolledBack(async (writer) => {
        await writer.query('LOCK TABLE public."User" IN ROW EXCLUSIVE MODE')
        await rolledBack(async (client) => {
          await client.query("SET LOCAL statement_timeout = '30s'")
          // The table is there already, so this copy creates it under another name.
          const copy = (await migration(REQUEST)).replaceAll(
            /AccountDeletion|RevokedAuthIdentity/g,
            'LockTest$&'
          )
          await expect(client.query(copy)).rejects.toMatchObject({ code: '55P03' })
        })
      }),
    40_000
  )

  it('[8.17-DB-09] validates while members keep reading and writing', () =>
    rolledBack(async (client) => {
      await client.query(await migration(VALIDATE))
      const { rows } = await client.query<{ mode: string }>(
        `SELECT DISTINCT mode FROM pg_locks
          WHERE pid = pg_backend_pid() AND locktype = 'relation'
            AND relation IN ('public."CommunityPostSponsorship"'::regclass, 'public."User"'::regclass)`
      )
      expect(
        rows.map((row) => row.mode).filter((mode) => mode.includes('Exclusive'))
      ).toEqual(['ShareUpdateExclusiveLock'])
    }))

  it.each([
    [
      'the worker clears the member',
      'UPDATE public."BillingEvent" SET "user_id" = NULL WHERE "user_id" = $1',
    ],
    ['the account row goes', 'DELETE FROM public."User" WHERE "id" = $1'],
  ])(
    '[8.17-DB-10] drops the Stripe references of a payment event when %s',
    (_label, sql) =>
      rolledBack(async (client) => {
        const [member, other] = [
          await insertUser(client, 'payer'),
          await insertUser(client, 'other'),
        ]
        const payload = {
          fetchToken: 'sub_1',
          stripeSubscriptionId: 'sub_1',
          productId: 'premium_monthly',
        }
        for (const userId of [member, other])
          await client.query(
            `INSERT INTO public."BillingEvent"
             ("id", "provider", "external_event_id", "event_type", "user_id", "payload", "occurred_at")
           VALUES ($1, 'stripe', $1, 'customer.subscription.created', $2, $3::jsonb, NOW())`,
            [`event-${userId}`, userId, JSON.stringify(payload)]
          )
        await guard(client, [member])
        await client.query(sql, [member])

        const read = async (userId: string) => {
          const { rows } = await client.query<{
            user_id: string | null
            payload: unknown
          }>('SELECT "user_id", "payload" FROM public."BillingEvent" WHERE "id" = $1', [
            `event-${userId}`,
          ])
          return rows
        }
        expect(await read(member)).toEqual([
          { user_id: null, payload: { productId: 'premium_monthly' } },
        ])
        expect(await read(other)).toEqual([{ user_id: other, payload }])
      })
  )
})
