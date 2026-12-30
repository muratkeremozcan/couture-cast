import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { readCode } from './local-backend.mjs'

test('a sign-in code counts only when it was issued between the request and now', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-code-'))
  t.after(() => fs.rmSync(directory, { recursive: true }))
  const file = path.join(directory, 'code.json')
  const read = (content) => {
    fs.writeFileSync(file, content)
    return readCode(file, 1000, 2000)
  }
  const issued = (issuedAt, code = '123456') => JSON.stringify({ code, issuedAt })
  assert.equal(readCode(file, 1000, 2000), undefined, 'no file yet')
  assert.equal(read(issued(1500)), '123456')
  assert.equal(read(issued(999)), undefined, 'an earlier code')
  assert.equal(read(issued(2001)), undefined, 'a code from the future')
  assert.equal(read(issued(1500, 'abcdef')), undefined, 'no code')
  assert.equal(read(issued(1500).slice(0, 12)), undefined, 'a file that is half written')
})
