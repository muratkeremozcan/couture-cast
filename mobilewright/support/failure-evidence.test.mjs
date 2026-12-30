import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { failureEvidence } from './failure-evidence.mjs'

const encode = (text) => Buffer.from(text).toString('base64')
const step = (title, error, steps = []) => ({ title, error, steps })

/** A run directory whose report holds one failed test with this element tree. */
function failedRun(t, { tree, picture = 'PNG' } = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-evidence-'))
  t.after(() => fs.rmSync(directory, { recursive: true }))
  const error = {
    message: 'Expected "Cotton"',
    location: { file: path.join(import.meta.dirname, '../screens/garment.ts'), line: 21 },
    snippet:
      "\u001b[90m at \u001b[39mgarment.ts:21\n  20 | before\n> 21 |   await expect(id('material'))\n     |   ^",
  }
  const result = {
    error,
    errors: [error],
    steps: [
      step('Sign in'),
      step('Open the shoes', error, [step('tap'), step('toHaveText', error)]),
    ],
    attachments: [
      picture && { name: 'screenshot-on-failure', body: encode(picture) },
      tree && { name: 'view-tree-on-failure', body: encode(tree) },
    ].filter(Boolean),
  }
  const spec = (title, status, results) => ({
    id: title,
    file: 'a.spec.ts',
    title,
    tests: [{ status, results }],
  })
  const report = {
    suites: [
      {
        specs: [
          spec('a green test', 'expected', [{ errors: [], steps: [], attachments: [] }]),
          spec('a garment edit', 'unexpected', [result]),
        ],
      },
    ],
  }
  fs.writeFileSync(path.join(directory, 'report.json'), JSON.stringify(report))
  fs.writeFileSync(path.join(directory, 'tests.log'), 'sent 123456 to me@example.test')
  return directory
}
const collect = (directory, deviceLog = 'app started for me@example.test') =>
  failureEvidence({ directory, stage: 'tests', error: 'tests_failed', deviceLog })

test('names the failed step, shows the screen and tree, and adds the device log', (t) => {
  const { text, pictures } = collect(failedRun(t, { tree: '[{"text":"Wool"}]' }))
  assert.match(
    text,
    /===== step at failure =====\na garment edit\nOpen the shoes\n> toHaveText\n> screens\/garment\.ts:21: await expect\(id\('material'\)\)\n/
  )
  assert.match(text, /===== screen at failure =====\npicture 1\n/)
  assert.match(text, /===== element tree at failure =====\n\[\{"text":"Wool"\}\]\n/)
  assert.match(text, /===== device at failure =====\napp started for \[redacted-email\]/)
  assert.match(
    text,
    /===== tests.log =====\nsent \[redacted-code\] to \[redacted-email\]/
  )
  assert.ok(!text.includes('a green test'))
  assert.deepEqual(pictures.map(String), ['PNG'])
})

for (const [name, tree, seen] of [
  ['an address', '[{"text":"me@example.test"}]', '[redacted-email]'],
  ['a code', '[{"value":"123456"}]', '[redacted-code]'],
  ['no element tree', undefined, 'no element tree'],
])
  test(`publishes no picture of a screen with ${name}`, (t) => {
    const { text, pictures } = collect(failedRun(t, { tree }))
    assert.deepEqual(pictures, [])
    assert.match(text, /picture withheld/)
    assert.ok(text.includes(seen), text)
  })

test('a run that failed before its first test says so', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-evidence-'))
  t.after(() => fs.rmSync(directory, { recursive: true }))
  const { text, pictures } = collect(directory, '')
  assert.match(text, /no failed test in the report/)
  assert.match(text, /no device log/)
  assert.deepEqual(pictures, [])
})
