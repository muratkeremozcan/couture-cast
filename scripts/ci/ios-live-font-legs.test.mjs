// Learning path Step 55: Expo SDK 58 upgrade for live font-scale layout.
// Learning path Step 122: Expo SDK 58 upgrade and live font-scale fix.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-122-expo-sdk-58-upgrade-and-live-font-scale-fix
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import {
  CAPTURE_HASHES,
  captureHashes,
  parseCaptureName,
} from '../lib/live-font-capture-hashes.mjs'
import { probeRecord } from '../lib/fixtures/live-font-text-probe-records.mjs'
import { SCREENS, numericScale } from '../lib/live-font-journey.mjs'
import {
  LIVE_FONT_ARTIFACT_PREFIX,
  LIVE_FONT_REPORT,
  LIVE_FONT_SCREENS,
  mergeLiveFontLegs,
} from './ios-live-font-legs.mjs'

const builds = ['debug', 'release']
const expected = { sha: 'a'.repeat(40), runAttempt: '2' }
const scales = ['large', 'extra-extra-extra-large', 'accessibility-medium', 'large']
const environment = {
  xcode: { version: '27.2', build: '27B52', simulatorSdk: '27.2' },
  runtime: {
    identifier: 'com.apple.CoreSimulator.SimRuntime.iOS-27-2',
    version: '27.2',
    build: '27C50',
  },
  device: '00000000-0000-4000-8000-000000000001',
  deviceType: 'com.apple.CoreSimulator.SimDeviceType.iPhone-16-Pro',
}
const simulatorId = (index) => environment.device.replace(/1$/, String(index + 1))
const matrix = builds.flatMap((build) =>
  LIVE_FONT_SCREENS.map((screen) => ({ key: `${build}-${screen}`, build, screen }))
)

const captureName = (screen, index, stage, scale) =>
  `${screen}-${String(index).padStart(3, '0')}-${stage}-${scale}`

function screenResult(screen) {
  const cold = (scale, updated = false) =>
    captureName(screen, 1 + 2 * scales.indexOf(scale) + Number(updated), 'cold', scale)
  return {
    screen,
    scales,
    controls: scales.slice(1, -1).map((scale) => ({ scale, pass: true })),
    legs: scales.slice(1).map((to, index) => {
      const from = scales[index]
      const sequence = 10 + 4 * index
      return {
        from,
        to,
        pass: true,
        verdict: 'fixed',
        evidence: {
          before: captureName(screen, sequence, 'before', from),
          immediate: captureName(screen, sequence + 1, 'immediate', to),
          settled: captureName(screen, sequence + 2, 'settled', to),
          updated: captureName(screen, sequence + 3, 'updated', to),
          coldBefore: cold(from),
          coldBeforeUpdated: cold(from, true),
          cold: cold(to),
          coldUpdated: cold(to, true),
        },
      }
    }),
  }
}

const report = (build, screen, overrides = {}) =>
  JSON.stringify({
    platform: 'ios',
    ...expected,
    build,
    device: simulatorId(0),
    label: build,
    appId: 'com.couturecast.story68',
    reactNativeVersion: '0.88.1',
    wallSeconds: 4200,
    verdict: { pass: true, reasons: [] },
    restoreErrors: [],
    results: [screenResult(screen)],
    ...overrides,
  })

const completeReports = () =>
  Object.fromEntries(
    matrix.map(({ key, build, screen }, index) => [
      key,
      report(build, screen, { device: simulatorId(index) }),
    ])
  )

const artifactDir = (directory, key, attempt = expected.runAttempt) =>
  path.join(directory, `${LIVE_FONT_ARTIFACT_PREFIX}${key}-${attempt}`)

