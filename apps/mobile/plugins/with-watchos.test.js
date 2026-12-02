// Learning path Step 24: watchOS glance companion app and complications.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-24-watchos-glance-companion-app-and-complications
// Learning path Step 119: Expo SDK 56 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-119-expo-sdk-56-upgrade
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const test = require('node:test')
const xcode = require('xcode')
const {
  assertCommand,
  createExpoPrebuildFixture,
  mobileRoot,
  runExpoPrebuild,
} = require('./prebuild-test-helpers')

function findTarget(project, targetName) {
  return Object.entries(project.pbxNativeTargetSection()).find(
    ([uuid, target]) =>
      !uuid.endsWith('_comment') && String(target.name).replaceAll('"', '') === targetName
  )?.[1]
}

/** Runs one step and records how long it took, so a slow runner shows which step it was. */
function timed(t, label, run) {
  const started = performance.now()
  const result = run()
  t.diagnostic(`${label}: ${Math.round(performance.now() - started)} ms`)
  return result
}

/**
 * Whether the native watchOS builds run on this host. They need macOS and Xcode; elsewhere they
 * are left out. The nightly macOS job that owns this suite (watchos-native.yml) sets
 * WATCHOS_REQUIRE_BUILD=1, and there a host that would leave them out is a failure, never a
 * silent pass.
 */
function nativeBuildsRun({ platform = process.platform, env = process.env } = {}) {
  if (platform === 'darwin') return true
  if (env.WATCHOS_REQUIRE_BUILD === '1')
    assert.fail(
      `WATCHOS_REQUIRE_BUILD=1, but the native watchOS builds need macOS and this host is ${platform}`
    )
  return false
}

/** With WATCHOS_REQUIRE_BUILD=1, both native builds must have run, in order. */
function assertNativeBuildsRan(builds, env = process.env) {
  if (env.WATCHOS_REQUIRE_BUILD !== '1') return
  assert.deepEqual(
    builds,
    ['WatchWidget', 'WatchApp'],
    'WATCHOS_REQUIRE_BUILD=1 requires the WatchWidget complication and WatchApp builds to run'
  )
}

/** One generated watch target built for the watchOS simulator, timed under its name. */
function buildWatchTarget(t, fixtureRoot, target, label) {
  assertCommand(
    timed(t, label, () =>
      spawnSync(
        'xcodebuild',
        [
          '-project',
          path.join(fixtureRoot, 'ios/CoutureCast.xcodeproj'),
          '-target',
          target,
          '-configuration',
          'Debug',
          '-sdk',
          'watchsimulator',
          '-destination',
          'generic/platform=watchOS Simulator',
          `SYMROOT=${path.join(fixtureRoot, 'build/products')}`,
          `OBJROOT=${path.join(fixtureRoot, 'build/intermediates')}`,
          'CODE_SIGNING_ALLOWED=NO',
          'build',
          '-quiet',
        ],
        { encoding: 'utf8', timeout: 300_000 }
      )
    ),
    `Generated ${target} target build failed`
  )
}

test('WATCHOS_REQUIRE_BUILD=1 turns a left-out native build into a failure', () => {
  const required = { WATCHOS_REQUIRE_BUILD: '1' }
  assert.throws(
    () => nativeBuildsRun({ platform: 'linux', env: required }),
    /WATCHOS_REQUIRE_BUILD=1, but the native watchOS builds need macOS/
  )
  assert.equal(nativeBuildsRun({ platform: 'linux', env: {} }), false)
  assert.equal(nativeBuildsRun({ platform: 'darwin', env: required }), true)
  // A build branch that no longer runs, or runs only one target, fails under the flag.
  assert.throws(() => assertNativeBuildsRan([], required), /requires the WatchWidget/)
  assert.throws(
    () => assertNativeBuildsRan(['WatchApp'], required),
    /requires the WatchWidget/
  )
  assert.doesNotThrow(() => assertNativeBuildsRan(['WatchWidget', 'WatchApp'], required))
  assert.doesNotThrow(() => assertNativeBuildsRan([], {}))
})

