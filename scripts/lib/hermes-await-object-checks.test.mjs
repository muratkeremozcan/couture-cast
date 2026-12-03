// Learning path Step 119: Expo SDK 56 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-119-expo-sdk-56-upgrade
//
// Story 6.15c follow-up: no ternary branch in shipped mobile code builds an object literal that
// awaits before its last property, since Hermes on SDK 56 evaluates that branch to the last
// property's value. Each shape below was run in Expo Go 56.0.4 on an Android 16 emulator; the
// caught ones returned the wrong value there and the allowed ones returned the right one.
import assert from 'node:assert/strict'
import path from 'node:path'
import { describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { readShippedSources } from './fetch-class-checks.mjs'
import { hermesAwaitObjectProblems } from './hermes-await-object-checks.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const problemsIn = (body, file = 'apps/mobile/src/lib/x.ts') =>
  hermesAwaitObjectProblems({ [file]: `async function f(c) {\n  ${body}\n}\n` })

describe('object literals that await in a ternary branch', () => {
  test('the committed sources pass', () => {
    assert.deepEqual(hermesAwaitObjectProblems(readShippedSources(root)), [])
  })

  test('the walk reaches the face cover renderer', () => {
    assert.ok(
      Object.keys(readShippedSources(root)).includes(
        path.normalize('apps/mobile/src/lib/share-card-face-privacy.ts')
      )
    )
  })

  const caught = (title, body) =>
    test(`${title} is caught`, () => {
      const problems = problemsIn(body)
      assert.equal(problems.length, 1, problems.join('\n'))
      assert.match(problems[0], /^apps\/mobile\/src\/lib\/x\.ts:2: an object literal/)
    })
  // The two shapes the face cover renderer had before this change.
  caught(
    'the Expo Go face cover branch (read undefined on device)',
    'const { png, metrics } = native ? await viaNative() : { png: await render(), metrics: undefined }'
  )
  caught(
    'the native encoder branch',
    'const result = c ? await withMetrics() : { pngBase64: await render(), metrics: undefined }'
  )
  caught(
    'a branch whose sibling does not await (read 1)',
    "return c ? 'x' : { a: await y(), b: 1 }"
  )
  caught(
    'an awaiting object in the consequent (read 1)',
    'return c ? { a: await y(), b: 1 } : await z()'
  )
  caught(
    'two awaiting properties (read the second)',
    'return c ? await z() : { a: await y(), b: await z() }'
  )
  caught(
    'an awaiting spread before a property',
    "return c ? 'x' : { ...(await y()), b: 1 }"
  )
  caught(
    'an object nested in a call in the branch',
    "return c ? 'x' : wrap({ a: await y(), b: 1 })"
  )

  test('a TSX file is parsed as TSX', () => {
    const problems = problemsIn(
      'return c ? <View /> : { a: await y(), b: 1 }',
      'apps/mobile/app/x.tsx'
    )
    assert.equal(problems.length, 1, problems.join('\n'))
  })

  const allowed = (title, body) =>
    test(`${title} is allowed`, () => {
      assert.deepEqual(problemsIn(body), [])
    })
  allowed(
    'an await in the last property (read correctly)',
    'return c ? await z() : { a: 1, b: await y() }'
  )
  allowed(
    'a single awaiting property (read correctly)',
    "return c ? 'x' : { a: await y() }"
  )
  allowed('an array branch (read correctly)', 'return c ? await z() : [await y(), 1]')
  allowed(
    'a call argument branch (read correctly)',
    'return c ? await z() : g(await y(), 1)'
  )
  allowed(
    'a plain await in each branch (read correctly)',
    'return c ? await z() : await y()'
  )
  allowed(
    'an awaiting object outside a ternary (read correctly)',
    'return c && { a: await y(), b: 1 }'
  )
  allowed(
    'if/else',
    'if (c) return await z()\n  const png = await y()\n  return { png, b: 1 }'
  )
  allowed(
    'an await inside a nested function',
    "return c ? 'x' : { a: async () => await y(), b: 1 }"
  )

  test('specs and test helpers are skipped', () => {
    for (const file of [
      'apps/mobile/src/lib/x.test.ts',
      'apps/mobile/src/lib/x.spec.ts',
      'packages/api-client/src/testing/x.ts',
      String.raw`packages\api-client\src\testing\x.ts`,
    ])
      assert.deepEqual(problemsIn("return c ? 'x' : { a: await y(), b: 1 }", file), [])
  })
})
