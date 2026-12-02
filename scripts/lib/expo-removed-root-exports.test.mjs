// Learning path Step 119: Expo SDK 56 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-119-expo-sdk-56-upgrade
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
  caught(
    'a root stub destructured from a require, renamed',
    "const { copyAsync: copy } = require('expo-file-system')",
    /destructures copyAsync from the expo-file-system root/
  )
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
  test('a file that does not import the root is not read', () => {
    assert.deepEqual(floatingRelocationProblems({ 'd.ts': 'list.copy(x)' }), [])
  })
})
