// Learning path Step 55: Expo SDK 58 upgrade for live font-scale layout.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-55-expo-sdk-58-upgrade-for-live-font-scale-layout
// Learning path Step 119: Expo SDK 56 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-119-expo-sdk-56-upgrade
// Learning path Step 121: Expo SDK 57 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-121-expo-sdk-57-upgrade
//
// S2-08 and S3-02 (D12, R2-06, R3-02): deploy-mobile refuses a production build from SDK 56
// until a committed measurement artifact on the current SDK clears the hold.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { parse } from 'yaml'

import {
  evaluateReleaseHold,
  growthProblem,
  readReleaseHold,
} from './mobile-release-hold.mjs'

/** A repository where the candidate and HEAD are SDK 57 and the control is SDK 55. */
function fakeGit(overrides = {}) {
  const trees = {
    HEAD: { expo: '~57.0.33', lock: '57.0.33', native: '0.86.3' },
    ['a'.repeat(40)]: { expo: '~57.0.33', lock: '57.0.33', native: '0.86.3' },
    ['d'.repeat(40)]: { expo: '~55.0.32', lock: '55.0.32', native: '0.83.6' },
  }
  return {
    tracked: () => true,
    commitExists: (commit) => commit in trees,
    show: (revision, file) => {
      const tree = trees[revision]
      if (!tree) return null
      return file === 'apps/mobile/package.json'
        ? JSON.stringify({ dependencies: { expo: tree.expo } })
        : lockfile(tree.lock, tree.native)
    },
    isAncestorOfHead: () => true,
    ...overrides,
  }
}

/** `engine` overrides one package's version; null leaves it out of the lockfile. */
const lockfile = (expo, native, engine = {}) => {
  const versions = {
    expo,
    'react-native': native,
    'react-native-reanimated': '4.7.1',
    'react-native-worklets': '0.13.0',
    ...engine,
  }
  return JSON.stringify({
    packages: Object.fromEntries(
      Object.entries(versions)
        .filter(([, version]) => version)
        .map(([name, version]) => [`node_modules/${name}`, { version }])
    ),
  })
}
const EVIDENCE = '_bmad-output/implementation-artifacts/story-6-15/memory/sdk-57.json'
const releasing = (engine) => {
  const git = fakeGit()
  return {
    ...git,
    show: (revision, file) =>
      revision === 'HEAD' && file === 'package-lock.json'
        ? lockfile('57.0.33', '0.86.3', engine)
        : git.show(revision, file),
  }
}
const repositoryRoot = path.resolve(fileURLToPath(new URL('../..', import.meta.url)))
const releaseCommand = 'scripts/ci/mobile-release-hold.mjs'
const hold = (...lifts) => ({
  heldFrom: 56,
  reason: 'Hermes V1 memory regression with Worklets and Reanimated',
  lifts,
})
const measured = (peakMb, settledMb) => ({ peakMb, settledMb })
const androidRelease = (value) => ({
  artifactDigest: value.repeat(64),
  installedDigest: value.repeat(64),
  debuggable: false,
})
const iosRelease = (value) => ({
  artifactDigest: value.repeat(64),
  installedDigest: value.repeat(64),
  localNetworkKeys: [],
  executableDigest: '1'.repeat(64),
  installedExecutableDigest: '1'.repeat(64),
  bundleDigest: '2'.repeat(64),
  installedBundleDigest: '2'.repeat(64),
})
function artifact(overrides = {}) {
  return {
    sdk: 57,
    expoVersion: '57.0.33',
    measuredAt: '2026-11-25T15:00:00Z',
    build: { commit: 'a'.repeat(40), android: 'b'.repeat(64), ios: 'c'.repeat(64) },
    control: { sdk: 55, expoVersion: '55.0.32', commit: 'd'.repeat(40) },
    release: {
      android: { control: androidRelease('d'), candidate: androidRelease('b') },
      ios: { control: iosRelease('e'), candidate: iosRelease('c') },
    },
    android: { control: measured(300, 240), candidate: measured(309, 244) },
    ios: { control: measured(280, 210), candidate: measured(290, 214) },
    ...overrides,
  }
}
const sdk56 = { expoRange: '~56.0.24', expoVersion: '56.0.24' }
const sdk57 = { expoRange: '~57.0.33', expoVersion: '57.0.33' }
const verdict = (lifted, context = sdk57, git = fakeGit()) =>
  evaluateReleaseHold({
    hold: hold(EVIDENCE),
    ...context,
    git,
    readArtifact: (relative) => (relative === EVIDENCE ? lifted : null),
  })