function rawCapture(name) {
  const { screen, stage, scale } = parseCaptureName(name)
  const sequence = Number(name.split('-')[1])
  const launch = stage === 'cold' ? scales.indexOf(scale) + 1 : 4
  const scope = SCREENS[screen].mount
  const root = `live-font-mount-root-${launch},live-font-mount-${scope}-${launch}`
  const scene = `10000000-0000-4000-8000-00000000000${launch}`
  const window = `20000000-0000-4000-8000-00000000000${launch}`
  const token = `t${sequence}`
  const fontScale = numericScale('ios', scale)
  const text = 'Visible text'
  return {
    stage,
    launch: `launch-${launch}`,
    pid: String(100 + launch),
    identity: { root, scene, window },
    osScale: scale,
    fontScale,
    // The immediate read may still show the previous JS scale.
    jsFontScale:
      stage === 'immediate'
        ? numericScale('ios', scales[(sequence - 11) / 4])
        : fontScale,
    environment: { reactNativeVersion: '0.88.1' },
    nodes: [{ text, id: 'fixture-text', bounds: '[0,0][100,20]' }],
    controls: [{ id: 'fixture-text', bounds: '[0,0][100,20]' }],
    window: '[0,0][400,800]',
    textProbe: {
      version: 1,
      token,
      platform: 'ios',
      windows: [{ id: 1, rect: [0, 0, 400, 800], z: 0, focused: true }],
      records: [probeRecord('ios', text, [0, 0, 100, 20])],
      elements: [],
      foreground: { scene, window, windowId: 1 },
      asks: [{ token, status: 'complete' }],
    },
  }
}

function writeCaptures(directory, screen) {
  const names = new Set(
    screenResult(screen).legs.flatMap(({ evidence }) => Object.values(evidence))
  )
  for (const name of names) {
    fs.writeFileSync(
      path.join(directory, `${name}.json`),
      JSON.stringify(rawCapture(name))
    )
  }
  const hashes = captureHashes({ dir: directory, sha: expected.sha, names })
  fs.writeFileSync(path.join(directory, CAPTURE_HASHES), JSON.stringify(hashes))
}

/** Match download-artifact's directory layout. */
function downloaded(t, reports, environments = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ios-live-font-legs-'))
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }))
  for (const [leg, text] of Object.entries(reports)) {
    const target = artifactDir(directory, leg)
    fs.mkdirSync(target)
    const entry = matrix.find(({ key }) => key === leg)
    if (entry) writeCaptures(target, entry.screen)
    if (text !== undefined) fs.writeFileSync(path.join(target, LIVE_FONT_REPORT), text)
    const observation = Object.hasOwn(environments, leg)
      ? environments[leg]
      : {
          ...environment,
          device: simulatorId(
            Math.max(
              0,
              matrix.findIndex(({ key }) => key === leg)
            )
          ),
        }
    if (observation !== undefined)
      fs.writeFileSync(
        path.join(target, 'ios-environment.json'),
        JSON.stringify(observation)
      )
  }
  return directory
}

test('Step 4 requires all eight configuration and screen reports', (t) => {
  assert.deepEqual(LIVE_FONT_SCREENS, ['home', 'community', 'settings', 'composer'])
  const directory = downloaded(t, completeReports())
  const merged = mergeLiveFontLegs(directory, expected)
  assert.equal(merged.pass, true, JSON.stringify(merged.legs))
  assert.deepEqual(
    merged.legs.map(({ build, screen }) => `${build}-${screen}`).sort(),
    Object.keys(completeReports()).sort()
  )
})

test('Step 4 rejects the previous Release-only artifact layout', (t) => {
  const directory = downloaded(
    t,
    Object.fromEntries(
      LIVE_FONT_SCREENS.map((screen) => [screen, report('release', screen)])
    )
  )
  assert.equal(mergeLiveFontLegs(directory, expected).pass, false)
})

test('Step 4 rejects a missing Debug report beside its passing Release counterpart', (t) => {
  const reports = completeReports()
  delete reports['debug-home']
  const directory = downloaded(t, reports)
  const result = mergeLiveFontLegs(directory, expected)
  assert.equal(result.pass, false)
  assert.equal(
    result.legs.find(({ build, screen }) => build === 'debug' && screen === 'home')?.pass,
    false
  )
  assert.equal(
    result.legs.find(({ build, screen }) => build === 'release' && screen === 'home')
      ?.pass,
    true
  )
})

