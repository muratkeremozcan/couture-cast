// Learning path Step 119: Expo SDK 56 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-119-expo-sdk-56-upgrade
// Learning path Step 121: Expo SDK 57 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-121-expo-sdk-57-upgrade
//
// Story 6.15c follow-up: no class check on a fetch object in code the app ships, since SDK 56's
// expo/fetch objects are not instances of the global classes.
import assert from 'node:assert/strict'
import path from 'node:path'
import { describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { fetchClassCheckProblems, readShippedSources } from './fetch-class-checks.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

describe('fetch class checks in shipped mobile code', () => {
  test('the committed sources pass', () => {
    assert.deepEqual(fetchClassCheckProblems(readShippedSources(root)), [])
  })

  test('the walk reaches the app, the api client and utils', () => {
    const files = Object.keys(readShippedSources(root))
    for (const file of [
      'apps/mobile/src/lib/native-session.ts',
      'packages/api-client/src/community-notification-settings.ts',
      'packages/api-client/src/http-response.ts',
    ])
      assert.ok(files.includes(path.normalize(file)), `${file} not scanned`)
    assert.ok(
      files.some((file) =>
        file.startsWith(path.normalize('packages/utils/src') + path.sep)
      )
    )
  })

  const caught = (title, text, pattern, file = 'apps/mobile/src/lib/x.ts') =>
    test(`${title} is caught`, () => {
      assert.match(fetchClassCheckProblems({ [file]: text }).join('\n'), pattern)
    })
  caught(
    'the SDK 55 sessionDenied check',
    'return response instanceof Response && [401].includes(response.status)',
    /x\.ts:1: checks Response by class/
  )
  caught(
    'a non-null constructor check',
    'value instanceof Response!',
    /x\.ts:1: checks Response by class/
  )
  caught(
    'a parenthesized non-null global constructor check',
    'value instanceof (globalThis.Request!)',
    /x\.ts:1: checks Request by class/
  )
  caught(
    'a negated Headers check',
    'if (!(h instanceof Headers)) return',
    /checks Headers/
  )
  caught(
    'a globalThis Request check',
    'x instanceof globalThis.Request',
    /checks Request/
  )
  caught(
    'a prototype check',
    'globalThis.Response.prototype.isPrototypeOf(value)',
    /checks Response/
  )
  caught(
    'an unqualified prototype check',
    'Response.prototype.isPrototypeOf(value)',
    /checks Response/
  )
  caught(
    'a qualified prototype method saved for later',
    'const check = globalThis.Response.prototype.isPrototypeOf.bind(Response.prototype)',
    /checks Response/
  )
  caught(
    'a multiline instanceof check',
    'const before = value\nvalue instanceof\n  FormData',
    /x\.ts:2: checks FormData/
  )
  caught(
    'a check in the api client',
    'error.response instanceof Response',
    /packages\/api-client\/src\/y\.ts:1/,
    'packages/api-client/src/y.ts'
  )

  test('specs, generated code, comments and other classes pass', () => {
    assert.deepEqual(
      fetchClassCheckProblems({
        'apps/mobile/src/lib/a.test.ts': 'x instanceof Response',
        'apps/mobile/src/test-utils/b.tsx': 'input instanceof Request',
        'packages/api-client/src/testing/c.ts': 'x instanceof Response',
        'packages/api-client/src/generated/runtime.ts': 'value instanceof Blob',
        'apps/mobile/src/lib/d.ts': '// never `x instanceof Response`',
        'apps/mobile/src/lib/inline.ts':
          'const data = value // avoid instanceof Response',
        'apps/mobile/src/lib/block.ts': '/* Response.prototype.isPrototypeOf(value) */',
        'apps/mobile/src/lib/string.ts': 'const text = "value instanceof Response"',
        'apps/mobile/src/lib/e.ts': 'if (error instanceof ResponseError) return',
        'apps/mobile/src/lib/f.ts': 'const copy = new Response(text, { status })',
        'apps/mobile/src/lib/g.ts': 'const check = ResponseError.prototype.isPrototypeOf',
        'apps/mobile/src/lib/h.ts': 'if (error instanceof ResponseError!) return',
      }),
      []
    )
  })
})