describe('evaluateReleaseHold', () => {
  test('SDK 57 requires matching Release receipts for both installed artifacts on each platform', () => {
    assert.match(
      verdict(artifact({ release: undefined })).reason,
      /android candidate Release receipt/
    )
    for (const platform of ['android', 'ios']) {
      const original = artifact()
      const release = structuredClone(original.release)
      if (platform === 'android') release.android.control.debuggable = true
      else release.ios.control.installedBundleDigest = 'f'.repeat(64)
      assert.match(
        verdict(artifact({ release })).reason,
        new RegExp(`${platform} control Release receipt`)
      )
      release[platform].candidate.artifactDigest = '0'.repeat(64)
      assert.match(
        verdict(artifact({ release })).reason,
        new RegExp(`${platform} candidate Release receipt`)
      )
    }
  })

  test('SDK 57 rejects an iOS install with matching code and a different app tree', () => {
    const measured = artifact()
    measured.release.ios.candidate.installedDigest = 'f'.repeat(64)
    assert.match(verdict(measured).reason, /ios candidate Release receipt/)
  })

  test('before SDK 56 no hold is needed', () => {
    assert.equal(
      evaluateReleaseHold({ hold: null, expoRange: '~54.0.36', expoVersion: '54.0.36' })
        .allowed,
      true
    )
  })

  test('from SDK 56 a missing hold file refuses, so deleting it releases nothing', () => {
    const result = evaluateReleaseHold({ hold: null, ...sdk57, readArtifact: () => null })
    assert.equal(result.allowed, false)
    assert.match(result.reason, /it was removed/)
  })

  test('SDK 56 with no lift is held', () => {
    assert.equal(
      evaluateReleaseHold({ hold: hold(), ...sdk56, readArtifact: () => null }).allowed,
      false
    )
  })

  test('a measurement on the current SDK within 10% on both platforms releases', () => {
    assert.equal(verdict(artifact()).allowed, true)
    const sdk56Git = fakeGit({
      show: (revision, file) => {
        const control = revision === 'd'.repeat(40)
        return file === 'apps/mobile/package.json'
          ? JSON.stringify({ dependencies: { expo: control ? '~55.0.32' : '~56.0.24' } })
          : lockfile(control ? '55.0.32' : '56.0.24', control ? '0.83.6' : '0.85.3')
      },
    })
    assert.equal(
      verdict(
        artifact({ sdk: 56, expoVersion: '56.0.24', release: undefined }),
        sdk56,
        sdk56Git
      ).allowed,
      true
    )
  })

  test('accepts exactly 10% growth on Android and 20% on iOS', () => {
    const grown = (mb) => ({ control: measured(100, 100), candidate: measured(mb, mb) })
    assert.equal(
      verdict(artifact({ android: grown(110), ios: grown(120) })).allowed,
      true
    )
  })

  for (const [platform, most, limit] of [
    ['android', 110, '1\\.1'],
    ['ios', 120, '1\\.2'],
  ]) {
    for (const metric of ['peakMb', 'settledMb']) {
      test(`refuses more than ${most - 100}% growth in ${platform} ${metric}`, () => {
        const control = measured(100, 100)
        const candidate = { ...measured(most, most), [metric]: most + 0.1 }
        const result = verdict(artifact({ [platform]: { control, candidate } }))
        assert.equal(result.allowed, false)
        assert.match(
          result.reason,
          new RegExp(`${platform} memory ratios .* exceed ${limit}\\)`)
        )
      })
    }
  }

  // R3-02 refusals: each one released the build before.
  for (const [name, overrides, reason] of [
    [
      'null measurements',
      { android: { control: measured(300, 240), candidate: measured(null, null) } },
      /finite positive/,
    ],
    [
      'zero measurements',
      { android: { control: measured(0, 240), candidate: measured(309, 244) } },
      /finite positive/,
    ],
    [
      'negative measurements',
      { android: { control: measured(300, 240), candidate: measured(-1, -1) } },
      /finite positive/,
    ],
    [
      'non-finite measurements',
      { ios: { control: measured(280, 210), candidate: measured(Infinity, 214) } },
      /finite positive/,
    ],
    ['a measurement on another SDK', { sdk: 56 }, /measured on SDK 56/],
    ['the SDK 55 control measurements as a lift', { sdk: 55 }, /measured on SDK 55/],
    [
      'a measurement on another expo version',
      { expoVersion: '57.0.9' },
      /measured on expo 57.0.9/,
    ],
    [
      'a control that is not Step 1',
      { control: { sdk: 56, expoVersion: '56.0.24', commit: 'd'.repeat(40) } },
      /Step 1 SDK 55/,
    ],
    [
      'an unidentified build',
      { build: { commit: 'a'.repeat(40), android: 'pending', ios: 'c'.repeat(64) } },
      /SHA-256/,
    ],
    ['a missing measurement date', { measuredAt: 'soon' }, /measurement date/],
  ])
    test(`refuses ${name}`, () => {
      const result = verdict(artifact(overrides))
      assert.equal(result.allowed, false)
      assert.match(result.reason, reason)
    })

  test('refuses a lift whose evidence artifact does not exist or is not a path', () => {
    assert.match(verdict(null).reason, /evidence artifact missing or unreadable/)
    const objectLift = evaluateReleaseHold({
      hold: hold({ path: EVIDENCE }),
      ...sdk57,
      git: fakeGit(),
      readArtifact: () => artifact(),
    })
    assert.equal(objectLift.allowed, false)
    assert.match(objectLift.reason, /must name its evidence artifact/)
  })

  // R4-02: the evidence is bound to the repository, the measured build and the Step 1 control.
  for (const [name, git, overrides, reason] of [
    [
      'an untracked or locally changed artifact',
      fakeGit({ tracked: () => false }),
      {},
      /not committed/,
    ],
    [
      'a candidate commit that does not exist',
      fakeGit(),
      { build: { commit: 'e'.repeat(40), android: 'b'.repeat(64), ios: 'c'.repeat(64) } },
      /does not exist/,
    ],
    [
      'a control commit that does not exist',
      fakeGit(),
      { control: { sdk: 55, expoVersion: '55.0.32', commit: 'f'.repeat(40) } },
      /does not exist/,
    ],
    [
      'the candidate as its own control',
      fakeGit(),
      { control: { sdk: 55, expoVersion: '55.0.32', commit: 'a'.repeat(40) } },
      /same commit/,
    ],
    [
      'a control whose expo does not match its commit',
      fakeGit(),
      { control: { sdk: 55, expoVersion: '57.0.33', commit: 'd'.repeat(40) } },
      /is not SDK 55 with expo 57.0.33/,
    ],
    [
      'a candidate commit on another SDK',
      fakeGit({
        show: (revision, file) =>
          file === 'apps/mobile/package.json'
            ? JSON.stringify({
                dependencies: {
                  expo: revision === 'd'.repeat(40) ? '~55.0.32' : '~56.0.24',
                },
              })
            : JSON.stringify({
                packages: {
                  'node_modules/expo': {
                    version: revision === 'd'.repeat(40) ? '55.0.32' : '56.0.24',
                  },
                },
              }),
      }),
      {},
      /candidate commit .* is not SDK 57/,
    ],
    [
      'a candidate outside this history',
      fakeGit({ isAncestorOfHead: () => false }),
      {},
      /not in this history/,
    ],
    ...[
      ['react-native', '0.86.3', '0.86.4'],
      ['react-native', '0.86.3', null],
      ['react-native-reanimated', '4.7.1', '4.8.0'],
      ['react-native-worklets', '0.13.0', '0.14.0'],
    ].map(([name, from, to]) => [
      `a release with ${name} ${to} after a measurement on ${from}`,
      releasing({ [name]: to }),
      {},
      new RegExp(`measured on ${name} ${from}, the app installs ${to}`),
    ]),
  ])
    test(`refuses ${name}`, () => {
      const result = verdict(artifact(overrides), sdk57, git)
      assert.equal(result.allowed, false)
      assert.match(result.reason, reason)
    })

  test('SDK 57 before the fixed patch stays held even with a passing measurement', () => {
    const result = verdict(artifact({ expoVersion: '57.0.9' }), {
      expoRange: '~57.0.9',
      expoVersion: '57.0.9',
    })
    assert.equal(result.allowed, false)
    assert.match(result.reason, /older than the fixed 57.0.17/)
  })

  test('a malformed hold refuses', () => {
    assert.equal(
      evaluateReleaseHold({
        hold: { heldFrom: '56' },
        ...sdk57,
        readArtifact: () => null,
      }).allowed,
      false
    )
  })

  test('the reader refuses evidence outside the repository', () => {
    assert.equal(readReleaseHold(repositoryRoot).readArtifact('../../etc/hosts'), null)
  })
})

