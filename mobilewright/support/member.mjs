// One member's life: created and seeded, then removed, then checked. The fixture and the tests of
// this file share it.
import fs from 'node:fs'
import path from 'node:path'
import {
  createMobileE2EMember,
  removeMobileE2EMember,
} from '../../scripts/lib/mobile-e2e-identity.mjs'
import { attemptAll } from './attempts.mjs'
import {
  closeAccount,
  newAddress,
  openAccount,
  readOwned,
  recordOwned,
} from './owned.mjs'

/** The seed gets this long. The fixture's own limit leaves the rest for the cleanup. */
export const SEED_LIMIT_MS = 40_000

const messages = (errors) => errors.map((error) => error.message).join('; ')

/**
 * What one test owns, and how it is removed.
 * @param {Backend} backend
 * @param {string} test
 * @typedef {ReturnType<typeof import('./local-backend.mjs').openBackend>} Backend
 */
export function ownedBy(backend, test) {
  const { directory } = backend
  const record = (resource) => recordOwned(directory, { test, ...resource })
  const own = () => readOwned(directory).filter((row) => row.test === test)
  const recordFiles = async () => (await backend.findFiles(own())).forEach(record)
  return {
    record,
    /** Records the posts and stored files of the users recorded so far. */
    recordFiles,
    /** Deletes what the test owns and throws for whatever is still there. */
    async remove(steps) {
      const errors = await attemptAll([
        // Deleting a post loses the only link to its photo, so its files are recorded first.
        recordFiles,
        ...steps,
        () => backend.removeOwned(own()),
      ])
      const left = await backend.survivors(own())
      if (left.length) errors.unshift(new Error(`member_leak: ${left.join(', ')}`))
      if (errors.length) throw new Error(messages(errors), { cause: errors[0] })
    },
  }
}

/**
 * @param {Backend} backend
 * @param {string} test the test that owns the member
 * @param {(tx: any, commentIds: string[]) => Promise<void>} cleanupComments
 */
export async function createMember(backend, test, cleanupComments) {
  const { directory } = backend
  const { record, remove } = ownedBy(backend, test)
  const context = {
    ...backend,
    cleanupComments,
    deadline: Date.now() + SEED_LIMIT_MS,
    newEmail: () => newAddress(directory, test),
    onOwned: record,
  }

  const started = Date.now()
  let seeded
  try {
    seeded = await createMobileE2EMember(context)
  } catch (cause) {
    // The shared seed has already removed the member's rows and Auth user.
    const errors = await attemptAll([() => remove([])])
    throw new Error(
      messages([new Error(`member_seed_failed: ${cause.message}`), ...errors]),
      {
        cause,
      }
    )
  }
  fs.appendFileSync(
    path.join(directory, 'member-setup.jsonl'),
    `${Date.now() - started}\n`
  )
  openAccount(directory, seeded.email, seeded.authUserId, seeded.userId)
  return {
    seeded,
    remove: () =>
      remove([
        () => closeAccount(directory, seeded.email),
        () => removeMobileE2EMember(context, seeded),
      ]),
  }
}
