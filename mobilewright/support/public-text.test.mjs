import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { privateFindings, redact } from './public-text.mjs'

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

test('leaves times, positions, ids and short numbers alone', () => {
  const text =
    '2026-12-30 02:41:07.123456 y=512.333333 pid 81234 garment-open-3f2a-4b1c step 12'
  assert.deepEqual(privateFindings(text), [])
  assert.equal(redact(text), text)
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
