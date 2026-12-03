// Learning path Step 122: Expo SDK 58 upgrade and live font-scale fix.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-122-expo-sdk-58-upgrade-and-live-font-scale-fix
// Learning path Step 111: Expo SDK 55 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-111-expo-sdk-55-upgrade
// Learning path Step 121: Expo SDK 57 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-121-expo-sdk-57-upgrade
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, test } from 'node:test'

import {
  expoSdkAlignmentProblems,
  repositoryAlignmentInput,
  satisfies,
} from './expo-sdk-alignment.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))

// A slice of expo@55.0.32 bundledNativeModules.json.
const bundled = {
  react: '19.2.0',
  'react-native': '0.83.10',
  'expo-router': '~55.0.18',
  'expo-location': '~55.1.15',
  '@expo/vector-icons': '^15.0.2',
}

function aligned() {
  return {
    manifest: {
      dependencies: {
        expo: '~55.0.32',
        react: '19.2.0',
        'react-native': '0.83.10',
        'expo-router': '~55.0.18',
        'expo-location': '~55.1.15',
        '@expo/vector-icons': '^15.0.2',
        'react-native-purchases': '^10.7.0',
      },
      devDependencies: { 'babel-preset-expo': '~55.0.12' },
    },
    bundled,
    installed: {
      expo: '55.0.32',
      react: '19.2.0',
      'react-native': '0.83.10',
      'expo-router': '55.0.20',
      'expo-location': '55.1.15',
      '@expo/vector-icons': '15.0.3',
      'react-native-purchases': '10.7.0',
      'babel-preset-expo': '55.0.12',
    },
  }
}

