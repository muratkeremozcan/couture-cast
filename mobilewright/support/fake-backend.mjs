// The in-memory backend of the shared member, with this suite's registry and leak check on top.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fakeMobileBackend } from '../../scripts/lib/fixtures/fake-mobile-backend.mjs'
import { ownership } from './ownership.mjs'

/** @param {{ after: (fn: () => void) => void }} t @param {Parameters<typeof fakeMobileBackend>[1]} [options] */
export async function fakeBackend(t, options = {}) {
  const fake = await fakeMobileBackend(t, options)
  const { url, auth, files, withPrisma } = fake
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-member-'))
  fs.writeFileSync(path.join(directory, 'created-identities.json'), '[]')
  t.after(() => fs.rmSync(directory, { recursive: true }))
  const backend = {
    directory,
    apiBaseUrl: url,
    auth: () => ({ url, anonKey: 'anon', serviceRoleKey: 'service' }),
    withPrisma,
    ...ownership({
      withPrisma,
      databaseExists: async () => true,
      authUsers: async (rows) =>
        [...auth]
          .map(([id, email]) => ({ id, email }))
          .filter((user) => rows.some((row) => [user.id, user.email].includes(row.id))),
      files: async (rows) =>
        [...files]
          .filter((file) =>
            rows.some((row) => row.id === file || row.id === file.split('/')[1])
          )
          .map((id) => ({ bucket: 'images', id })),
      removeAuthUser: async (id) => auth.delete(id),
      removeFile: async ({ id }) => {
        if (options.fail?.['remove file'])
          throw new Error('file_not_removed: planted failure')
        files.delete(id)
      },
    }),
  }
  return { ...fake, backend }
}