test('Step 4 rejects mislabeled, incomplete, and failed native results', async (t) => {
  const home = screenResult('home')
  const invalid = {
    'wrong build': report('release', 'home'),
    'wrong screen': report('debug', 'composer'),
    'extra screen': report('debug', 'home', {
      results: [home, screenResult('settings')],
    }),
    'wrong platform': report('debug', 'home', { platform: 'android' }),
    'wrong app id': report('debug', 'home', { appId: 'com.couturecast.app' }),
    'wrong React Native patch': report('debug', 'home', { reactNativeVersion: '0.88.2' }),
    'wrong candidate': report('debug', 'home', { sha: 'b'.repeat(40) }),
    'wrong run attempt': report('debug', 'home', { runAttempt: '1' }),
    'unreadable report': '{',
    'absent report file': undefined,
    'missing verdict': report('debug', 'home', { verdict: undefined }),
    'explicit red without reasons': report('debug', 'home', {
      verdict: { pass: false, reasons: [] },
    }),
    'missing growth control': report('debug', 'home', {
      results: [{ ...home, controls: home.controls.slice(1) }],
    }),
    'missing return transition': report('debug', 'home', {
      results: [{ ...home, legs: home.legs.slice(0, -1) }],
    }),
    'declared scale path differs': report('debug', 'home', {
      results: [{ ...home, scales: scales.slice(0, -1) }],
    }),
    'restored instead of live': report('debug', 'home', {
      results: [
        {
          ...home,
          legs: [{ ...home.legs[0], verdict: 'restored' }, ...home.legs.slice(1)],
        },
      ],
    }),
  }
  for (const [name, text] of Object.entries(invalid)) {
    await t.test(name, (t) => {
      const directory = downloaded(t, { ...completeReports(), 'debug-home': text })
      const merged = mergeLiveFontLegs(directory, expected)
      assert.equal(merged.pass, false)
      assert.equal(merged.legs.filter((leg) => !leg.pass).length, 1)
      assert.equal(merged.legs.find((leg) => !leg.pass)?.build, 'debug')
      assert.equal(merged.legs.find((leg) => !leg.pass)?.screen, 'home')
    })
  }
})

test('Step 4 requires matching observed iOS runtime, Xcode and device model across builds', async (t) => {
  const invalid = {
    'missing environment receipt': undefined,
    'Xcode patch differs': {
      ...environment,
      xcode: { ...environment.xcode, build: '27B99' },
    },
    'runtime build differs': {
      ...environment,
      runtime: { ...environment.runtime, build: '27C99' },
    },
    'simulator model differs': {
      ...environment,
      deviceType: 'com.apple.CoreSimulator.SimDeviceType.iPhone-18-Pro',
    },
    'receipt from a different simulator': { ...environment, device: simulatorId(8) },
  }
  for (const [name, observation] of Object.entries(invalid)) {
    await t.test(name, (t) => {
      const directory = downloaded(t, completeReports(), { 'debug-home': observation })
      assert.equal(mergeLiveFontLegs(directory, expected).pass, false)
    })
  }
})

test('the merge command exits nonzero and names its failed configuration and screen', (t) => {
  const directory = downloaded(t, { ...completeReports(), 'debug-home': undefined })
  const script = 'scripts/ci/ios-live-font-legs.mjs'
  const result = spawnSync(
    process.execPath,
    [script, 'merge', directory, expected.sha, expected.runAttempt],
    {
      encoding: 'utf8',
    }
  )
  assert.equal(result.status, 1)
  assert.match(result.stderr, /::error::live font .*debug.*home/i)
  assert.match(result.stdout, /"iosLiveFontLegs"/)
  assert.equal(spawnSync(process.execPath, [script], { encoding: 'utf8' }).status, 2)
})

test('a leg that passed in an earlier attempt still counts, and its newest attempt decides', (t) => {
  const earlier = report('debug', 'home', { runAttempt: '1' })
  const directory = downloaded(t, { ...completeReports(), 'debug-home': earlier })
  const second = artifactDir(directory, 'debug-home')
  const first = artifactDir(directory, 'debug-home', '1')
  fs.renameSync(second, first)
  assert.equal(mergeLiveFontLegs(directory, expected).pass, true)

  fs.cpSync(first, second, { recursive: true })
  fs.writeFileSync(
    path.join(second, 'live-font-report.json'),
    report('debug', 'home', { verdict: { pass: false, reasons: [] } })
  )
  const failed = mergeLiveFontLegs(directory, expected).legs.filter((leg) => !leg.pass)
  assert.deepEqual(
    failed.map(({ build, screen, reasons }) => ({ build, screen, reasons })),
    [{ build: 'debug', screen: 'home', reasons: ['no passing verdict'] }]
  )
})

