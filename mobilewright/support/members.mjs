// The run's list of members, in the harness's `created-identities.json`. The auth proxy issues a
// code only for an address on it, and the end of the run checks every row for leftovers.
import fs from 'node:fs'
import path from 'node:path'
import { syntheticEmail } from '../../scripts/lib/synthetic-account.mjs'

const file = (directory) => path.join(directory, 'created-identities.json')

export const readMembers = (directory) =>
  JSON.parse(fs.readFileSync(file(directory), 'utf8'))

function write(directory, rows) {
  const next = `${file(directory)}.next`
  fs.writeFileSync(next, JSON.stringify(rows, null, 2) + '\n', { mode: 0o600 })
  // The auth proxy reads this file at any time; a rename never shows it half a list.
  fs.renameSync(next, file(directory))
}

/** Lists a new address before its Auth user exists, so an interrupted signup is still found. */
export function listMember(directory, label) {
  // The auth proxy and the harness cleanup accept only this address shape.
  const email = syntheticEmail('story65-real-')
  const row = { label, email, issueMode: 'generated', pending: true }
  write(directory, [...readMembers(directory), row])
  return email
}

export function updateMember(directory, email, change) {
  write(
    directory,
    readMembers(directory).map((row) =>
      row.email === email ? { ...row, ...change } : row
    )
  )
}