describe('the repository release policy', () => {
  test('an SDK that requires the hold keeps its policy file', () => {
    const repo = readReleaseHold(repositoryRoot)
    const sdk = Number(/(\d+)\./.exec(repo.expoRange)?.[1])
    assert.ok(sdk >= 56, `apps/mobile declares expo ${repo.expoRange}`)
    assert.ok(repo.hold, 'apps/mobile/release-hold.json is missing')
    assert.equal(repo.hold.heldFrom, 56)
    assert.equal(typeof repo.hold.reason, 'string')
    assert.ok(repo.hold.reason.trim().length > 0)
    assert.ok(Array.isArray(repo.hold.lifts))
  })
})

function releaseHistory(t, padding = '') {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'couture-release-hold-'))
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }))
  // Hooks and inherited index/worktree settings belong to the caller's repository.
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'))
  )
  Object.assign(env, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: os.devNull })
  const git = (...args) =>
    execFileSync(
      'git',
      [
        '-c',
        'user.name=Release hold test',
        '-c',
        'user.email=release-fixture@example.test',
        ...args,
      ],
      { cwd, env, encoding: 'utf8' }
    ).trim()
  const write = (relative, value) => {
    const target = path.join(cwd, relative)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(target, JSON.stringify(value))
  }
  const commit = (message) => {
    git('add', '--all')
    git('commit', '-qm', message)
    return git('rev-parse', 'HEAD')
  }
  const setVersions = (expo, native) => {
    write('apps/mobile/package.json', { dependencies: { expo: `~${expo}` } })
    write('package-lock.json', { ...JSON.parse(lockfile(expo, native)), padding })
  }

  git('init', '-q', '--initial-branch=main')
  for (const file of [releaseCommand, 'scripts/lib/mobile-memory.mjs']) {
    const target = path.join(cwd, file)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.copyFileSync(path.join(repositoryRoot, file), target)
  }
  setVersions('55.0.32', '0.83.6')
  const control = commit('SDK 55 control')
  git('switch', '-qc', 'upgrade')
  setVersions('57.0.33', '0.86.3')
  write('apps/mobile/release-hold.json', hold())
  const candidate = commit('SDK 57 candidate')
  const lift = artifact()
  write(EVIDENCE, {
    ...lift,
    build: { ...lift.build, commit: candidate },
    control: { ...lift.control, commit: control },
  })
  write('apps/mobile/release-hold.json', hold(EVIDENCE))
  commit('Record passing evidence')

  return {
    candidate,
    commit,
    git,
    setVersions,
    write,
    run: () =>
      spawnSync(process.execPath, [releaseCommand], { cwd, env, encoding: 'utf8' }),
  }
}

