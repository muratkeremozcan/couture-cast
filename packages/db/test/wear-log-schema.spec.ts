// Learning path Step 88: Wear log.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-88-wear-log
import { randomUUID } from 'node:crypto'
import { Pool, type PoolClient } from 'pg'
import { afterAll, expect, it } from 'vitest'

const pool = new Pool({ connectionString: process.env.RLS_TEST_DATABASE_URL })
const tables = ['WearLog', 'WearLogAction', 'WearLogSource'] as const
const day = '2026-11-20'

async function transaction(run: (client: PoolClient) => Promise<void>) {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await run(client)
  } finally {
    try {
      await client.query('ROLLBACK')
    } finally {
      client.release()
    }
  }
}

async function refused(client: PoolClient, read: () => Promise<unknown>, code: string) {
  await client.query('SAVEPOINT refused_wear')
  try {
    await expect(read()).rejects.toMatchObject({ code })
  } finally {
    await client.query('ROLLBACK TO SAVEPOINT refused_wear')
    await client.query('RELEASE SAVEPOINT refused_wear')
  }
}

async function seedSelection(client: PoolClient) {
  const owner = randomUUID()
  const other = randomUUID()
  const garment = randomUUID()
  const savedLook = randomUUID()
  await client.query(
    'INSERT INTO public."User" (id, email, updated_at) VALUES ($1, $2, NOW()), ($3, $4, NOW())',
    [owner, `${owner}@synthetic.test`, other, `${other}@synthetic.test`]
  )
  await client.query(
    'INSERT INTO public."GarmentItem" (id, user_id, updated_at) VALUES ($1, $2, NOW())',
    [garment, owner]
  )
  await client.query(
    `INSERT INTO public."SavedLook" (id, user_id, source, look_id, weather, composition, swaps, updated_at)
     VALUES ($1, $2, 'home_sample', 'sample-look', 'clear', '[]', '{}', NOW())`,
    [savedLook, owner]
  )
  return { owner, other, garment, savedLook }
}

afterAll(() => pool.end())

it.each(['anon', 'authenticated'] as const)(
  'denies direct wear reads to %s',
  async (role) => {
    await transaction(async (client) => {
      await client.query(`SET LOCAL ROLE ${role}`)
      for (const table of tables) {
        await refused(
          client,
          () => client.query(`SELECT 1 FROM public."${table}" LIMIT 1`),
          '42501'
        )
      }
    })
  }
)

it('enforces garment and saved-look ownership and the daily wear key', async () => {
  await transaction(async (client) => {
    const { owner, other, garment, savedLook } = await seedSelection(client)
    const wear =
      'INSERT INTO public."WearLog" (user_id, garment_id, worn_on) VALUES ($1, $2, $3)'
    const action =
      'INSERT INTO public."WearLogAction" (user_id, saved_look_id, worn_on, source_key, id) VALUES ($1, $2, $3, $4, $5)'
    await refused(client, () => client.query(wear, [other, garment, day]), '23503')
    await refused(
      client,
      () => client.query(action, [other, savedLook, day, 'saved', randomUUID()]),
      '23503'
    )
    await client.query(wear, [owner, garment, day])
    await refused(client, () => client.query(wear, [owner, garment, day]), '23505')
  })
})

it('cascades sources from their parents and removes account receipts when the member is erased', async () => {
  await transaction(async (client) => {
    const { owner, garment, savedLook } = await seedSelection(client)
    const source = 'saved'
    const addAction = () =>
      client.query(
        'INSERT INTO public."WearLogAction" (user_id, saved_look_id, worn_on, source_key, id) VALUES ($1, $2, $3, $4, $5)',
        [owner, savedLook, day, source, randomUUID()]
      )
    const count = async (table: (typeof tables)[number]) => {
      const result = await client.query<{ count: number }>(
        `SELECT count(*)::int AS count FROM public."${table}" WHERE user_id = $1`,
        [owner]
      )
      return result.rows[0]?.count
    }
    await addAction()
    await client.query(
      'INSERT INTO public."WearLog" (user_id, garment_id, worn_on) VALUES ($1, $2, $3)',
      [owner, garment, day]
    )
    await client.query(
      'INSERT INTO public."WearLogSource" (user_id, garment_id, worn_on, source_key) VALUES ($1, $2, $3, $4)',
      [owner, garment, day, source]
    )
    expect(await count('WearLogSource')).toBe(1)

    await client.query('DELETE FROM public."SavedLook" WHERE id = $1', [savedLook])
    expect(await count('WearLogAction')).toBe(0)
    expect(await count('WearLogSource')).toBe(0)
    expect(await count('WearLog')).toBe(1)

    await client.query('DELETE FROM public."GarmentItem" WHERE id = $1', [garment])
    expect(await count('WearLog')).toBe(0)
    await client.query(
      `INSERT INTO public."SavedLook" (id, user_id, source, look_id, weather, composition, swaps, updated_at)
       VALUES ($1, $2, 'home_sample', 'catalog-look', 'clear', '[]', '{}', NOW())`,
      [savedLook, owner]
    )
    await addAction()
    await client.query('DELETE FROM public."User" WHERE id = $1', [owner])
    expect(await count('WearLogAction')).toBe(0)
  })
})
