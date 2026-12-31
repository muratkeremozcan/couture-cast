import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { failureEvidence, withdrawPrivate } from './failure-evidence.mjs'

const encode = (text) => Buffer.from(text).toString('base64')
const step = (title, error, steps = []) => ({ title, error, steps })

/** A run directory whose report holds one failed test with this element tree. */
function failedRun(t, { tree, before = tree, picture = 'PNG', launch } = {}) {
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
      before && { name: 'view-tree-before-picture', body: encode(before) },
      tree && { name: 'view-tree-on-failure', body: encode(tree) },
      launch && { name: 'launch-at-failure', body: encode(launch) },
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
    /===== step at failure =====\na garment edit\n> Open the shoes\n> toHaveText\n> screens\/garment\.ts:21: await expect\(id\('material'\)\)\n/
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

const WOOL = '[{"text":"Wool"}]'
for (const [name, trees, seen] of [
  ['an address', { tree: '[{"text":"me@example.test"}]' }, '[redacted-email]'],
  ['a code', { tree: '[{"value":"123456"}]' }, '[redacted-code]'],
  ['no element tree', {}, 'no element tree'],
  [
    'an address until just before',
    { tree: WOOL, before: '[{"text":"me@example.test"}]' },
    'Wool',
  ],
  [
    'an address right after',
    { tree: '[{"text":"me@example.test"}]', before: WOOL },
    '[redacted-email]',
  ],
  ['no tree read before the picture', { tree: WOOL, before: '' }, 'Wool'],
])
  test(`publishes no picture of a screen with ${name}`, (t) => {
    const { text, pictures } = collect(failedRun(t, trees))
    assert.deepEqual(pictures, [])
    assert.match(text, /picture withheld/)
    assert.ok(text.includes(seen), text)
  })

test("hides this run's own values in every section, and codes that colors split", (t) => {
  const secret = 'a value of this run'
  const address = 'member of this run'
  const directory = failedRun(t, { tree: `[{"text":"${secret}"}]` })
  const save = (name, text) => fs.writeFileSync(path.join(directory, name), text)
  save('owned-env.json', JSON.stringify({ KEY: secret }))
  save('owned-resources.jsonl', JSON.stringify({ kind: 'address', id: address }) + '\n')
  save('health.log', `health ${secret}`)
  save('doctor.log', `doctor ${address}`)
  save('tests.log', 'code \u001b[1m123\u001b[22m456')
  const { text, pictures } = failureEvidence({
    directory,
    stage: 'health',
    error: `error ${secret}`,
    deviceLog: `device ${address}`,
  })
  for (const line of [
    'stage=health error=error [redacted]',
    'health [redacted]',
    'doctor [redacted]',
    'code [redacted-code]',
    '[{"text":"[redacted]"}]',
    'device [redacted]',
  ])
    assert.ok(text.includes(line), `${line}\n${text}`)
  assert.ok(!text.includes(secret) && !text.includes(address), text)
  assert.deepEqual(pictures, [])
})

test('a run that failed before its first test says so', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-evidence-'))
  t.after(() => fs.rmSync(directory, { recursive: true }))
  const { text, pictures } = collect(directory, '')
  assert.match(text, /no failed test in the report/)
  assert.match(text, /no device log/)
  assert.deepEqual(pictures, [])
})

test('withdraws a log that holds something private, with its pictures', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-withdraw-'))
  t.after(() => fs.rmSync(directory, { recursive: true }))
  const published = path.join(directory, 'published')
  withdrawPrivate(published, directory)
  fs.mkdirSync(published)
  const save = (name, text) => fs.writeFileSync(path.join(published, name), text)
  save('ios-10.log', 'to me@example.test')
  save('ios-10-1.png', 'PNG')
  save('ios-11.log', 'clean')
  save('ios-11-1.png', 'PNG')
  assert.throws(() => withdrawPrivate(published, directory), {
    message: 'private_value_in_report: ios-10.log (email) at line 1',
  })
  assert.deepEqual(fs.readdirSync(published).sort(), ['ios-11-1.png', 'ios-11.log'])
  withdrawPrivate(published, directory)
})

test('publishes what a failed launch left, redacted, and nothing for another failure', (t) => {
  const launch = 'app process: not running\non screen:\nStaticText me@example.test'
  const { text } = collect(failedRun(t, { launch }))
  assert.match(
    text,
    /===== launch at failure =====\napp process: not running\non screen:\nStaticText \[redacted-email\]\n/
  )
  assert.doesNotMatch(collect(failedRun(t)).text, /launch at failure/)
})
