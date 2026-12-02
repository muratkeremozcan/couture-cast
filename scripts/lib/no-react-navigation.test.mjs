// Learning path Step 119: Expo SDK 56 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-119-expo-sdk-56-upgrade
//
// Story 6.15c AC2 (T1): after the expo-router codemod nothing in the mobile app names
// `@react-navigation/`. Each control puts one kind of reference back and must be caught.
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  MOBILE,
  readMobile,
  reactNavigationProblems,
  sourceFiles,
} from './no-react-navigation.mjs'

const repo = readMobile()

describe('the mobile app names no @react-navigation package', () => {
  test('the committed mobile sources and manifest pass', () => {
    assert.deepEqual(reactNavigationProblems(repo.files, repo.manifest), [])
  })

  test('the scan reads the app, its tests, test utilities, plugins, modules and root config', () => {
    const files = sourceFiles()
    for (const expected of [
      `${MOBILE}/app/_layout.tsx`,
      `${MOBILE}/components/share-card-tab-heading.test.tsx`,
      `${MOBILE}/src/test-utils/fold-band.tsx`,
      `${MOBILE}/src/screens/root-layout-startup.test.tsx`,
      `${MOBILE}/src/theme/theme-context.tsx`,
      `${MOBILE}/plugins/with-watchos.js`,
      `${MOBILE}/vitest.config.ts`,
    ])
      assert.ok(files.includes(expected), `${expected} is not scanned`)
    assert.ok(!files.some((file) => file.includes('node_modules')))
  })

  const caught = (title, files, manifest, expected) =>
    test(`${title} is caught`, () => {
      const problems = reactNavigationProblems(files, manifest ?? { dependencies: {} })
      assert.ok(
        problems.some((problem) => expected.test(problem)),
        problems.join('\n') || 'nothing caught'
      )
    })

  caught(
    'an import left in a test utility',
    {
      'src/test-utils/fold-band.tsx':
        "import { DefaultTheme } from '@react-navigation/native'",
    },
    null,
    /fold-band\.tsx:1: import/
  )
  caught(
    'a vi.mock of the package',
    { 'a.test.tsx': "x\nvi.mock('@react-navigation/native', () => ({}))" },
    null,
    /a\.test\.tsx:2: vi\.mock/
  )
  caught(
    'a require',
    { 'b.js': "const nav = require('@react-navigation/elements')" },
    null,
    /b\.js:1/
  )
  caught(
    'a dynamic import',
    { 'c.ts': "await import('@react-navigation/bottom-tabs')" },
    null,
    /c\.ts:1/
  )
  caught(
    'a comment that still points at the package',
    { 'theme-context.tsx': '// imports ThemeProvider from `@react-navigation/native`' },
    null,
    /theme-context\.tsx:1/
  )
  caught(
    'a declared dependency',
    {},
    { dependencies: { '@react-navigation/native': '^7.1.8' } },
    /dependencies: @react-navigation\/native/
  )
  caught(
    'a dev dependency',
    {},
    { devDependencies: { '@react-navigation/elements': '2.0.0' } },
    /devDependencies/
  )

  test('the new import path passes', () => {
    assert.deepEqual(
      reactNavigationProblems(
        {
          'app/_layout.tsx':
            "import { ThemeProvider } from 'expo-router/react-navigation'",
        },
        { dependencies: { 'expo-router': '~56.2.22' } }
      ),
      []
    )
  })
})