describe('deploy command with real Git history', () => {
  test('holds the measured candidate until lift evidence is committed', (t) => {
    const repo = releaseHistory(t)
    repo.git('switch', '-q', '--detach', repo.candidate)
    const result = repo.run()
    assert.equal(result.status, 1, result.stdout + result.stderr)
    assert.match(result.stdout, /^mobile-release-hold: SDK 57 is held:/)
  })

  test('accepts committed evidence merged into main', (t) => {
    const repo = releaseHistory(t)
    repo.git('switch', '-q', 'main')
    repo.git('merge', '--no-ff', '-qm', 'Merge SDK 57', 'upgrade')
    const result = repo.run()
    assert.equal(result.status, 0, result.stdout + result.stderr)
    assert.equal(
      result.stdout.trim(),
      `mobile-release-hold: SDK 57 released by ${EVIDENCE}`
    )
  })

  test('rejects the identical evidence tree after a squash drops candidate ancestry', (t) => {
    const repo = releaseHistory(t)
    repo.git('switch', '-q', 'main')
    repo.git('merge', '--squash', '-q', 'upgrade')
    const squash = repo.commit('Squash SDK 57')
    assert.equal(repo.git('diff', '--name-only', 'upgrade', squash), '')
    const result = repo.run()
    assert.equal(result.status, 1, result.stdout + result.stderr)
    assert.match(result.stdout, /candidate commit .* is not in this history/)
  })

  test('releases app changes made after the measurement, and refuses a React Native change', (t) => {
    const repo = releaseHistory(t)
    repo.git('switch', '-q', 'main')
    repo.write('apps/mobile/app-source.json', { changed: true })
    repo.commit('Main advanced')
    repo.git('merge', '--no-ff', '-qm', 'Merge SDK 57', 'upgrade')
    const released = repo.run()
    assert.equal(released.status, 0, released.stdout + released.stderr)

    repo.setVersions('57.0.33', '0.86.4')
    repo.commit('Move React Native')
    const held = repo.run()
    assert.equal(held.status, 1, held.stdout + held.stderr)
    assert.match(
      held.stdout,
      /measured on react-native 0\.86\.3, the app installs 0\.86\.4/
    )
  })
})

