// How long each sign-in of a run took, from the signed-out Home to the confirmed session.
import fs from 'node:fs'
import path from 'node:path'

const file = (directory) => path.join(directory, 'sign-in-times.jsonl')

/** @param {string} directory @param {number} ms */
export const recordSignIn = (directory, ms) =>
  fs.appendFileSync(file(directory), `${ms}\n`)

/** @param {string} directory @returns {number[]} */
export const readSignIns = (directory) =>
  fs.existsSync(file(directory))
    ? fs.readFileSync(file(directory), 'utf8').trim().split('\n').map(Number)
    : []
