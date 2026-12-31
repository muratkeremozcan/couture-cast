import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { newAddress, recordCode } from './owned.mjs'
import { privateFindings, redact, refusePrivate } from './public-text.mjs'

const JWT = `eyJ${'a'.repeat(12)}.eyJ${'b'.repeat(12)}.${'c'.repeat(12)}`

for (const [kind, text, hidden] of [
  ['email', 'to someone+1@example.test now', 'someone'],
  ['email', '/otp?email=someone%40example.test&x=1', 'someone'],
  ['code', 'Your code is 123456.', '123456'],
  ['code', 'token=0012345678', '0012345678'],
  ['token', `Bearer ${JWT}`, JWT],
  ['url', 'postgresql://user:word@127.0.0.1:54322/db', 'word'],
  ['url', 'redis://127.0.0.1:6391', '6391'],
  ['path', '/Users/someone/mobilewright/private-Ab12/report.json', 'someone'],
])
  test(`finds and hides: ${text.slice(0, 40)}`, () => {
    assert.deepEqual(privateFindings(text), [kind])
    const clean = redact(text)
    assert.ok(!clean.includes(hidden), clean)
    assert.ok(clean.includes(`[redacted-${kind}]`), clean)
    assert.deepEqual(privateFindings(clean), [])
  })

test('sees through the colors a terminal puts inside a code or an address', () => {
  const text = '\u001b[1m123\u001b[22m456 me\u001b[31m@example\u001b[39m.test'
  assert.deepEqual(privateFindings(text), ['email', 'code'])
  assert.equal(redact(text), '[redacted-code] [redacted-email]')
})

test('leaves times, positions, ids and short numbers alone', () => {
  const text =
    '2026-12-30 02:41:07.123456 y=512.333333 pid 81234 garment-open-3f2a-4b1c step 12'
  assert.deepEqual(privateFindings(text), [])
  assert.equal(redact(text), text)
})

/** A run that issued two codes, the first of them replaced by a resend. */
function run(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-public-'))
  t.after(() => fs.rmSync(directory, { recursive: true }))
  fs.writeFileSync(path.join(directory, 'created-identities.json'), '[]')
  recordCode(directory, '112233')
  recordCode(directory, '445566')
  return directory
}
const attachment = (text) =>
  JSON.stringify({
    suites: [{ contentType: 'text/plain', body: Buffer.from(text).toString('base64') }],
  })
const REPORT = { skip: ['code', 'path', 'url', 'run value'] }

for (const [title, text, kinds] of [
  ['a code that a resend replaced', 'code 112233.', ['issued code']],
  ['the newest code', '{"text":"445566"}', ['issued code']],
  ['a code alone in a short attachment', attachment('112233'), ['issued code']],
  ['an address of another run', attachment('to a@synthetic.test'), ['email']],
  ['a token', attachment(`Bearer ${JWT}`), ['token']],
  ['only other numbers', '{"duration":445567.112233,"at":1798621044547}', []],
])
  test(`reads a report with ${title}`, (t) => {
    assert.deepEqual(privateFindings(text, run(t), REPORT), kinds)
  })

test('names the text and the kind when it refuses one, and never the value', (t) => {
  const directory = run(t)
  const email = newAddress(directory, 'a test')
  assert.throws(
    () => refusePrivate('report.json', `112233 ${email}`, directory, REPORT),
    {
      message:
        'private_value_in_report: report.json (email, own address, issued code) at line 1',
    }
  )
  refusePrivate('report.json', '112234', directory, REPORT)
})

for (const [title, report, place] of [
  [
    'a field',
    { config: { metadata: { gitCommit: { author: { email: 'a@synthetic.test' } } } } },
    '$.config.metadata.gitCommit.author.email',
  ],
  [
    'an attachment',
    { suites: [{ contentType: 'text/plain', body: btoa('to a@synthetic.test') }] },
    '$.suites[0].body',
  ],
  ['a key', { seen: { 'a@synthetic.test': 1 } }, '$.seen (a key)'],
])
  test(`names the place of a private value in ${title}`, (t) => {
    const text = JSON.stringify(report)
    assert.throws(() => refusePrivate('report.json', text, run(t), REPORT), {
      message: `private_value_in_report: report.json (email) at ${place}`,
    })
  })

test('a device log may name an app service like an address, and not a member', (t) => {
  const directory = run(t)
  const email = newAddress(directory, 'a test')
  const log = { skip: [...REPORT.skip, 'email', 'issued code'] }
  assert.deepEqual(privateFindings('audio@7.1-impl.ranchu 112233', directory, log), [])
  assert.deepEqual(privateFindings(`typed ${email}`, directory, log), ['own address'])
})

test('a run without a code list finds no issued code', (t) => {
  const directory = run(t)
  fs.rmSync(path.join(directory, 'issued-codes.jsonl'))
  assert.deepEqual(privateFindings('112233', directory, REPORT), [])
  assert.deepEqual(privateFindings('112233', directory), ['code'])
})

test('hides the values of its own run, plain and in an address', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-public-'))
  t.after(() => fs.rmSync(directory, { recursive: true }))
  const secret = 'local secret/value'
  fs.writeFileSync(
    path.join(directory, 'owned-env.json'),
    JSON.stringify({ KEY: secret, SHORT: 'test' })
  )
  const text = `a test of ${secret} and ${encodeURIComponent(secret)}`
  assert.deepEqual(privateFindings(text), [])
  assert.deepEqual(privateFindings(text, directory), ['run value'])
  assert.equal(redact(text, directory), 'a test of [redacted] and [redacted]')
})
