// Learning path Step 119: Expo SDK 56 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-119-expo-sdk-56-upgrade
// Learning path Step 121: Expo SDK 57 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-121-expo-sdk-57-upgrade
//
// Story 6.15c AC2 (T4, T5): no mobile code calls a root export that SDK 56 left as a throwing
// stub. Each control reintroduces one such call and must be caught.
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  floatingRelocationProblems,
  installedRemovedNames,
  readMobileSources,
  removedRootNames,
  removedRootProblems,
  rootReceivers,
} from './expo-removed-root-exports.mjs'

const removed = installedRemovedNames()

describe('no call of a removed Expo root export', () => {
  test('the installed packages declare their throwing root stubs', () => {
    assert.ok(removed['expo-media-library'].includes('saveToLibraryAsync'))
    assert.ok(removed['expo-file-system'].includes('copyAsync'))
  })

  test('the committed mobile sources pass', () => {
    assert.deepEqual(removedRootProblems(readMobileSources(), removed), [])
  })

  test('the reader takes every declared function', () => {
    assert.deepEqual(
      removedRootNames(
        'export declare function saveToLibraryAsync(localUri: string): Promise<void>;\n' +
          'export declare function getAssetsAsync(): Promise<void>;'
      ),
      ['saveToLibraryAsync', 'getAssetsAsync']
    )
  })

  const caught = (title, text, expected) =>
    test(`${title} is caught`, () => {
      const problems = removedRootProblems({ 'save.ts': text }, removed)
      assert.ok(
        problems.some((p) => expected.test(p)),
        problems.join('\n') || 'nothing caught'
      )
    })

  caught(
    'the SDK 55 Android save through a dynamic root import',
    "const MediaLibrary = await import('expo-media-library')\nawait MediaLibrary.saveToLibraryAsync(fileUri)",
    /save\.ts:2: calls saveToLibraryAsync on a expo-media-library root import/
  )
  caught(
    'a named import of a root stub',
    "import { saveToLibraryAsync } from 'expo-media-library'",
    /imports saveToLibraryAsync from the expo-media-library root/
  )
  caught(
    'a file-system copy through the root',
    "import * as FileSystem from 'expo-file-system'\nawait FileSystem.copyAsync({ from, to })",
    /calls copyAsync on a expo-file-system root import/
  )

  caught(
    'a root stub destructured from a dynamic import (review L2)',
    "const { saveToLibraryAsync } = await import('expo-media-library')\nawait saveToLibraryAsync(uri)",
    /destructures saveToLibraryAsync from the expo-media-library root/
  )
  // CodeRabbit (PR 350): the enclosing function's brace is not part of the destructuring.
  caught(
    'a root stub destructured inside a function',
    "async function save(uri) {\n  const { saveToLibraryAsync } = await import('expo-media-library')\n  await saveToLibraryAsync(uri)\n}",
    /destructures saveToLibraryAsync from the expo-media-library root/
  )
  caught(
    'a root stub destructured from a require, renamed',
    "const { copyAsync: copy } = require('expo-file-system')",
    /destructures copyAsync from the expo-file-system root/
  )
  // CodeRabbit (PR 350): a call split across lines is still a call.
  caught(
    'a root call split across lines',
    "import * as MediaLibrary from 'expo-media-library'\nawait MediaLibrary.saveToLibraryAsync\n  (uri)",
    /save\.ts:2: calls saveToLibraryAsync on a expo-media-library root import \(MediaLibrary\)/
  )
  caught(
    'a root call through a default import',
    "import MediaLibrary from 'expo-media-library'\nMediaLibrary?.saveToLibraryAsync(uri)",
    /calls saveToLibraryAsync on a expo-media-library root import/
  )
  // CodeRabbit (PR 350): only a receiver bound to the root counts; a legacy alias beside a root
  // import stays valid.
  test('a legacy receiver beside a root import passes', () => {
    assert.deepEqual(
      removedRootProblems(
        {
          'mixed.ts': [
            "import { Asset } from 'expo-media-library'",
            "import * as Legacy from 'expo-media-library/legacy'",
            'await Asset.create(fileUri)',
            'await Legacy.saveToLibraryAsync(fileUri)',
          ].join('\n'),
        },
        { 'expo-media-library': ['saveToLibraryAsync'] }
      ),
      []
    )
  })
  test('root receivers are the namespace, default, dynamic and require bindings only', () => {
    const text = [
      "import * as A from 'expo-file-system'",
      "import B, { File } from 'expo-file-system'",
      "const C = await import('expo-file-system')",
      "const D = require('expo-file-system')",
      "import * as L from 'expo-file-system/legacy'",
    ].join('\n')
    assert.deepEqual(rootReceivers(text, 'expo-file-system'), ['A', 'B', 'C', 'D'])
  })
  test('the legacy and next entry points, and the new API, pass', () => {
    assert.deepEqual(
      removedRootProblems(
        {
          'a.ts':
            "import * as FileSystem from 'expo-file-system/legacy'\nawait FileSystem.copyAsync({ from, to })",
          'b.ts':
            "import { Asset } from 'expo-media-library'\nawait Asset.create(fileUri)",
          'c.ts':
            "import * as L from 'expo-media-library/legacy'\nawait L.saveToLibraryAsync(uri)",
        },
        removed
      ),
      []
    )
  })

  test('a spec mock that defines a stub as throwing is no call', () => {
    assert.deepEqual(
      removedRootProblems(
        {
          's.spec.ts':
            "vi.mock('expo-media-library', () => ({\n  saveToLibraryAsync: () => {\n    throw new Error('removed')\n  },\n}))",
        },
        removed
      ),
      []
    )
  })
})

