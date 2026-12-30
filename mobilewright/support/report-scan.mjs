// The check that a finished run's reports hold no sign-in code, member address or token it issued.
// The files hold many unrelated numbers, so it looks for the exact values the run used.
import fs from 'node:fs'
import path from 'node:path'
import {
  JWT_SHAPE,
  readOtpFile,
  scanPaths,
  secretEncodings,
} from '../../scripts/check-artifact-secrets.mjs'
import { readOwned } from './owned.mjs'

/** The codes a run used, listed for the scan. */
export const issuedCodesFile = (directory) => path.join(directory, 'issued-codes.json')

const listed = (directory) => {
  const file = issuedCodesFile(directory)
  return fs.existsSync(file) ? readOtpFile(file) : []
}

/** Copies the codes the auth proxy issued into the list. The proxy deletes its files when it stops. */
export function keepProxyCodes(directory) {
  const harness = path.join(directory, 'auth-harness.json')
  if (!fs.existsSync(harness)) return
  const { otpDir } = JSON.parse(fs.readFileSync(harness, 'utf8'))
  const codes = fs
    .readdirSync(otpDir)
    .map((name) => JSON.parse(fs.readFileSync(path.join(otpDir, name), 'utf8')).code)
  fs.writeFileSync(
    issuedCodesFile(directory),
    JSON.stringify([...listed(directory), ...codes]),
    { mode: 0o600 }
  )
}

/**
 * Throws `private_value_in_report` with the file and the kind of value, never the value. A file it
 * cannot read, or that is missing, fails too.
 * @param {string} directory the run's private directory
 * @param {string[]} files
 * @param {{ codes?: boolean }} [options] a device log holds too many numbers to look for codes
 */
export function scanReports(directory, files, { codes = true } = {}) {
  const secrets = [
    { name: 'a token', pattern: JWT_SHAPE },
    ...(codes ? listed(directory) : []).map((code) => ({
      name: 'an issued code',
      // As its own number. The digits after a decimal point, as in a time, are no code.
      pattern: new RegExp(`(?<!\\d|\\d\\.)${code}(?!\\d)`),
    })),
    ...readOwned(directory)
      .filter((row) => row.kind === 'address')
      .map((row) => ({ name: 'a member address', needles: secretEncodings(row.id) })),
  ]
  const { findings, unreadable, missing } = scanPaths(files, secrets)
  const problems = [
    // A value inside an attachment is found at `file!attachment`.
    ...findings.map(
      ({ name, location }) => `${name} in ${path.basename(location.split('!')[0])}`
    ),
    ...unreadable.map((found) => `unreadable ${path.basename(found.location)}`),
    ...missing.map((file) => `missing ${path.basename(file)}`),
  ]
  if (problems.length)
    throw new Error(`private_value_in_report: ${[...new Set(problems)].join(', ')}`)
}
