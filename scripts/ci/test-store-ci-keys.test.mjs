// Learning path Step 111: Expo SDK 55 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-111-expo-sdk-55-upgrade
// Learning path Step 117: Epic 8 closeout.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-117-epic-8-closeout
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { parse } from 'dotenv'
import * as hygiene from './revenuecat-key-hygiene.mjs'
import {
  PUBLIC_SECRET,
  TEST_KEY_PATTERN,
  TEST_STORE_KEY_VARIABLE,
  SECRET_SECRET,
  main,
  secretsEnvBody,
  testStoreKeyProblems,
} from './test-store-ci-keys.mjs'

// Shaped like the real keys, made up here.
const PUBLIC = 'test_AbCdEfGhIjKlMnOpQrStUv'
const SECRET = 'sk_AbCdEfGhIjKlMnOpQrStUvWxYz012345'
const keys = (change = {}) => ({
  [PUBLIC_SECRET]: PUBLIC,
  [SECRET_SECRET]: SECRET,
  ...change,
})
const quiet = () => {
  const lines = []
  return { lines, log: { log: (l) => lines.push(l), error: (l) => lines.push(l) } }
}

test("the check restates revenuecat-key-hygiene.mjs's key pattern and variable exactly", () => {
  assert.equal(TEST_KEY_PATTERN.source, hygiene.TEST_KEY_PATTERN.source)
  assert.equal(TEST_KEY_PATTERN.flags, hygiene.TEST_KEY_PATTERN.flags)
  assert.equal(TEST_STORE_KEY_VARIABLE, hygiene.TEST_STORE_KEY_VARIABLE)
})

test('a test_ public key and a secret key pass', () => {
  assert.deepEqual(testStoreKeyProblems(keys()), [])
  const { lines, log } = quiet()
  assert.equal(main(['check'], { env: keys(), log }), 0)
  assert.ok(lines.every((line) => !line.includes(PUBLIC) && !line.includes(SECRET)))
})

for (const [what, change, problem] of [
  [
    'a production Google key',
    { [PUBLIC_SECRET]: 'goog_AbCdEfGhIjKlMnOpQrSt' },
    /no test_ prefix/,
  ],
  [
    'a production Apple key',
    { [PUBLIC_SECRET]: 'appl_AbCdEfGhIjKlMnOpQrSt' },
    /no test_ prefix/,
  ],
  ['no public key', { [PUBLIC_SECRET]: undefined }, /no test_ prefix/],
  ['a short test_ value', { [PUBLIC_SECRET]: 'test_abc' }, /not one Test Store key/],
  [
    'two keys in one',
    { [PUBLIC_SECRET]: `${PUBLIC} ${PUBLIC}` },
    /not one Test Store key/,
  ],
  ['no secret key', { [SECRET_SECRET]: '' }, /is empty/],
  ['the public key as the secret', { [SECRET_SECRET]: PUBLIC }, /not the project secret/],
  ['a secret with a line break', { [SECRET_SECRET]: `${SECRET}\nX=1` }, /whitespace/],
])
  test(`${what} is refused before anything runs, without printing a key`, () => {
    const env = keys(change)
    assert.ok(testStoreKeyProblems(env).some((item) => problem.test(item)))
    const { lines, log } = quiet()
    assert.equal(main(['check'], { env, log }), 1)
    assert.ok(lines.every((line) => !line.includes(PUBLIC) && !line.includes(SECRET)))
    assert.throws(() => secretsEnvBody(env), /test_store_keys_refused/)
  })

test('the journey file holds both keys under the names the journey reads, owner-only', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'test-store-keys-'))
  try {
    const file = path.join(dir, 'test-store.env')
    assert.equal(main(['write', file], { env: keys(), log: quiet().log }), 0)
    assert.deepEqual(parse(fs.readFileSync(file)), {
      EXPO_PUBLIC_REVENUECAT_TEST_STORE_API_KEY: PUBLIC,
      REVENUECAT_SECRET_API_KEY: SECRET,
    })
    assert.equal(fs.statSync(file).mode & 0o777, 0o600)
    assert.throws(
      () =>
        main(['write', file], {
          env: keys({ [PUBLIC_SECRET]: 'goog_x' }),
          log: quiet().log,
        }),
      /test_store_keys_refused/
    )
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('an unknown command is a usage error', () => {
  assert.equal(main(['print'], { env: keys(), log: quiet().log }), 2)
  assert.equal(main(['write'], { env: keys(), log: quiet().log }), 2)
})

// PR 347 android-native 46880107626: since Story 8.1 the journey mints a verified member on the
// job's local Supabase project, so the file carries that project too, and only a loopback one.
test('the journey file carries the local Supabase project the job started, and no other', () => {
  const local = {
    SUPABASE_URL: 'http://127.0.0.1:54321',
    SUPABASE_ANON_KEY: 'local-anon-key',
    SUPABASE_SERVICE_ROLE_KEY: 'local-service-role-key',
  }
  assert.deepEqual(parse(secretsEnvBody(keys(local))), {
    EXPO_PUBLIC_REVENUECAT_TEST_STORE_API_KEY: PUBLIC,
    REVENUECAT_SECRET_API_KEY: SECRET,
    ...local,
  })
  assert.deepEqual(
    Object.keys(
      parse(secretsEnvBody(keys({ ...local, SUPABASE_URL: 'http://localhost:54321' })))
    ),
    [
      'EXPO_PUBLIC_REVENUECAT_TEST_STORE_API_KEY',
      'REVENUECAT_SECRET_API_KEY',
      ...Object.keys(local),
    ]
  )
  for (const change of [
    { SUPABASE_URL: 'https://abcdefghij.supabase.co' },
    { SUPABASE_URL: 'http://10.0.2.2:54321' },
    { SUPABASE_URL: 'not a url' },
    { SUPABASE_SERVICE_ROLE_KEY: '' },
    { SUPABASE_ANON_KEY: 'two\nlines' },
  ])
    assert.deepEqual(
      Object.keys(parse(secretsEnvBody(keys({ ...local, ...change })))),
      ['EXPO_PUBLIC_REVENUECAT_TEST_STORE_API_KEY', 'REVENUECAT_SECRET_API_KEY'],
      JSON.stringify(change)
    )
})