test('rejects a proof whose artifact and report name different or later attempts', (t) => {
  const directory = downloaded(t, completeReports())
  fs.renameSync(
    artifactDir(directory, 'debug-home'),
    artifactDir(directory, 'debug-home', '1')
  )
  const failures = () =>
    mergeLiveFontLegs(directory, expected)
      .legs.filter((leg) => !leg.pass)
      .map(({ build, screen, reasons }) => ({ build, screen, reasons }))
  assert.deepEqual(failures(), [
    {
      build: 'debug',
      screen: 'home',
      reasons: ['report runAttempt differs; expected 1'],
    },
  ])
  fs.renameSync(
    artifactDir(directory, 'debug-home', '1'),
    artifactDir(directory, 'debug-home', '3')
  )
  assert.deepEqual(failures(), [
    { build: 'debug', screen: 'home', reasons: ['no live font report'] },
  ])
})

test('requires current candidate hashes, verifies raw bytes and checks every capture reference', async (t) => {
  const { evidence } = screenResult('home').legs[0]
  const rewrite = (file, change) =>
    fs.writeFileSync(
      file,
      JSON.stringify(change(JSON.parse(fs.readFileSync(file, 'utf8'))))
    )
  const rewriteCaptures = (dir, names, change) => {
    const file = path.join(dir, CAPTURE_HASHES)
    const capturedNames = Object.keys(JSON.parse(fs.readFileSync(file, 'utf8')).captures)
    for (const name of names) rewrite(path.join(dir, `${name}.json`), change)
    fs.writeFileSync(
      file,
      JSON.stringify(captureHashes({ dir, sha: expected.sha, names: capturedNames }))
    )
  }
  const cases = [
    [
      'missing hash manifest',
      /invalid capture hashes/,
      (dir) => fs.unlinkSync(path.join(dir, CAPTURE_HASHES)),
    ],
    [
      'stale candidate in hash manifest',
      /invalid capture hashes/,
      (dir) =>
        rewrite(path.join(dir, CAPTURE_HASHES), (hashes) => ({
          ...hashes,
          sha: 'b'.repeat(40),
        })),
    ],
    [
      'modified raw bytes',
      /hash differs/,
      (dir) => fs.appendFileSync(path.join(dir, `${evidence.before}.json`), ' '),
    ],
    [
      'content contradicts the hashed filename',
      /raw capture stage or scale differs/,
      (dir) =>
        rewriteCaptures(dir, [evidence.before], (capture) => ({
          ...capture,
          stage: 'cold',
        })),
    ],
    [
      'hash-consistent metadata without recorded evidence',
      /invalid raw capture evidence/,
      (dir) =>
        rewriteCaptures(dir, [evidence.before], ({ stage, fontScale }) => ({
          stage,
          fontScale,
        })),
    ],
    [
      'raw hierarchy has no nodes',
      /invalid raw capture evidence/,
      (dir) =>
        rewriteCaptures(dir, [evidence.before], (capture) => ({ ...capture, nodes: [] })),
    ],
    [
      'raw React mount is missing',
      /invalid raw capture evidence/,
      (dir) =>
        rewriteCaptures(dir, [evidence.before], (capture) => {
          delete capture.identity.root
          return capture
        }),
    ],
    [
      'hash-consistent unbounded geometry',
      /invalid raw capture evidence/,
      (dir) =>
        rewriteCaptures(dir, [evidence.before], (capture) => ({
          ...capture,
          window: '[0,0][999999999,100]',
        })),
    ],
    [
      'hash-consistent invalid probe record',
      /invalid raw capture evidence/,
      (dir) =>
        rewriteCaptures(dir, [evidence.before], (capture) => {
          capture.textProbe.records[0].opacity = 2
          return capture
        }),
    ],
    [
      'hash-consistent scene conflicts with the probe',
      /invalid raw capture evidence/,
      (dir) =>
        rewriteCaptures(dir, [evidence.before], (capture) => {
          capture.identity.scene = rawCapture(evidence.cold).identity.scene
          return capture
        }),
    ],
    [
      'cold launch label wraps the same running process',
      /raw provenance failed: live_font_provenance_cold_pid/,
      (dir) =>
        rewriteCaptures(dir, [evidence.cold, evidence.coldUpdated], (capture) => ({
          ...capture,
          pid: rawCapture(evidence.before).pid,
        })),
    ],
    [
      'cold capture relabels the live native scene with another PID',
      /raw provenance failed: live_font_provenance_cold_scene/,
      (dir) =>
        rewriteCaptures(dir, [evidence.cold, evidence.coldUpdated], (capture) => {
          const { scene } = rawCapture(evidence.before).identity
          capture.identity.scene = scene
          capture.textProbe.foreground.scene = scene
          return capture
        }),
    ],
    [
      'a settled capture came from the wrong system scale',
      /raw provenance failed: live_font_provenance_os_scale:settled/,
      (dir) =>
        rewriteCaptures(dir, [evidence.settled], (capture) => ({
          ...capture,
          osScale: 'large',
        })),
    ],
    [
      'live transition switches the underlying scene',
      /raw live captures changed process, launch, scene or window/,
      (dir) =>
        rewriteCaptures(dir, [evidence.immediate], (capture) => {
          const scene = '30000000-0000-4000-8000-000000000001'
          capture.identity.scene = scene
          capture.textProbe.foreground.scene = scene
          return capture
        }),
    ],
    [
      'a later live transition remounts the React screen',
      /raw live captures changed a React mount/,
      (dir) => {
        const { evidence: later } = screenResult('home').legs[1]
        rewriteCaptures(
          dir,
          [later.before, later.immediate, later.settled, later.updated],
          (capture) => {
            capture.identity.root = capture.identity.root.replace(
              'live-font-mount-home-4',
              'live-font-mount-home-5'
            )
            return capture
          }
        )
      },
    ],
    [
      'missing raw file',
      /hash differs/,
      (dir) => fs.unlinkSync(path.join(dir, `${evidence.before}.json`)),
    ],
    [
      'unlisted capture',
      /unlisted raw capture/,
      (dir) => fs.writeFileSync(path.join(dir, 'home-999-cold-large.json'), '{}'),
    ],
    [
      'invalid capture key',
      /invalid raw capture manifest entry/,
      (dir) =>
        rewrite(path.join(dir, CAPTURE_HASHES), (hashes) => ({
          ...hashes,
          captures: { ...hashes.captures, '../outside': 'd'.repeat(64) },
        })),
    ],
    [
      'missing report reference',
      /missing verified captures: before/,
      (dir) =>
        rewrite(path.join(dir, LIVE_FONT_REPORT), (result) => {
          delete result.results[0].legs[0].evidence.before
          return result
        }),
    ],
    [
      'reuses the cold capture for its update',
      /reuses a capture/,
      (dir) =>
        rewrite(path.join(dir, LIVE_FONT_REPORT), (result) => {
          result.results[0].legs[0].evidence.coldUpdated = evidence.cold
          return result
        }),
    ],
    [
      'links away from the proof directory',
      /hash differs/,
      (dir) => {
        const before = path.join(dir, `${evidence.before}.json`)
        const elsewhere = path.join(dir, 'outside')
        fs.renameSync(before, elsewhere)
        fs.symlinkSync(elsewhere, before)
      },
    ],
  ]
  for (const [name, expectedReason, modify] of cases) {
    await t.test(name, (t) => {
      const directory = downloaded(t, completeReports())
      modify(artifactDir(directory, 'debug-home'))
      const failed = mergeLiveFontLegs(directory, expected).legs.filter(
        (leg) => !leg.pass
      )
      assert.equal(failed.length, 1)
      assert.equal(failed[0].build, 'debug')
      assert.equal(failed[0].screen, 'home')
      assert.match(failed[0].reasons.join('\n'), expectedReason)
    })
  }
})