function buildPhaseFiles(project, target, sectionName) {
  const phases = project.hash.project.objects[sectionName] ?? {}
  const buildFiles = project.pbxBuildFileSection()
  return target.buildPhases.flatMap((reference) => {
    const phase = phases[reference.value]
    return (phase?.files ?? []).map((file) => buildFiles[file.value]?.fileRef_comment)
  })
}

test(
  'clean Expo prebuild generates watchOS app and complication targets',
  // The native builds are most of it: 37 to 103 s on a macos-15 runner (3 cores, Xcode 16.4),
  // measured 2026-11-11. The nightly job in watchos-native.yml runs this suite.
  { timeout: 360_000 },
  (t) => {
    const fixtureRoot = createExpoPrebuildFixture(t, {
      prefix: 'couture-watchos-prebuild-',
    })

    const appJsonPath = path.join(fixtureRoot, 'app.json')
    const appJson = JSON.parse(fs.readFileSync(appJsonPath, 'utf8'))
    // Add existing entitlements to verify merging
    appJson.expo.ios.entitlements = {
      'com.apple.security.application-groups': ['group.existing.integration'],
    }
    fs.writeFileSync(appJsonPath, `${JSON.stringify(appJson, null, 2)}\n`)

    assertCommand(
      timed(t, 'initial prebuild', () => runExpoPrebuild(fixtureRoot)),
      'Initial Expo prebuild failed'
    )
    assertCommand(
      timed(t, 'repeated prebuild', () => runExpoPrebuild(fixtureRoot)),
      'Repeated Expo prebuild failed'
    )

    const projectPath = path.join(
      fixtureRoot,
      'ios/CoutureCast.xcodeproj/project.pbxproj'
    )
    const xcodeProject = fs.readFileSync(projectPath, 'utf8')
    const parsedProject = xcode.project(projectPath)
    parsedProject.parseSync()

    // Check watch targets and file linking
    assert.match(xcodeProject, /WatchApp\.swift in Sources/)
    assert.match(xcodeProject, /WatchContentView\.swift in Sources/)
    assert.match(xcodeProject, /WatchConnectivityManager\.swift in Sources/)
    assert.match(xcodeProject, /WatchWidgetData\.swift in Sources/)
    assert.match(xcodeProject, /WatchComplication\.swift in Sources/)
    assert.match(xcodeProject, /WatchComplicationData\.swift in Sources/)
    assert.match(xcodeProject, /SpaceGrotesk-WatchApp\.ttf in Resources/)
    assert.match(xcodeProject, /SpaceGrotesk-WatchWidget\.ttf in Resources/)
    assert.match(xcodeProject, /WatchConnectivity\.framework in Frameworks/)

    const mainTarget = findTarget(parsedProject, 'CoutureCast')
    const watchAppTarget = findTarget(parsedProject, 'WatchApp')
    const watchWidgetTarget = findTarget(parsedProject, 'WatchWidget')
    assert.ok(mainTarget)
    assert.ok(watchAppTarget)
    assert.ok(watchWidgetTarget)

    // Story 6.15c AC2 (spec-6-15 D4, CX-08; learning path Step 119): SDK 56 raises the iOS floor
    // to 16.4 for the app and its widget; the watch app and watch widget keep watchOS 9.0, and the
    // iOS floor never reaches them.
    const sectionSettings = parsedProject.pbxXCBuildConfigurationSection()
    const settingsOf = (target) =>
      parsedProject
        .pbxXCConfigurationList()
        [
          target.buildConfigurationList
        ].buildConfigurations.map((reference) => sectionSettings[reference.value].buildSettings)
    for (const [name, target] of [
      ['CoutureCast', mainTarget],
      ['OutfitWidget', findTarget(parsedProject, 'OutfitWidget')],
    ]) {
      assert.ok(target, `${name} target missing`)
      const floors = settingsOf(target).map((settings) =>
        String(settings.IPHONEOS_DEPLOYMENT_TARGET).replace(/"/g, '')
      )
      assert.ok(floors.length > 0)
      assert.deepEqual([...new Set(floors)], ['16.4'], `${name} iOS floor`)
    }
    for (const [name, target] of [
      ['WatchApp', watchAppTarget],
      ['WatchWidget', watchWidgetTarget],
    ]) {
      const settings = settingsOf(target)
      assert.ok(settings.length > 0)
      assert.deepEqual(
        [...new Set(settings.map((row) => String(row.WATCHOS_DEPLOYMENT_TARGET)))],
        ['9.0'],
        `${name} watchOS floor`
      )
      assert.ok(
        settings.every((row) => row.IPHONEOS_DEPLOYMENT_TARGET === undefined),
        `${name} must not carry an iOS floor`
      )
    }
    const podfile = fs.readFileSync(path.join(fixtureRoot, 'ios/Podfile'), 'utf8')
    assert.match(podfile, /Gem::Version\.new\('16\.4'\)/)
    assert.match(podfile, /\['IPHONEOS_DEPLOYMENT_TARGET'\] = '16\.4'/)

    const targetDependencies =
      parsedProject.hash.project.objects.PBXTargetDependency ?? {}
    const watchDependencyNames = watchAppTarget.dependencies.map(
      (dependency) => targetDependencies[dependency.value]?.target_comment
    )
    assert.ok(
      watchDependencyNames.some((name) => String(name).includes('WatchWidget')),
      JSON.stringify(watchDependencyNames)
    )

    const mainEmbeds = buildPhaseFiles(
      parsedProject,
      mainTarget,
      'PBXCopyFilesBuildPhase'
    )
    assert.ok(mainEmbeds.includes('OutfitWidget.appex'))
    assert.ok(mainEmbeds.includes('WatchApp.app'))
    assert.ok(!mainEmbeds.includes('WatchWidget.appex'))

    const watchEmbeds = buildPhaseFiles(
      parsedProject,
      watchAppTarget,
      'PBXCopyFilesBuildPhase'
    )
    assert.deepEqual(
      watchEmbeds.filter((file) => file === 'WatchWidget.appex'),
      ['WatchWidget.appex']
    )

    const watchAppResources = buildPhaseFiles(
      parsedProject,
      watchAppTarget,
      'PBXResourcesBuildPhase'
    )
    const watchWidgetResources = buildPhaseFiles(
      parsedProject,
      watchWidgetTarget,
      'PBXResourcesBuildPhase'
    )
    assert.deepEqual(
      watchAppResources.filter((file) => file === 'SpaceGrotesk-WatchApp.ttf'),
      ['SpaceGrotesk-WatchApp.ttf']
    )
    assert.deepEqual(
      watchWidgetResources.filter((file) => file === 'SpaceGrotesk-WatchWidget.ttf'),
      ['SpaceGrotesk-WatchWidget.ttf']
    )

    // Check app groups merged defensively in main entitlements plist
    const mainEntitlements = fs.readFileSync(
      path.join(fixtureRoot, 'ios/CoutureCast/CoutureCast.entitlements'),
      'utf8'
    )
    assert.match(mainEntitlements, /group\.existing\.integration/)
    assert.match(mainEntitlements, /group\.com\.couturecast\.app/)
    assert.match(mainEntitlements, /group\.com\.couturecast\.app\.watch/)

    // Check target directories and files exist
    assert.ok(fs.existsSync(path.join(fixtureRoot, 'ios/WatchApp/WatchApp.swift')))
    assert.ok(
      fs.existsSync(path.join(fixtureRoot, 'ios/WatchApp/WatchContentView.swift'))
    )
    assert.ok(
      fs.existsSync(path.join(fixtureRoot, 'ios/WatchApp/WatchConnectivityManager.swift'))
    )
    assert.ok(fs.existsSync(path.join(fixtureRoot, 'ios/WatchApp/WatchWidgetData.swift')))
    assert.ok(
      fs.existsSync(path.join(fixtureRoot, 'ios/WatchApp/SpaceGrotesk-WatchApp.ttf'))
    )
    assert.ok(fs.existsSync(path.join(fixtureRoot, 'ios/WatchApp/WatchApp-Info.plist')))
    assert.ok(fs.existsSync(path.join(fixtureRoot, 'ios/WatchApp/WatchApp.entitlements')))
    assert.ok(
      fs.existsSync(path.join(fixtureRoot, 'ios/WatchWidget/WatchComplication.swift'))
    )
    assert.ok(
      fs.existsSync(path.join(fixtureRoot, 'ios/WatchWidget/WatchComplicationData.swift'))
    )
    assert.ok(
      fs.existsSync(
        path.join(fixtureRoot, 'ios/WatchWidget/SpaceGrotesk-WatchWidget.ttf')
      )
    )
    assert.ok(
      fs.existsSync(path.join(fixtureRoot, 'ios/WatchWidget/WatchWidget-Info.plist'))
    )
    assert.ok(
      fs.existsSync(path.join(fixtureRoot, 'ios/WatchWidget/WatchWidget.entitlements'))
    )

    const builds = []
    if (nativeBuildsRun()) {
      // Both targets build with their real settings: the complication as an extension
      // (APPLICATION_EXTENSION_API_ONLY) and both at the watchOS 9 deployment target, so
      // separate swiftc type-checks only paid for the SDK modules twice more. Each pass compiles
      // cold on a fresh host: 12 to 28 s apiece on a macos-15 runner, measured 2026-11-11. The
      // complication builds first and WatchApp, which depends on it, reuses its products, so the
      // log names each build with its own duration.
      buildWatchTarget(t, fixtureRoot, 'WatchWidget', 'WatchWidget complication build')
      builds.push('WatchWidget')
      buildWatchTarget(t, fixtureRoot, 'WatchApp', 'WatchApp build')
      builds.push('WatchApp')
    }
    assertNativeBuildsRan(builds)
  }
)

test('watch payload and transfer support pass native behavior tests', (t) => {
  if (!nativeBuildsRun()) {
    t.skip('Swift behavior tests require macOS')
    return
  }

  const testDirectory = fs.mkdtempSync(
    path.join(os.tmpdir(), 'couture-watchos-swift-tests-')
  )
  t.after(() => {
    assert.match(testDirectory, /couture-watchos-swift-tests-/)
    fs.rmSync(testDirectory, { recursive: true, force: true })
  })

  const watchDataBinary = path.join(testDirectory, 'watch-data-tests')
  assertCommand(
    spawnSync(
      'xcrun',
      [
        'swiftc',
        path.join(mobileRoot, 'targets/watchos/WatchWidgetData.swift'),
        path.join(mobileRoot, 'targets/watchos/WatchWidgetDataTests.swift'),
        '-o',
        watchDataBinary,
      ],
      { encoding: 'utf8', timeout: 50_000 }
    ),
    'Watch data behavior test compilation failed'
  )
  assertCommand(
    spawnSync(watchDataBinary, [], { encoding: 'utf8', timeout: 10_000 }),
    'Watch data behavior tests failed'
  )

  const syncSupportBinary = path.join(testDirectory, 'watch-sync-tests')
  assertCommand(
    spawnSync(
      'xcrun',
      [
        'swiftc',
        path.join(mobileRoot, 'targets/widgets/WatchSyncSupport.swift'),
        path.join(mobileRoot, 'targets/widgets/WatchSyncSupportTests.swift'),
        '-o',
        syncSupportBinary,
      ],
      { encoding: 'utf8', timeout: 50_000 }
    ),
    'Watch transfer behavior test compilation failed'
  )
  assertCommand(
    spawnSync(syncSupportBinary, [], {
      encoding: 'utf8',
      timeout: 10_000,
    }),
    'Watch transfer behavior tests failed'
  )
})