describe('Expo SDK alignment (6.15b AC1, D2)', () => {
  test('apps/mobile declares and installs every module at the version its SDK names', () => {
    assert.deepEqual(expoSdkAlignmentProblems(repositoryAlignmentInput(root)), [])
  })

  test('the SDK 57 screens listener exception accepts only exact 4.28.0', () => {
    const manifest = {
      dependencies: { expo: '~57.0.34', 'react-native-screens': '4.28.0' },
    }
    const bundled = { 'react-native-screens': '~4.26.0' }
    const installed = { expo: '57.0.34', 'react-native-screens': '4.28.0' }
    const input = { manifest, bundled, installed }
    assert.deepEqual(expoSdkAlignmentProblems(input), [])
    manifest.dependencies['react-native-screens'] = '~4.28.0'
    installed['react-native-screens'] = '4.28.1'
    assert.deepEqual(expoSdkAlignmentProblems(input), [
      'react-native-screens declares ~4.28.0; the CC-6.15d listener fix requires 4.28.0',
      'react-native-screens installed 4.28.1 is outside the CC-6.15d listener fix 4.28.0',
    ])
    manifest.dependencies['react-native-screens'] = '~4.26.0'
    installed['react-native-screens'] = '4.26.1'
    assert.equal(expoSdkAlignmentProblems(input).length, 2)
    manifest.dependencies.expo = '~58.0.0'
    installed.expo = '58.0.0'
    assert.deepEqual(expoSdkAlignmentProblems(input), [])
  })

  test('an aligned app has no problems, and libraries outside the SDK list float', () => {
    assert.deepEqual(expoSdkAlignmentProblems(aligned()), [])
  })

  test('a module left on its previous SDK range is caught', () => {
    const input = aligned()
    input.manifest.dependencies['expo-router'] = '~6.0.24'
    input.installed['expo-router'] = '6.0.24'
    assert.deepEqual(expoSdkAlignmentProblems(input), [
      'expo-router declares ~6.0.24; SDK 55 names ~55.0.18',
      'expo-router installed 6.0.24 is outside SDK 55 ~55.0.18',
    ])
  })

  test('a caret where the SDK pins a tilde is caught even when the install fits', () => {
    const input = aligned()
    input.manifest.dependencies['expo-location'] = '^55.1.15'
    assert.deepEqual(expoSdkAlignmentProblems(input), [
      'expo-location declares ^55.1.15; SDK 55 names ~55.1.15',
    ])
  })

  test('a lockfile that installs outside the SDK range is caught', () => {
    const input = aligned()
    input.installed['expo-router'] = '55.1.0'
    input.installed['react-native'] = '0.83.9'
    assert.deepEqual(expoSdkAlignmentProblems(input), [
      'expo-router installed 55.1.0 is outside SDK 55 ~55.0.18',
      'react-native installed 0.83.9 is outside SDK 55 0.83.10',
    ])
  })

  test('a missing install is caught', () => {
    const input = aligned()
    delete input.installed['expo-router']
    assert.deepEqual(expoSdkAlignmentProblems(input), ['expo-router is not installed'])
  })

  test('a prerelease expo or react-native is refused (F-00q)', () => {
    const input = aligned()
    input.installed.expo = '55.0.32-canary.1'
    input.installed['react-native'] = '0.83.10-rc.1'
    assert.deepEqual(expoSdkAlignmentProblems(input), [
      'installed expo 55.0.32-canary.1 is not a stable release',
      'react-native installed 0.83.10-rc.1 is outside SDK 55 0.83.10',
      'installed react-native 0.83.10-rc.1 is not a stable release',
      'babel-preset-expo declares 55.0.12; expo is 55.0.32-canary.1',
      'babel-preset-expo installed 55.0.12; expo is 55.0.32-canary.1',
    ])
  })

  test('an installed expo outside the declared range is caught', () => {
    const input = aligned()
    input.installed.expo = '54.0.36'
    input.installed['babel-preset-expo'] = '54.0.12'
    assert.deepEqual(expoSdkAlignmentProblems(input), [
      'installed expo 54.0.36 is outside the declared ~55.0.32',
      'babel-preset-expo declares 55.0.12; expo is 54.0.36',
    ])
  })

  test('babel-preset-expo on another SDK major is caught, declared or installed', () => {
    const input = aligned()
    input.manifest.devDependencies['babel-preset-expo'] = '54.0.12'
    input.installed['babel-preset-expo'] = '54.0.12'
    assert.deepEqual(expoSdkAlignmentProblems(input), [
      'babel-preset-expo declares 54.0.12; expo is 55.0.32',
      'babel-preset-expo installed 54.0.12; expo is 55.0.32',
    ])
  })

  test('a dependency of expo that the lockfile dropped or moved out of range is caught', () => {
    const input = aligned()
    input.expoDependencies = {
      'expo-modules-core': { range: '55.0.27', installed: undefined },
      'expo-asset': { range: '~55.0.20', installed: '55.1.0' },
      'expo-font': { range: '~55.0.8', installed: '55.0.9' },
      'whatwg-url-minimum': { range: '^0.1.2', installed: '0.1.9' },
      // a range form this check does not read is left to npm
      'some-tool': { range: '>=1.0.0', installed: '0.1.0' },
    }
    assert.deepEqual(expoSdkAlignmentProblems(input), [
      "expo-asset installed 55.1.0 is outside expo's ~55.0.20",
      'expo-modules-core, a dependency of expo, does not resolve from apps/mobile',
    ])
  })

  test('satisfies reads exact, tilde and caret like npm and rejects other forms', () => {
    assert.equal(satisfies('0.83.10', '0.83.10'), true)
    assert.equal(satisfies('0.83.11', '0.83.10'), false)
    assert.equal(satisfies('55.0.40', '~55.0.18'), true)
    assert.equal(satisfies('55.0.17', '~55.0.18'), false)
    assert.equal(satisfies('55.1.0', '~55.0.18'), false)
    assert.equal(satisfies('15.9.0', '^15.0.2'), true)
    assert.equal(satisfies('16.0.0', '^15.0.2'), false)
    assert.equal(satisfies('0.21.9', '^0.21.0'), true)
    assert.equal(satisfies('0.22.0', '^0.21.0'), false)
    assert.equal(satisfies('15.0.2-beta.1', '^15.0.2'), false)
    assert.equal(satisfies('55.0.1', '>=55.0.0'), null)
  })
})

// Story 6.15b decision 1 and review 8 (spec-6-15 D2, R2-07): a third-party native library moves
// only in a step that runs its gate. RevenueCat needs the D15 Test Store journey and PostHog the
// S4-06 Release capture, and neither runs while preview deploys are paused, so this step holds
// the resolutions main had. A lock regeneration once floated react-native-purchases to 10.16.2.
// The step that runs those gates moves these pins together with this list.
const HELD_RESOLUTIONS = {
  'react-native-purchases': '11.1.1',
  '@revenuecat/purchases-js': '1.78.1',
  '@revenuecat/purchases-js-hybrid-mappings': '20.16.0',
  '@revenuecat/purchases-typescript-internal': '20.16.0',
  'posthog-react-native': '4.36.1',
}

test('the lockfile holds every gated native library at its held version, in one copy', () => {
  const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'))
  for (const [name, version] of Object.entries(HELD_RESOLUTIONS)) {
    const copies = Object.entries(lock.packages)
      .filter(([location]) => location.endsWith(`node_modules/${name}`))
      .map(([, entry]) => entry.version)
    assert.deepEqual(copies, [version], name)
  }
})
