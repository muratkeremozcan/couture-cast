// Finds, deletes and checks what the run's tests own, in Auth, in storage and in the
// run's own database.
import { attemptAll } from './attempts.mjs'

const ids = (rows, ...kinds) =>
  rows.filter((row) => kinds.includes(row.kind)).map((row) => row.id)

const TABLES = { garment: 'GarmentItem', capsule: 'OutfitCapsule', post: 'LookbookPost' }

/** Rows in the run's database that are, or refer to, one of the listed resources. */
export async function ownedRows(prisma, rows) {
  const users = rows.filter((row) => row.kind === 'user').map((row) => row.id)
  const columns = await prisma.$queryRawUnsafe(`
    SELECT c.conrelid::regclass::text AS "table", a.attname::text AS "column"
    FROM pg_constraint c
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)
    WHERE c.contype = 'f' AND c.confrelid = '"User"'::regclass
    UNION
    SELECT quote_ident(table_name), column_name::text FROM information_schema.columns
    WHERE table_schema = 'public' AND column_name = 'user_id'`)
  const found = []
  const look = async (table, column, wanted) => {
    const matches = await prisma.$queryRawUnsafe(
      `SELECT DISTINCT "${column}" AS id FROM ${table} WHERE "${column}" = ANY($1::text[])`,
      wanted
    )
    for (const { id } of matches) found.push({ id, place: table.replaceAll('"', '') })
  }
  await look('"User"', 'id', users)
  // A signup could have given the address another id, or another spelling.
  const addressed = await prisma.user.findMany({
    where: { email: { in: ids(rows, 'address'), mode: 'insensitive' } },
    select: { email: true },
  })
  for (const { email } of addressed)
    found.push({ id: email.toLowerCase(), place: 'User' })
  for (const { table, column } of columns) await look(table, column, users)
  for (const [kind, table] of Object.entries(TABLES))
    await look(
      `"${table}"`,
      'id',
      rows.filter((row) => row.kind === kind).map((row) => row.id)
    )
  return found
}

/**
 * @param {{
 *   authUsers: (rows: Owned[]) => Promise<{ id: string, email: string }[]>,
 *   files: (rows: Owned[]) => Promise<{ bucket: string, id: string }[]>,
 *   databaseExists: () => Promise<boolean>,
 *   withPrisma: <T>(work: (prisma: any) => Promise<T>) => Promise<T>,
 *   removeAuthUser: (id: string) => Promise<unknown>,
 *   removeFile: (file: { bucket: string, id: string }) => Promise<unknown>,
 * }} store
 * @typedef {import('./owned.mjs').Owned} Owned
 */
export function ownership(store) {
  return {
    /**
     * Files and posts of the listed members that no upload recorded, such as a photo the app
     * uploaded for a draft. A draft holds its photo's path from the moment the app asks for it.
     * @param {import('./owned.mjs').Owned[]} rows
     */
    async findFiles(rows) {
      const posts = (await store.databaseExists())
        ? await store.withPrisma((prisma) =>
            prisma.lookbookPost.findMany({
              where: { user_id: { in: ids(rows, 'user') } },
              select: { id: true, image_object_path: true },
            })
          )
        : []
      const found = posts.flatMap((post) => [
        { kind: 'post', id: post.id },
        ...(post.image_object_path
          ? [{ kind: 'file', bucket: 'community-images', id: post.image_object_path }]
          : []),
      ])
      const files = await store.files([...rows, ...found])
      return [...found, ...files.map((file) => ({ kind: 'file', ...file }))]
    },
    /**
     * Deletes the Auth users and stored files that are left. Each is tried on its own.
     * @param {import('./owned.mjs').Owned[]} rows
     */
    async removeOwned(rows) {
      const errors = await attemptAll([
        ...(await store.files(rows)).map((file) => () => store.removeFile(file)),
        ...(await store.authUsers(rows)).map(
          (user) => () => store.removeAuthUser(user.id)
        ),
      ])
      if (errors.length)
        throw new Error(errors.map((error) => error.message).join('; '), {
          cause: errors[0],
        })
    },
    /**
     * What still exists of the listed resources, as `test (kinds)`. It reads every place on its
     * own, so it does not depend on what the cleanup did. In the run's database it looks at every
     * column that refers to a user, so a table the cleanup does not know still shows up.
     * @param {import('./owned.mjs').Owned[]} rows
     * @returns {Promise<string[]>}
     */
    async survivors(rows) {
      const left = []
      const add = (test, what) => left.push({ test, what })
      const auth = await store.authUsers(rows)
      const files = await store.files(rows)
      for (const row of rows) {
        if (row.kind === 'auth' && auth.some((user) => user.id === row.id))
          add(row.test, 'Auth user')
        if (row.kind === 'address' && auth.some((user) => user.email === row.id))
          add(row.test, 'Auth user')
        if (
          files.some(
            (file) =>
              (row.kind === 'file' && file.id === row.id) ||
              (['user', 'post'].includes(row.kind) && file.id.split('/')[1] === row.id)
          )
        )
          add(row.test, 'stored file')
      }
      if (await store.databaseExists())
        for (const { id, place } of await store.withPrisma((prisma) =>
          ownedRows(prisma, rows)
        ))
          for (const row of rows) if (row.id === id) add(row.test, place)
      const byTest = Map.groupBy(left, ({ test }) => test)
      return [...byTest].map(
        ([test, found]) =>
          `${test} (${[...new Set(found.map(({ what }) => what))].join(', ')})`
      )
    },
  }
}
