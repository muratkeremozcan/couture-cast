// The run's registry of everything its tests create. Each line of `owned-resources.jsonl` names
// one resource and the test that made it. Lines are only added, so the cleanup and the check
// after it still know what existed. Kinds:
//   address  an email address, listed before its Auth user exists
//   auth     an Auth user id
//   user     an app user id
//   garment, capsule, post   the id of a row in the run's database
//   file     a stored file: `id` is its path and `bucket` its bucket
import fs from 'node:fs'
import path from 'node:path'
import { syntheticEmail } from '../../scripts/lib/synthetic-account.mjs'

const registry = (directory) => path.join(directory, 'owned-resources.jsonl')
const accounts = (directory) => path.join(directory, 'created-identities.json')

/** @typedef {{ test: string, kind: string, id: string, bucket?: string }} Owned */

/** @param {string} directory @param {Owned} resource */
export function recordOwned(directory, resource) {
  fs.appendFileSync(registry(directory), JSON.stringify(resource) + '\n', { mode: 0o600 })
}

/** @param {string} directory @returns {Owned[]} */
export function readOwned(directory) {
  if (!fs.existsSync(registry(directory))) return []
  return fs
    .readFileSync(registry(directory), 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line))
}

function writeAccounts(directory, rows) {
  const next = `${accounts(directory)}.next`
  fs.writeFileSync(next, JSON.stringify(rows, null, 2) + '\n', { mode: 0o600 })
  // The auth proxy reads this file at any time; a rename never shows it half a list.
  fs.renameSync(next, accounts(directory))
}

const readAccounts = (directory) =>
  JSON.parse(fs.readFileSync(accounts(directory), 'utf8'))

/**
 * A new address in the only shape the auth proxy and the harness cleanup accept. For `generated`
 * the proxy makes the code itself, once `openAccount` named the Auth user. For `real-email` it
 * passes the request on at once, so local Auth makes the user and mails the code.
 * @param {string} directory @param {string} test @param {'generated' | 'real-email'} [issueMode]
 */
export function newAddress(directory, test, issueMode = 'generated') {
  const email = syntheticEmail('story65-real-')
  recordOwned(directory, { test, kind: 'address', id: email })
  writeAccounts(directory, [
    ...readAccounts(directory),
    { label: test, email, issueMode, pending: true },
  ])
  return email
}

/** The auth proxy issues codes for an address only between these two calls. */
export const openAccount = (directory, email, authUserId, appUserId) =>
  writeAccounts(
    directory,
    readAccounts(directory).map((row) =>
      row.email === email ? { ...row, authUserId, appUserId, pending: false } : row
    )
  )
export const closeAccount = (directory, email) =>
  writeAccounts(
    directory,
    readAccounts(directory).map((row) =>
      row.email === email ? { ...row, pending: true } : row
    )
  )