describe('a lockfile over 1 MB, as the real one is', () => {
  test('is still read at every commit', (t) => {
    const repo = releaseHistory(t, 'x'.repeat(1_500_000))
    const result = repo.run()
    assert.equal(result.status, 0, result.stdout + result.stderr)
  })
})

describe('growthProblem, which fails the nightly measurement', () => {
  test('names a platform over its limit and passes one inside it', () => {
    const entry = (mb) => ({ control: measured(100, 100), candidate: measured(100, mb) })
    assert.equal(growthProblem('android', entry(110)), null)
    assert.match(growthProblem('android', entry(111)), /^android memory ratios .* 1\.1$/)
    assert.equal(growthProblem('ios', entry(120)), null)
    assert.match(growthProblem('ios', entry(121)), /^ios memory ratios .* 1\.2$/)
  })
})

describe('deploy-mobile', () => {
  const workflow = parse(fs.readFileSync('.github/workflows/deploy-mobile.yml', 'utf8'))
  const steps = Object.values(workflow.jobs).flatMap((job) => job.steps)
  const index = (pattern) => steps.findIndex((step) => pattern.test(step.run ?? ''))

  test('runs the release hold before any EAS build, unconditionally, with full history', () => {
    const hold = index(/^node scripts\/ci\/mobile-release-hold\.mjs$/)
    const builds = steps
      .map((step, at) => (/eas build/.test(step.run ?? '') ? at : -1))
      .filter((at) => at >= 0)
    assert.ok(hold >= 0, 'hold step')
    assert.ok(builds.length > 0, 'an EAS build')
    for (const build of builds) assert.ok(hold < build, `hold before step ${build}`)
    const nightly = index(/^node scripts\/ci\/nightly-memory\.mjs$/)
    assert.ok(nightly >= 0, 'nightly step')
    for (const build of builds) assert.ok(nightly < build, `nightly before step ${build}`)
    for (const step of [steps[hold], steps[nightly]]) {
      assert.equal(step.if, undefined)
      assert.equal(step['continue-on-error'], undefined)
    }
    const checkout = steps.find((step) => /actions\/checkout@/.test(step.uses ?? ''))
    assert.equal(checkout.with?.['fetch-depth'], 0)
    assert.equal(Object.keys(workflow.jobs).length, 1)
  })
})
