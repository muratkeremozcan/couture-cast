// Learning path Step 133: Real sign-in and first launch.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-133-real-sign-in-and-first-launch
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { newAddress } from './owned.mjs'
import { issuedCodesFile, keepProxyCodes, scanReports } from './report-scan.mjs'

const JWT = `eyJ${'a'.repeat(12)}.eyJ${'b'.repeat(12)}.${'c'.repeat(12)}`

/** A run that mailed one code, issued another through the proxy, and used one address. */
function run(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-scan-'))
  t.after(() => fs.rmSync(directory, { recursive: true }))
  const otpDir = path.join(directory, 'otp')
  fs.mkdirSync(otpDir)
  fs.writeFileSync(path.join(otpDir, 'a.json'), JSON.stringify({ code: '445566' }))
  fs.writeFileSync(path.join(directory, 'auth-harness.json'), JSON.stringify({ otpDir }))
  fs.writeFileSync(path.join(directory, 'created-identities.json'), '[]')
  fs.writeFileSync(issuedCodesFile(directory), '["112233"]')
  const email = newAddress(directory, 'a test')
  keepProxyCodes(directory)
  fs.rmSync(otpDir, { recursive: true })
  const scan = (text, options) => {
    const file = path.join(directory, 'report.json')
    fs.writeFileSync(file, text)
    scanReports(directory, [file], options)
  }
  return { directory, email, scan }
}

test('accepts a report with other numbers', (t) => {
  const { scan } = run(t)
  scan('{"duration":445567.112233,"at":1798621044547,"id":"9112233"}')
})

for (const [title, text, problem] of [
  ['a mailed code', () => 'code 112233.', 'an issued code in report.json'],
  ['a code of the proxy', () => '{"text":"445566"}', 'an issued code in report.json'],
  ['an address', (email) => `to ${email}`, 'a member address in report.json'],
  ['an address in a URL', encodeURIComponent, 'a member address in report.json'],
  [
    'an address inside an attachment',
    (email) => JSON.stringify({ body: Buffer.from(`to ${email}`).toString('base64') }),
    'a member address in report.json',
  ],
  ['a token', () => `Bearer ${JWT}`, 'a token in report.json'],
])
  test(`refuses ${title}, and does not repeat it`, (t) => {
    const { email, scan } = run(t)
    assert.throws(() => scan(text(email)), {
      message: `private_value_in_report: ${problem}`,
    })
  })

test('leaves codes out of a device log, and still refuses an address there', (t) => {
  const { email, scan } = run(t)
  scan('pid 445566 started', { codes: false })
  assert.throws(() => scan(`typed ${email}`, { codes: false }), /a member address/)
})

test('refuses a report that is missing', (t) => {
  const { directory } = run(t)
  assert.throws(
    () => scanReports(directory, [path.join(directory, 'gone.json')]),
    /private_value_in_report: missing gone\.json/
  )
})

test('a run that stopped before its auth proxy has no codes to keep', (t) => {
  const { directory } = run(t)
  fs.rmSync(path.join(directory, 'auth-harness.json'))
  keepProxyCodes(directory)
})
