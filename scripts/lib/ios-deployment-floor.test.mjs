// Learning path Step 119: Expo SDK 56 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-119-expo-sdk-56-upgrade
//
// Story 6.15c AC2 (T2): every iOS floor we own is 16.4 and the watch floor stays 9.0. Each control
// breaks one floor and must be caught.
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  IOS_FLOOR,
  floorProblems,
  moduleManifests,
  packageIos,
  podspecIos,
  readFloors,
} from './ios-deployment-floor.mjs'

const repo = readFloors()
const fresh = () => JSON.parse(JSON.stringify(repo))
const firstKey = (record) => Object.keys(record)[0]

describe('iOS 16.4 floors, watchOS 9.0 kept', () => {
  test('the committed floors pass', () => {
    assert.deepEqual(floorProblems(repo), [])
  })

  test('the glob finds all five module podspecs and their Swift packages', () => {
    const { podspecs, packages } = moduleManifests()
    assert.deepEqual(podspecs.map((file) => file.split('/').pop()).sort(), [
      'AccessibilityFocus.podspec',
      'ShareCardFaceRenderer.podspec',
      'ShareCardNativeShare.podspec',
      'ShareCardPhotoSave.podspec',
      'TextLayoutProbe.podspec',
    ])
    assert.ok(packages.length >= 4, packages.join('\n'))
  })

  test('the readers parse both declaration styles', () => {
    assert.deepEqual(podspecIos("  s.platforms      = { :ios => '16.4' }"), ['16.4'])
    assert.deepEqual(podspecIos("s.platforms = { :ios => '16.4', :tvos => '16.4' }"), [
      '16.4',
    ])
    assert.deepEqual(packageIos('platforms: [.macOS(.v13), .iOS("16.4")],'), ['16.4'])
    assert.deepEqual(packageIos('platforms: [.iOS(.v16)],'), ['16'])
    assert.deepEqual(packageIos('platforms: [.iOS(.v16_4)],'), ['16.4'])
  })

  const caught = (title, expected, change) =>
    test(`${title} is caught`, () => {
      const sources = fresh()
      change(sources)
      const problems = floorProblems(sources)
      assert.ok(
        problems.some((problem) => expected.test(problem)),
        problems.join('\n') || 'nothing caught'
      )
    })

  caught('one podspec left at 15.1', /podspec: s\.platforms iOS \["15\.1"\]/, (s) => {
    const file = firstKey(s.podspecs)
    s.podspecs[file] = s.podspecs[file].replace(`'${IOS_FLOOR}'`, "'15.1'")
  })
  caught('a podspec with no platforms line', /podspec: s\.platforms iOS \[\]/, (s) => {
    const file = firstKey(s.podspecs)
    s.podspecs[file] = s.podspecs[file].replace(/s\.platforms[^\n]*/, '')
  })
  caught('a new module podspec that keeps 15.1', /NewModule\.podspec/, (s) => {
    s.podspecs['apps/mobile/modules/new/ios/NewModule.podspec'] =
      "s.platforms = { :ios => '15.1' }"
  })
  caught(
    'a Swift package on .v16, which is 16.0',
    /Package\.swift: platforms \.iOS \["16"\]/,
    (s) => {
      const file = firstKey(s.packages)
      s.packages[file] = s.packages[file].replace(/\.iOS\([^)]*\)/, '.iOS(.v16)')
    }
  )
  caught('the Pods floor compare left at 15.1', /with-supported-ios-target\.js/, (s) => {
    s.podPlugin = s.podPlugin.replace(
      `Gem::Version.new('${IOS_FLOOR}')`,
      "Gem::Version.new('15.1')"
    )
  })
  caught('the Pods floor written as 15.1', /with-supported-ios-target\.js/, (s) => {
    s.podPlugin = s.podPlugin.replace(
      `['IPHONEOS_DEPLOYMENT_TARGET'] = '${IOS_FLOOR}'`,
      "['IPHONEOS_DEPLOYMENT_TARGET'] = '15.1'"
    )
  })
  caught(
    'the watch app raised to 16.4',
    /with-watchos\.js: watch app and watch widget floors/,
    (s) => {
      s.watchPlugin = s.watchPlugin.replace(
        "'9.0',\n    'watchos'",
        "'16.4',\n    'watchos'"
      )
    }
  )
})