describe('file-system copy and move are awaited (T5)', () => {
  test('the committed mobile sources pass', () => {
    assert.deepEqual(floatingRelocationProblems(readMobileSources()), [])
  })

  const root = "import { File, Paths } from 'expo-file-system'\n"
  test('a floating copy is caught', () => {
    assert.match(
      floatingRelocationProblems({
        'a.ts': `${root}source.copy(new File(Paths.cache, 'x'))`,
      }).join(),
      /a\.ts:2: copy\(\) is not awaited or returned/
    )
  })
  test('a floating move is caught', () => {
    assert.match(
      floatingRelocationProblems({ 'b.ts': `${root}  file.move(target)` }).join(),
      /b\.ts:2: move\(\) is not awaited or returned/
    )
  })
  test('awaited, returned and arrow-returned calls pass', () => {
    assert.deepEqual(
      floatingRelocationProblems({
        'c.ts': `${root}await file.copy(target)\nreturn file.move(target)\nconst run = () => file.copy(target)`,
      }),
      []
    )
  })
  test('awaited and returned Promise chains observe the relocation', () => {
    const source = `${root}await file.copy(target).catch(onError)
return file.move(target).then(record).finally(cleanup)
const run = () => file.copy(target).finally(cleanup)`
    assert.deepEqual(floatingRelocationProblems({ 'observed.ts': source }), [])
  })
  test('an unobserved chain still reports the original relocation', () => {
    const chain = 'file.move(target).then(record).catch(onError).finally(cleanup)'
    assert.deepEqual(floatingRelocationProblems({ 'floating.ts': root + chain }), [
      `floating.ts:2: move() is not awaited or returned: ${chain}`,
    ])
  })
  // CodeRabbit (PR 350): each call is judged in its own statement.
  test('an awaited copy does not clear a floating move on the same line', () => {
    assert.deepEqual(
      floatingRelocationProblems({ 'e.ts': `${root}await file.copy(a); file.move(b)` }),
      ['e.ts:2: move() is not awaited or returned: await file.copy(a); file.move(b)']
    )
    assert.deepEqual(
      floatingRelocationProblems({
        'f.ts': `${root}await file.copy(a); await file.move(b)`,
      }),
      []
    )
  })
  test('the comma operator only forwards its final result to await or return', () => {
    const source = `${root}await (await file.copy(a), file.move(b))\nreturn (file.copy(c), file.move(d))`
    assert.deepEqual(floatingRelocationProblems({ 'comma.ts': source }), [
      'comma.ts:3: copy() is not awaited or returned: return (file.copy(c), file.move(d))',
    ])
  })
  test('accepts a returned short circuit or a consumed Promise aggregate', () => {
    const source = `${root}return shouldMove && file.move(target)\nawait Promise.all([a.copy(b), b.move(c)])\nreturn Promise.allSettled([a.copy(b)])`
    assert.deepEqual(floatingRelocationProblems({ 'consumed.ts': source }), [])
  })
  test('rejects relocation promises lost in truth tests, arrays or floating aggregates', () => {
    const cases = [
      'return file.move(target) && true',
      'await [file.copy(target)]',
      'await file.move(target).then',
      'Promise.all([file.move(target)])',
      'await Promise.race([file.copy(target)])',
    ]
    for (const code of cases) {
      assert.equal(
        floatingRelocationProblems({ 'floating.ts': `${root}${code}` }).length,
        1
      )
    }
  })
  test('a file that does not import the root is not read', () => {
    assert.deepEqual(floatingRelocationProblems({ 'd.ts': 'list.copy(x)' }), [])
  })
})
