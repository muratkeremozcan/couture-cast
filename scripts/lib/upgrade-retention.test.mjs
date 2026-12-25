// Learning path Step 111: Expo SDK 55 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-111-expo-sdk-55-upgrade
// Learning path Step 119: Expo SDK 56 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-119-expo-sdk-56-upgrade
//
// Story 6.15b review finding 7 (spec-6-15 D13): what counts as retained after the head's Release
// build is installed over the previous step's.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { parseAllDocuments } from 'yaml'
import { markIosContainer } from './ios-container-marker.mjs'
import {
  RETAINED,
  androidPackageTimes,
  androidUpdatedInPlace,
  backgroundTaskRetained,
  iosContainerRetained,
  iosDarkRadioContextVerified,
  iosDiagnosticListenerOwned,
  iosPhotoAccess,
  iosUpgradeDisplayWitness,
  retentionVerdict,
  scheduledJobs,
  upgradeFlowEnv,
} from './upgrade-retention.mjs'

const PKG = 'com.couturecast.story68'
const displayConfig = {
  locale: 'fr-FR',
  dark: 'Sombre',
  expectedTitle: 'Affichage et langue',
  englishTitle: 'Display and language',
  locales: ['en-US', 'fr-CA', 'fr-FR', 'pt-PT'],
}
const rect = (X, Y, Width, Height) => ({ X, Y, Width, Height })
test('requires a live listener executable belonging to this exact simulator', () => {
  const device = 'D5F2DACB-568E-4901-94EF-1B560C74277E'
  const port = 23111
  const runner = 'maestro-driver-iosUITests-Runner'
  const command =
    `/Users/runner/Library/Developer/CoreSimulator/Devices/${device}/data/Containers/Bundle/` +
    `Application/87E6DAA1-7204-4CB8-8507-B58AFE9CA8BD/${runner}.app/${runner}`
  const owner = { pid: 123, command, address: `127.0.0.1:${port}` }
  assert.equal(iosDiagnosticListenerOwned([owner], device, port), true)
  assert.equal(iosDiagnosticListenerOwned([], device, port), false)
  assert.equal(iosDiagnosticListenerOwned([owner], 'default', port), false)
  for (const foreign of [
    { ...owner, pid: undefined },
    { ...owner, address: `*:${port}` },
    { ...owner, command: '/usr/bin/node foreign-http.mjs' },
    { ...owner, command: `/usr/bin/node --arg ${command}` },
    {
      ...owner,
      command: command.replace(device, '87E6DAA1-7204-4CB8-8507-B58AFE9CA8BD'),
    },
  ])
    assert.equal(iosDiagnosticListenerOwned([foreign], device, port), false)
  assert.equal(
    iosDiagnosticListenerOwned([owner, { ...owner, pid: 456 }], device, port),
    false
  )
})

function languageTree({
  locale = 'fr-FR',
  rootLocale = 'fr-FR',
  settingsLocale = 'fr-FR',
  title = 'Affichage et langue',
  darkLabel = 'Sombre',
  darkValue = 'radio button, checked',
  radioBounds = rect(164, 161, 57, 44),
  changing = false,
  duplicateRadio = false,
  foreignTitle = false,
  foreignMarkers = false,
  foreignRadio = false,
  missingContext = false,
  windowIds = true,
  windows = 'one',
} = {}) {
  const node = (attributes, children = []) => ({
    windowContextID: missingContext ? 0 : 55,
    displayID: 0,
    ...attributes,
    children,
  })
  const byId = (id, attributes = {}, children = []) =>
    node({ identifier: id, ...attributes }, children)
  const dark = node({
    label: darkLabel,
    value: darkValue,
    frame: radioBounds,
    ...(foreignRadio ? { windowContextID: 77 } : {}),
  })
  const system = node({
    label: 'Système',
    value:
      darkValue === 'radio button, checked'
        ? 'radio button, unchecked'
        : 'radio button, checked',
    frame: rect(16, 161, 74, 44),
  })
  const locales = displayConfig.locales.map((code) =>
    byId(`locale-btn-${code}`, { enabled: code !== locale && !changing })
  )
  const header = byId('app-top-bar-title', { label: title })
  const markers = [rootLocale, settingsLocale].flatMap((language, index) =>
    language
      ? [
          byId(
            `live-font-env-${index === 0 ? 'root' : 'settings'}~0.85.3~light~ltr~3~${language}`
          ),
        ]
      : []
  )
  const screen = byId('settings-language-screen', { frame: rect(0, 118, 402, 756) }, [
    ...locales,
    system,
    dark,
    ...(duplicateRadio ? [dark] : []),
  ])
  // iOS 27.2 names no context on its window nodes.
  const windowNode = (attributes, children) =>
    node(
      { elementType: 4, ...attributes, ...(windowIds ? {} : { windowContextID: 0 }) },
      children
    )
  const main = windowNode({}, [
    ...(foreignMarkers ? [] : markers),
    ...(foreignTitle ? [] : [header]),
    screen,
  ])
  const foreign = windowNode(
    { windowContextID: 77 },
    [...(foreignMarkers ? markers : []), ...(foreignTitle ? [header] : [])].map(
      (view) => ({ ...view, windowContextID: 77 })
    )
  )
  const owned = {
    one: main,
    nested: windowNode({}, [main]),
    none: { ...main, elementType: 1 },
  }[windows]
  const app = node({ elementType: 2 }, [
    owned,
    ...(foreignTitle || foreignMarkers ? [foreign] : []),
  ])
  return { axElement: node({ elementType: 0 }, [app, node({ elementType: 0 })]) }
}

describe('iOS D13 display witness', () => {
  test('reads the configured language and checked state from one visible native radio', () => {
    assert.deepEqual(iosUpgradeDisplayWitness(languageTree(), displayConfig), {
      captureValid: true,
      windowVerified: true,
      route: 'display-language',
      renderedTitle: 'configured',
      rootLocale: 'fr-FR',
      settingsLocale: 'fr-FR',
      selectedLocale: 'fr-FR',
      localeMatches: true,
      darkRadio: 'checked',
      darkRadioVisible: true,
    })
  })

  for (const [name, variants, field, expected] of [
    [
      'wrong locale with the same translation',
      { locale: 'fr-CA' },
      'selectedLocale',
      'fr-CA',
    ],
    [
      'English render with French selected',
      { title: 'Display and language' },
      'renderedTitle',
      'english',
    ],
    [
      'stale locale marker with the same title',
      { settingsLocale: 'fr-CA' },
      'settingsLocale',
      'fr-CA',
    ],
    ['missing settings locale marker', { settingsLocale: null }, 'settingsLocale', null],
    [
      'unrecognized marker payload',
      { settingsLocale: 'private-account-value' },
      'settingsLocale',
      null,
    ],
    ['locale still changing', { changing: true }, 'selectedLocale', null],
    [
      'separate checked radio',
      { darkValue: 'radio button, unchecked' },
      'darkRadio',
      'unchecked',
    ],
    ['unrecognized value', { darkValue: '1' }, 'darkRadio', 'unrecognized'],
    [
      'foreign dark label',
      { darkLabel: 'private-account-value' },
      'darkRadio',
      'missing',
    ],
    [
      'out-of-view radio',
      { radioBounds: rect(164, 900, 57, 44) },
      'darkRadioVisible',
      false,
    ],
    ['ambiguous radio', { duplicateRadio: true }, 'darkRadio', 'ambiguous'],
    [
      'title from another native window',
      { foreignTitle: true },
      'renderedTitle',
      'missing',
    ],
    [
      'locale markers from a sibling window',
      { foreignMarkers: true },
      'rootLocale',
      null,
    ],
    ['radio from another window context', { foreignRadio: true }, 'darkRadio', 'missing'],
    ['missing window identity', { missingContext: true }, 'windowVerified', false],
    [
      'the reason its window is unproven',
      { missingContext: true },
      'windowFailure',
      'screen-window-unidentified',
    ],
  ]) {
    test(`reports ${name} without inferring matching evidence`, () => {
      const witness = iosUpgradeDisplayWitness(languageTree(variants), displayConfig)
      assert.equal(witness.captureValid, true)
      assert.equal(witness[field], expected)
      assert.doesNotMatch(JSON.stringify(witness), /private-account-value/)
    })
  }

  test('without any window identity the one window around the screen owns it', () => {
    const witness = (variants) =>
      iosUpgradeDisplayWitness(
        languageTree({ windowIds: false, ...variants }),
        displayConfig
      )
    const verified = witness({})
    assert.equal(iosDarkRadioContextVerified(verified), true)
    assert.equal(verified.darkRadio, 'checked')
    assert.equal(witness({ darkValue: 'radio button, unchecked' }).darkRadio, 'unchecked')
    // Nodes of another context stay out, whichever window node they sit in.
    assert.equal(witness({ foreignRadio: true }).darkRadio, 'missing')
    assert.equal(witness({ foreignTitle: true }).renderedTitle, 'missing')
    assert.equal(witness({ foreignMarkers: true }).rootLocale, null)
    for (const variants of [{ windows: 'none' }, { windows: 'nested' }]) {
      const unverified = witness(variants)
      assert.equal(unverified.windowVerified, false)
      assert.equal(iosDarkRadioContextVerified(unverified), false)
    }
    assert.equal(witness({ windows: 'none' }).windowFailure, 'screen-outside-window')
    assert.equal(witness({ windows: 'nested' }).windowFailure, 'window-ambiguous')
    assert.equal(
      witness({ missingContext: true }).windowFailure,
      'screen-window-unidentified'
    )
  })

  test('a window that names its context is still required to name the screen context', () => {
    const tree = languageTree({ foreignTitle: true })
    const [main] = tree.axElement.children[0].children
    main.windowContextID = 0
    const witness = iosUpgradeDisplayWitness(tree, displayConfig)
    assert.equal(witness.windowVerified, false)
    assert.equal(witness.windowFailure, 'window-of-another-context')
  })

  test('reports unavailable when the raw native hierarchy is absent', () => {
    const witness = iosUpgradeDisplayWitness({}, displayConfig)
    assert.deepEqual(witness, {
      captureValid: false,
      windowVerified: false,
      route: 'unavailable',
    })
  })

  test('reports another route without correlating its locale or radio', () => {
    const snapshot = languageTree()
    const [window] = snapshot.axElement.children[0].children
    window.children = window.children.filter(
      ({ identifier }) => identifier !== 'settings-language-screen'
    )
    const witness = iosUpgradeDisplayWitness(snapshot, displayConfig)
    assert.equal(witness.route, 'other')
    assert.equal(witness.rootLocale, null)
    assert.equal(witness.windowVerified, false)
  })
})

const JOB_SERVICE = PKG + '/androidx.work.impl.background.systemjob.SystemJobService'
const CACHE_PUBLISHER_PID = 3459
const CACHE_PUBLISHER_UID = 10215
const CACHE_BOUNDARY = '2026-12-03T09:12:05.002'
const SMALL_CACHE_PUBLICATION = '2026-12-03 09:12:05.003'
const MEDIUM_CACHE_PUBLICATION = '2026-12-03 09:12:06.003'

const IOS_DEVICE = 'D5F2DACB-568E-4901-94EF-1B560C74277E'
const PRIVATE_HIERARCHY_TEXT = 'private-test-account-content'
const SOMBRE_VISIBILITY_ERROR = 'Assertion is false: "Sombre" is visible'

/** Run the iOS CLI and its real driver ownership checks against local command fixtures. */
function runIosUpgrade(t, { predecessor = {}, candidate = {}, prepareRed = false } = {}) {
  const area = fs.mkdtempSync(path.join(os.tmpdir(), 'upgrade-ios-retention-test-'))
  t.after(() => fs.rmSync(area, { recursive: true, force: true }))
  const traceFile = path.join(area, 'trace.jsonl')
  const createStage = ({
    snapshots = [{}],
    failure,
    losesOwnerAfterFirstRead = false,
    ownerDelays,
    lostRitualCache = false,
  } = {}) => ({
    failure,
    lostRitualCache,
    losesOwnerAfterFirstRead,
    ownerDelays,
    snapshots: snapshots.map((variants) => {
      const tree = languageTree(variants)
      tree.axElement.children.push({ label: PRIVATE_HIERARCHY_TEXT })
      return tree
    }),
  })
  const container = path.join(area, 'container-one')
  fs.mkdirSync(container)
  const config = {
    area,
    container,
    traceFile,
    device: IOS_DEVICE,
    privateText: PRIVATE_HIERARCHY_TEXT,
    visibilityError: prepareRed ? SOMBRE_VISIBILITY_ERROR : null,
    predecessor: createStage(predecessor),
    candidate: createStage(candidate),
  }
  fs.writeFileSync(
    path.join(area, 'owned-processes.json'),
    JSON.stringify({ apiPid: 424242, harnessPid: 424243 })
  )
  const preload = path.join(area, 'commands.mjs')
  fs.writeFileSync(
    preload,
    `
    import fs from 'node:fs'
    import path from 'node:path'
    import cp from 'node:child_process'
    import { syncBuiltinESMExports } from 'node:module'
    const config = ${JSON.stringify(config)}
    const record = (event) => fs.appendFileSync(config.traceFile, JSON.stringify(event) + '\\n')
    const ok = (stdout = '') => ({ status: 0, stdout, stderr: '' })
    const fail = (status = 1, stderr = config.privateText) => ({ status, stdout: '', stderr })
    const runner = 'maestro-driver-iosUITests-Runner'
    let stage = 'predecessor'
    let port
    let rawReads = 0
    let hierarchyRead = false
    let pushedLanguage = false
    let now = Date.now()
    let monotonic = 0
    Date.now = () => now
    Object.defineProperty(globalThis, 'performance', { value: { now: () => monotonic } })
    const advance = (ms) => {
      now += ms
      monotonic += ms
    }
    const ownedOutput = (tool, options, stdout) => {
      const delay = hierarchyRead ? config[stage].ownerDelays?.[tool] : undefined
      if (delay === undefined) return ok(stdout)
      record(stage + ':owner:' + tool + ':' + options.timeout)
      advance(Math.min(delay, options.timeout))
      return delay <= options.timeout ? ok(stdout) : {
        status: null, stdout, stderr: config.privateText, signal: 'SIGKILL', error: { code: 'ETIMEDOUT' },
      }
    }
    const clearDriver = () => {
      port = undefined
      hierarchyRead = false
    }
    process.kill = (pid, signal) => {
      if (pid !== 424242 || !['SIGUSR2', 'SIGCONT'].includes(signal))
        throw new Error('unexpected signal')
      record(signal)
      const confirmed = path.join(config.area, 'api-hold.json')
      if (signal === 'SIGUSR2') fs.writeFileSync(confirmed, JSON.stringify({ held: true }))
      else fs.rmSync(confirmed, { force: true })
      return true
    }
    cp.spawnSync = (binary, args, options) => {
      const name = path.basename(binary)
      const fixture = config[stage]
      if (args[0] === 'scripts/run-story68-native.mjs') {
        const shareFlow = args.includes('--flow') ? args[args.indexOf('--flow') + 1] : null
        if (shareFlow) record(stage + ':share:' + shareFlow)
        if (stage === 'candidate' && shareFlow === 'release-open-outfit' && pushedLanguage)
          return fail(1, 'tab-home is hidden behind a stack screen')
        return ok()
      }
      if (name === 'maestro') {
        port = Number(args[args.indexOf('--driver-host-port') + 1])
        if (args.includes('hierarchy')) {
          record(stage + ':hierarchy')
          if (fixture.failure === 'driver-command-failed') return fail()
          hierarchyRead = true
          return ok('{}')
        }
        const flow = path.basename(args.at(-1), '.yaml')
        record(stage + ':flow:' + flow)
        if (['prepare', 'prepare-ios'].includes(flow) && config.visibilityError)
          return fail(1, config.visibilityError)
        // A lost cache leaves Home on its unavailable weather line: the header shows, no outfit.
        if (fixture.lostRitualCache && flow === 'cached-ritual')
          return fail(1, 'Assertion is false: id: outfit-recommendation-card is visible')
        if (flow === 'open-app') pushedLanguage = false
        // The session check ends on the notification settings, a stack screen over the tabs. A
        // return from the background keeps the screen the app was on.
        if (stage === 'candidate' && flow === 'session') pushedLanguage = true
        if (stage === 'candidate' && flow === 'resume' && pushedLanguage)
          return fail(1, 'Assertion is false: id: tab-home is visible')
        if (stage === 'candidate' && ['locale', 'theme', 'theme-ios'].includes(flow)) {
          if (pushedLanguage) return fail(1, 'tab-settings is hidden behind the language route')
          pushedLanguage = true
        }
        return ok()
      }
      if (name === 'pgrep') return fail(1, '')
      if (name === 'lsof') {
        if (!port || !args.includes('-iTCP:' + port)) return fail(1, '')
        return ownedOutput(name, options, ['p24572', 'tIPv4', 'n127.0.0.1:' + port].join('\\n'))
      }
      if (name === 'ps' && args.includes('command=')) {
        if (hierarchyRead && (fixture.failure === 'driver-listener-unowned' ||
            (fixture.losesOwnerAfterFirstRead && rawReads > 0)))
          return ok('/usr/bin/node foreign-listener.mjs')
        return ownedOutput(name, options, '/Users/runner/Library/Developer/CoreSimulator/Devices/' + config.device +
          '/data/Containers/Bundle/Application/87E6DAA1-7204-4CB8-8507-B58AFE9CA8BD/' +
          runner + '.app/' + runner)
      }
      if (name === 'kill') {
        clearDriver()
        return ok()
      }
      if (binary === process.execPath && args[0] === '-e')
        return ok(JSON.stringify({ connect: { '127.0.0.1': port ? 'http' : 'refused' } }))
      if (name === 'curl') {
        if (!port || args.at(-1) !== 'http://127.0.0.1:' + port + '/viewHierarchy')
          throw new Error('unexpected native hierarchy endpoint')
        record(stage + ':native-read')
        if (fixture.failure === 'request-failed') return fail(28)
        if (fixture.failure === 'response-json-invalid') return ok(config.privateText)
        if (fixture.failure === 'response-shape-invalid') return ok(JSON.stringify({data: config.privateText}))
        return ok(JSON.stringify(fixture.snapshots[Math.min(rawReads++, fixture.snapshots.length - 1)]))
      }
      if (name === 'ps') return ok('424243 ' + process.execPath + ' scripts/lib/story68-api-entry.mjs')
      if (name === 'sleep') {
        advance(Number(args[0]) * 1000)
        return ok()
      }
      if (name === 'python3') return ok(JSON.stringify({ read: 0, addOnly: 2 }))
      if (name === 'xcrun') {
        if (args[1] === 'list')
          return ok(JSON.stringify({ devices: { fixture: [{ udid: config.device, dataPath: config.area }] } }))
        if (args[1] === 'get_app_container') return ok(config.container)
        if (args[1] === 'openurl') pushedLanguage = true
        if (args[1] === 'install') {
          const which = path.basename(args.at(-1), '.app')
          record('install:' + which)
          if (which === 'head') {
            fs.renameSync(config.container, config.container + '-moved')
            config.container += '-moved'
            stage = 'candidate'
            rawReads = 0
            pushedLanguage = false
          }
        }
        return ok()
      }
      throw new Error('unexpected iOS fixture command ' + name)
    }
    syncBuiltinESMExports()
  `
  )
  const result = spawnSync(
    process.execPath,
    [
      '--import',
      preload,
      fileURLToPath(new URL('../run-upgrade-journey.mjs', import.meta.url)),
      '--platform',
      'ios',
      '--device',
      IOS_DEVICE,
      '--harness',
      area,
      '--out',
      area,
      '--base',
      path.join(area, 'base.app'),
      '--head',
      path.join(area, 'head.app'),
    ],
    { encoding: 'utf8', timeout: 10_000, env: { ...process.env, TMPDIR: area } }
  )
  assert.ifError(result.error)
  const rawReport = fs.readFileSync(path.join(area, 'upgrade-report.json'), 'utf8')
  assert.ok(!rawReport.includes(PRIVATE_HIERARCHY_TEXT))
  return {
    status: result.status,
    report: JSON.parse(rawReport),
    trace: fs.readFileSync(traceFile, 'utf8').trim().split('\n').map(JSON.parse),
  }
}

describe('iOS D13 native theme gate', () => {
  test('waits for the owned native Dark radio before predecessor Home and candidate theme pass', (t) => {
    const firstUnchecked = { darkValue: 'radio button, unchecked' }
    const { status, report, trace } = runIosUpgrade(t, {
      predecessor: { snapshots: [firstUnchecked, {}] },
      candidate: { snapshots: [firstUnchecked, {}] },
    })
    assert.equal(status, 0, JSON.stringify(report.verdict))
    assert.equal(report.iosDisplay.predecessorTheme.darkRadio, 'checked')
    assert.equal(report.iosDisplay.candidateTheme.darkRadio, 'checked')
    assert.equal(report.observations.theme.pass, true)
    const home = trace.indexOf('predecessor:flow:cached-ritual')
    assert.ok(home > trace.indexOf('predecessor:flow:prepare-ios'))
    assert.deepEqual(
      trace.slice(0, home).filter((event) => event === 'predecessor:native-read'),
      ['predecessor:native-read', 'predecessor:native-read']
    )
    assert.ok(home < trace.indexOf('install:head'))
    const candidateLanguage = trace.indexOf('candidate:flow:deep-link')
    assert.deepEqual(trace.slice(candidateLanguage, candidateLanguage + 5), [
      'candidate:flow:deep-link',
      'candidate:flow:open-app',
      'candidate:flow:locale',
      'candidate:flow:open-app',
      'candidate:flow:theme-ios',
    ])
    assert.deepEqual(
      trace
        .slice(trace.indexOf('candidate:flow:theme-ios'))
        .filter((event) => event === 'candidate:native-read'),
      ['candidate:native-read', 'candidate:native-read']
    )
  })

  // Run 51749104521: the scene check backgrounded the app on the notification settings and the save
  // started on the language screen. Neither shows the tab bar the next flow waits for.
  test('the scene check and both saves start from the tabs', (t) => {
    const { report, trace } = runIosUpgrade(t)
    assert.deepEqual(
      ['scene', 'photoSave', 'photoDenied'].map((item) => report.observations[item].pass),
      [true, true, true],
      JSON.stringify(report.observations)
    )
    const before = (event) =>
      trace.flatMap((seen, at) => (seen === `candidate:${event}` ? [trace[at - 1]] : []))
    assert.deepEqual(before('flow:resume'), ['candidate:flow:open-app'])
    assert.deepEqual(before('share:release-open-outfit'), [
      'candidate:flow:open-app',
      'candidate:flow:open-app',
    ])
  })

  test('a failed observation records its screen, process and host load', (t) => {
    const { report } = runIosUpgrade(t, { candidate: { lostRitualCache: true } })
    assert.equal(report.observations.ritualCache.pass, false)
    assert.deepEqual(Object.keys(report.observations.ritualCache.screen), [
      'screen',
      'appRunning',
      'hostLoad1',
    ])
    assert.equal(report.observations.session.screen, undefined)
  })

  // The API hold answers the session check, so Home opens signed in and draws its weather header
  // with or without a cached ritual. Only the member's outfit proves the cache.
  test('the held API leaves an iOS cache proven by the member outfit alone', (t) => {
    const { status, report, trace } = runIosUpgrade(t)
    assert.equal(status, 0, JSON.stringify(report.verdict))
    const held = trace.lastIndexOf('SIGUSR2')
    assert.deepEqual(trace.slice(held, held + 3), [
      'SIGUSR2',
      'candidate:flow:cached-ritual',
      'SIGCONT',
    ])
    assert.ok(trace.every((event) => !String(event).endsWith(':flow:home-ritual')))
  })

  test('an iOS update that lost the ritual cache fails', (t) => {
    const { status, report } = runIosUpgrade(t, { candidate: { lostRitualCache: true } })
    assert.equal(status, 1)
    assert.equal(report.observations.ritualCache.pass, false)
    assert.match(report.observations.ritualCache.detail, /outfit-recommendation-card/)
    assert.deepEqual(
      report.verdict.reasons.map((reason) => reason.split(':')[0]),
      ['ritualCache']
    )
  })

  for (const [description, variants] of [
    ['another window', { foreignRadio: true }],
    ['a stale locale with identical text', { settingsLocale: 'fr-CA' }],
    ['a radio outside the visible screen', { radioBounds: rect(164, 900, 57, 44) }],
  ]) {
    test(`keeps the predecessor closed when its native witness has ${description}`, (t) => {
      const { status, report, trace } = runIosUpgrade(t, {
        predecessor: { snapshots: [variants] },
      })
      assert.equal(status, 1)
      assert.equal(report.iosDisplay.predecessorTheme.captureValid, true)
      assert.deepEqual(trace.slice(-1), ['predecessor:native-read'])
      assert.ok(!trace.includes('predecessor:flow:cached-ritual'))
      assert.ok(!trace.includes('install:head'))
    })
  }

  test('fails the candidate theme when selected System is checked but the Dark radio is hidden', (t) => {
    const { status, report } = runIosUpgrade(t, {
      candidate: {
        snapshots: [
          { darkValue: 'radio button, unchecked', radioBounds: rect(164, 900, 57, 44) },
        ],
      },
    })
    assert.equal(status, 1)
    assert.equal(report.iosDisplay.candidateTheme.darkRadio, 'unchecked')
    assert.equal(report.iosDisplay.candidateTheme.darkRadioVisible, false)
    assert.equal(report.observations.theme.pass, false)
    assert.equal(report.observations.install.pass, true)
    assert.equal(report.observations.photoSave.pass, true)
  })

  test('polls only for a bounded time while the visible native Dark radio remains unchecked', (t) => {
    const { status, report, trace } = runIosUpgrade(t, {
      candidate: { snapshots: [{ darkValue: 'radio button, unchecked' }] },
    })
    assert.equal(status, 1)
    assert.equal(report.iosDisplay.candidateTheme.darkRadio, 'unchecked')
    assert.equal(report.observations.theme.pass, false)
    const reads = trace.filter((event) => event === 'candidate:native-read').length
    assert.ok(reads > 1 && reads <= 16, `native reads: ${reads}`)
  })

  test('does not send a second hierarchy request if the listener changes during the native poll', (t) => {
    const { status, report, trace } = runIosUpgrade(t, {
      predecessor: {
        snapshots: [{ darkValue: 'radio button, unchecked' }, {}],
        losesOwnerAfterFirstRead: true,
      },
    })
    assert.equal(status, 1)
    assert.equal(
      report.iosDisplay.predecessorTheme.captureFailure,
      'driver-listener-unowned'
    )
    assert.equal(trace.filter((event) => event === 'predecessor:native-read').length, 1)
    assert.ok(!trace.includes('install:head'))
  })

  for (const [description, ownerDelays, expectedOwners] of [
    ['slow listener listing', { lsof: 16_000 }, ['lsof:15000']],
    [
      'cumulative listener and owner checks',
      { lsof: 8_000, ps: 8_000 },
      ['lsof:15000', 'ps:7000'],
    ],
  ]) {
    test(`exhausts one native poll budget before curl on ${description}`, (t) => {
      const { status, report, trace } = runIosUpgrade(t, { predecessor: { ownerDelays } })
      assert.equal(status, 1)
      assert.equal(
        report.iosDisplay.predecessorTheme.captureFailure,
        'poll-deadline-expired'
      )
      assert.deepEqual(
        trace.filter((event) => event.startsWith('predecessor:owner:')),
        expectedOwners.map((event) => `predecessor:owner:${event}`)
      )
      assert.ok(!trace.includes('predecessor:native-read'))
      assert.ok(!trace.includes('install:head'))
      assert.ok(!JSON.stringify(report).includes(PRIVATE_HIERARCHY_TEXT))
    })
  }

  test('preserves the original Sombre visibility failure even when the later native radio is checked', (t) => {
    const { status, report, trace } = runIosUpgrade(t, { prepareRed: true })
    assert.equal(status, 1)
    assert.equal(report.iosDisplay.predecessorPrepareFailure.darkRadio, 'checked')
    const prepare = report.steps.find(({ name }) => name === 'base-release-use')
    assert.equal(prepare.pass, false)
    assert.ok(prepare.error.includes(SOMBRE_VISIBILITY_ERROR))
    assert.ok(!trace.includes('predecessor:flow:cached-ritual'))
    assert.ok(!trace.includes('install:head'))
  })

  for (const failure of [
    'driver-command-failed',
    'driver-listener-unowned',
    'request-failed',
    'response-json-invalid',
    'response-shape-invalid',
  ]) {
    test(`reports ${failure} without replacing the original visibility failure or storing raw data`, (t) => {
      const { status, report, trace } = runIosUpgrade(t, {
        predecessor: { failure },
        prepareRed: true,
      })
      assert.equal(status, 1)
      assert.deepEqual(report.iosDisplay.predecessorPrepareFailure, {
        captureValid: false,
        windowVerified: false,
        route: 'unavailable',
        captureFailure: failure,
      })
      const isRawRead = !['driver-command-failed', 'driver-listener-unowned'].includes(
        failure
      )
      assert.equal(trace.includes('predecessor:native-read'), isRawRead)
      assert.ok(
        report.steps
          .find(({ name }) => name === 'base-release-use')
          .error.includes(SOMBRE_VISIBILITY_ERROR)
      )
      assert.ok(!JSON.stringify(report).includes(PRIVATE_HIERARCHY_TEXT))
    })
  }

  test('keeps localized Dark visibility in iOS flows and the checked-state assertion in Android flows', () => {
    const flow = (name) => {
      const url = new URL(`../../maestro/upgrade/${name}.yaml`, import.meta.url)
      return parseAllDocuments(fs.readFileSync(url, 'utf8')).at(-1).toJSON()
    }
    const text = '${UPGRADE_DARK}'
    const prepare = flow('prepare-ios')
    const visibility = prepare.findIndex((step) => step.assertVisible?.text === text)
    assert.ok(
      visibility >= 0 &&
        visibility < prepare.findIndex((step) => step.tapOn?.text === text)
    )
    assert.equal(prepare[visibility].assertVisible.checked, undefined)
    assert.ok(prepare.every((step) => step.runFlow !== 'home-ritual.yaml'))
    assert.deepEqual(
      flow('theme-ios').find((step) => step.assertVisible?.text === text),
      {
        assertVisible: { text },
      }
    )
    assert.ok(
      flow('prepare').some((step) => step.extendedWaitUntil?.visible?.checked === true)
    )
    assert.ok(flow('theme').some((step) => step.assertVisible?.checked === true))
  })
})
const pkg = (first, last) =>
  [
    'Packages:',
    `  Package [${PKG}] (2c1f3a):`,
    '    versionCode=1 minSdk=24 targetSdk=36',
    `    firstInstallTime=${first}`,
    `    lastUpdateTime=${last}`,
  ].join('\n')
const jobs = (...owners) =>
  [
    'Registered 3 jobs:',
    ...owners.map(
      (owner, i) =>
        `  JOB #u0a190/${i + 1}: 4b6a7f${i} ${owner}/androidx.work.impl.background.systemjob.SystemJobService`
    ),
  ].join('\n')

/** AOSP API 36 historical broadcast shape, with the caller and sink independently mutable. */
function widgetBroadcast(
  provider,
  {
    time = provider === 'Small' ? SMALL_CACHE_PUBLICATION : MEDIUM_CACHE_PUBLICATION,
    sender = PKG,
    pid = CACHE_PUBLISHER_PID,
    uid = CACHE_PUBLISHER_UID,
    user = 0,
    target = PKG,
    action = 'android.appwidget.action.APPWIDGET_UPDATE',
    status = 'DELIVERED',
  } = {}
) {
  const receiver = `OutfitWidgetProvider${provider}`
  return [
    `    Historical Broadcast #${provider === 'Small' ? 1 : 0}:`,
    `      BroadcastRecord{69c33a ${action}/u${user}} to user ${user}`,
    `      Intent { act=${action} flg=0x10 xflg=0x4 cmp=${target}/.${receiver} (has extras) }`,
    '        extras: Bundle[{STRIPPED=1}]',
    `      caller=${sender} ${pid}:${sender}/u0a215 pid=${pid} uid=${uid}`,
    `      enqueueClockTime=${time} dispatchClockTime=${time}`,
    `      ${status} scheduled 0 terminal +1ms (-1) #0: (manifest)`,
    '        ActivityInfo:',
    `          name=${target}.${receiver}`,
    `          packageName=${target}`,
  ].join('\n')
}

const widgetBroadcasts = (small = {}, medium = {}) =>
  `    Historical broadcasts:\n${widgetBroadcast('Medium', medium)}\n${widgetBroadcast('Small', small)}\n`

/** Run the production Android command path without using a device or signalling a host process. */
function runAndroidUpgrade(
  t,
  {
    noBaseCache = false,
    lostJob = false,
    lostJobBeforeInstall = false,
    changedJob = false,
    rolloverBeforeInstall = false,
    cacheBroadcasts = [
      widgetBroadcasts({ time: '2026-12-03 09:12:05.002' }),
      widgetBroadcasts(),
    ],
    cachePublisherChanged = false,
    cacheBoundary = CACHE_BOUNDARY,
    apiPid = 424242,
    harnessPid = 424243,
    processOwner = 'owned',
    failedPause = false,
    unconfirmedHold = false,
    staleHold = false,
    interrupt = null,
    interruptAtPause = false,
  } = {}
) {
  const area = fs.mkdtempSync(path.join(os.tmpdir(), 'upgrade-retention-test-'))
  t.after(() => fs.rmSync(area, { recursive: true, force: true }))
  const traceFile = path.join(area, 'trace.jsonl')
  fs.writeFileSync(
    path.join(area, 'owned-processes.json'),
    JSON.stringify({ apiPid, harnessPid })
  )
  if (staleHold)
    fs.writeFileSync(path.join(area, 'api-hold.json'), JSON.stringify({ held: true }))
  const preload = path.join(area, 'commands.mjs')
  const fixture = {
    area,
    unconfirmedHold,
    traceFile,
    apiPid,
    harnessPid,
    processOwner,
    appId: PKG,
    noBaseCache,
    lostJob,
    lostJobBeforeInstall,
    changedJob,
    rolloverBeforeInstall,
    cacheBroadcasts,
    cachePublisherChanged,
    cacheBoundary,
    cachePublisherPid: CACHE_PUBLISHER_PID,
    cachePublisherUid: CACHE_PUBLISHER_UID,
    failedPause,
    interrupt,
    interruptAtPause,
    basePackage: pkg('2026-12-02 03:10:00', '2026-12-02 03:12:00'),
    headPackage: pkg('2026-12-02 03:10:00', '2026-12-02 03:20:00'),
    jobs: jobs(PKG, 'com.google.android.gms'),
    replacementJobs: jobs(PKG, 'com.google.android.gms').replace(
      'u0a190/1:',
      'u0a190/615:'
    ),
    updatedJobs: jobs(PKG, 'com.google.android.gms').replace('u0a190/1:', 'u0a190/616:'),
    foreignJobs: jobs('com.google.android.gms'),
  }
  fs.writeFileSync(
    preload,
    `
    import fs from 'node:fs'
    import path from 'node:path'
    import cp from 'node:child_process'
    import { syncBuiltinESMExports } from 'node:module'
    const fixture = ${JSON.stringify(fixture)}
    const record = (name) => fs.appendFileSync(fixture.traceFile, JSON.stringify(name) + '\\n')
    const ok = (stdout = '') => ({ status: 0, stdout, stderr: '' })
    let candidate = false
    let scheduled = false
    let predecessorSamples = 0
    let cacheIdentityReads = 0
    let cacheBroadcastReads = 0
    let apiPaused = false
    let driverInstalled = false
    const killSelf = process.kill.bind(process, process.pid)
    const spawnSync = cp.spawnSync
    process.kill = (pid, signal) => {
      if (pid !== fixture.apiPid || !['SIGUSR2', 'SIGCONT'].includes(signal))
        throw new Error('unexpected signal target')
      record(signal)
      if (fixture.failedPause && signal === 'SIGUSR2') {
        throw Object.assign(new Error('kill ESRCH'), { code: 'ESRCH' })
      }
      apiPaused = signal === 'SIGUSR2'
      const confirmed = path.join(fixture.area, 'api-hold.json')
      if (!apiPaused) fs.rmSync(confirmed, { force: true })
      else if (!fixture.unconfirmedHold) fs.writeFileSync(confirmed, JSON.stringify({ held: true }))
      if (fixture.interruptAtPause && signal === 'SIGUSR2') {
        record('interrupt:' + fixture.interrupt)
        killSelf(fixture.interrupt)
        spawnSync('sleep', ['0.05'])
      }
      return true
    }
    cp.spawnSync = (bin, args, options) => {
      if (bin === 'ps') {
        const expected = ['-ww', '-p', String(fixture.apiPid), '-o', 'ppid=', '-o', 'args=']
        if (JSON.stringify(args) !== JSON.stringify(expected) || options.timeout !== 2000)
          throw new Error('unexpected process ownership command')
        record('process:api-owner')
        if (fixture.processOwner === 'missing') return { status: 1, stdout: '', stderr: '' }
        const owner = fixture.processOwner === 'wrong parent' ? 424244 : fixture.harnessPid
        const entry = 'scripts/lib/story68-api-entry.mjs'
        const command = process.execPath + ' ' + entry
        const argv = fixture.processOwner === 'wrong command' ? command + '.lookalike' : command
        return ok('    ' + owner + ' ' + argv + '\\n')
      }
      if (args[0] === 'scripts/run-story68-native.mjs') {
        record('harness:' + args[1] + (args[1] === 'flow' ? ':' + args[args.indexOf('--flow') + 1] : ''))
        return ok()
      }
      if (bin === 'sleep') return ok()
      if (args.at(-1)?.endsWith('.yaml')) {
        driverInstalled = true
        const flow = args.at(-1).split('/').slice(-2).join('/')
        record('flow:' + flow)
        if (!candidate && apiPaused && flow === 'upgrade/cached-ritual.yaml') {
          if (fixture.interrupt && !fixture.interruptAtPause) {
            record('interrupt:' + fixture.interrupt)
            // Deliver the kernel signal while the runner is in a synchronous command.
            killSelf(fixture.interrupt)
            spawnSync('sleep', ['0.05'])
          }
          if (fixture.noBaseCache)
            return { status: 1, stdout: '', stderr: 'cached member outfit absent' }
        }
        return ok()
      }
      if (path.basename(bin) !== 'adb') throw new Error('unexpected fixture command ' + bin)
      const command = args.slice(2).join(' ')
      if (command === 'shell pm list packages -U --user 0 ' + fixture.appId) {
        record('cache:uid')
        return ok('package:' + fixture.appId + ' uid:' + fixture.cachePublisherUid + '\\n')
      }
      if (command === 'shell pidof ' + fixture.appId) {
        record('cache:pid')
        const changed = cacheIdentityReads++ > 0 && fixture.cachePublisherChanged
        return ok(String(fixture.cachePublisherPid + Number(changed)))
      }
      if (command === 'shell date +%Y-%m-%dT%H:%M:%S.%3N') {
        record('cache:boundary')
        return ok(fixture.cacheBoundary)
      }
      if (command === 'shell dumpsys activity broadcasts ' + fixture.appId) {
        record('cache:publication')
        return ok(fixture.cacheBroadcasts[Math.min(cacheBroadcastReads++, fixture.cacheBroadcasts.length - 1)])
      }
      if (command.startsWith('install ')) {
        candidate = path.basename(args.at(-1)) === 'head.apk'
        if (candidate && fixture.lostJob) scheduled = false
        record('adb:' + args.slice(2, -1).join(' ') + ' ' + path.basename(args.at(-1)))
      }
      if (command === 'shell am force-stop ' + fixture.appId) {
        scheduled = false
        record('app:force-stop')
      }
      if (command === 'shell am start -W -n ' + fixture.appId + '/.MainActivity') {
        scheduled = true
        record(candidate ? 'app:head-launch' : 'app:base-launch')
      }
      if (command === 'shell dumpsys jobscheduler') {
        record(candidate ? 'sample:head-jobs' : 'sample:base-jobs')
        if (!scheduled) return ok(fixture.foreignJobs)
        if (!candidate) predecessorSamples += 1
        if (!candidate && fixture.lostJobBeforeInstall && predecessorSamples > 1)
          return ok(fixture.foreignJobs)
        if (candidate && fixture.changedJob) return ok(fixture.updatedJobs)
        if (fixture.rolloverBeforeInstall && (candidate || predecessorSamples > 1))
          return ok(fixture.replacementJobs)
        return ok(fixture.jobs)
      }
      if (command === 'shell dumpsys package ' + fixture.appId) {
        record(candidate ? 'sample:head-package' : 'sample:base-package')
        return ok(candidate ? fixture.headPackage : fixture.basePackage)
      }
      if (command.startsWith('shell pm uninstall ')) driverInstalled = false
      if (command === 'shell pm list packages dev.mobile.maestro')
        return ok(driverInstalled ? 'package:dev.mobile.maestro\\npackage:dev.mobile.maestro.test\\n' : '')
      if (command === 'shell pm list instrumentation')
        return ok('instrumentation:dev.mobile.maestro.test/androidx.test.runner.AndroidJUnitRunner (target=dev.mobile.maestro)\\n')
      return ok()
    }
    syncBuiltinESMExports()
  `
  )
  const result = spawnSync(
    process.execPath,
    [
      '--import',
      preload,
      fileURLToPath(new URL('../run-upgrade-journey.mjs', import.meta.url)),
      '--platform',
      'android',
      '--device',
      path.basename(area),
      '--harness',
      area,
      '--out',
      area,
      '--base-debug',
      path.join(area, 'base-debug.apk'),
      '--base',
      path.join(area, 'base.apk'),
      '--head',
      path.join(area, 'head.apk'),
    ],
    { encoding: 'utf8', timeout: 10_000 }
  )
  assert.ifError(result.error)
  const reportFile = path.join(area, 'upgrade-report.json')
  if (!interrupt) assert.ok(fs.existsSync(reportFile), result.stderr)
  return {
    status: result.status,
    report: fs.existsSync(reportFile)
      ? JSON.parse(fs.readFileSync(reportFile, 'utf8'))
      : null,
    trace: fs.readFileSync(traceFile, 'utf8').trim().split('\n').map(JSON.parse),
  }
}

describe('Android D13 journey', () => {
  test('uses an offline baseline, measures a normal replacement, and resets tabs for each probe', (t) => {
    const { status, report, trace } = runAndroidUpgrade(t)
    assert.equal(status, 0, JSON.stringify(report))
    assert.deepEqual(report.baselineCachePublication, {
      pass: true,
      locale: 'fr-FR',
      pid: CACHE_PUBLISHER_PID,
      uid: CACHE_PUBLISHER_UID,
      boundary: CACHE_BOUNDARY,
      smallEnqueuedAt: SMALL_CACHE_PUBLICATION,
      mediumEnqueuedAt: MEDIUM_CACHE_PUBLICATION,
    })
    assert.equal(report.baselineRitualCache.pass, true)
    assert.deepEqual(report.backgroundTaskJobs, {
      before: [{ id: 'u0a190/1', service: JOB_SERVICE }],
      after: [{ id: 'u0a190/1', service: JOB_SERVICE }],
    })
    const commands = trace.filter((event) => event !== 'process:api-owner')
    assert.ok(trace.filter((event) => event === 'process:api-owner').length >= 2)
    assert.deepEqual(commands.slice(commands.indexOf('flow:upgrade/prepare.yaml')), [
      'flow:upgrade/prepare.yaml',
      'flow:upgrade/cached-ritual.yaml',
      'cache:uid',
      'cache:pid',
      'cache:boundary',
      'flow:upgrade/refresh-ritual.yaml',
      'cache:publication',
      'cache:publication',
      'cache:pid',
      'SIGUSR2',
      'app:force-stop',
      'app:base-launch',
      'flow:upgrade/cached-ritual.yaml',
      'SIGCONT',
      'sample:base-jobs',
      'sample:base-package',
      'SIGUSR2',
      'sample:base-jobs',
      'adb:install -r head.apk',
      'sample:head-package',
      'sample:head-jobs',
      'app:head-launch',
      'flow:upgrade/cached-ritual.yaml',
      'SIGCONT',
      'flow:upgrade/session.yaml',
      'flow:story65/open-app.yaml',
      'flow:upgrade/locale.yaml',
      'flow:story65/open-app.yaml',
      'flow:upgrade/theme.yaml',
      'flow:story65/open-app.yaml',
      'harness:flow:release-open-outfit',
      'harness:snapshot',
      'harness:flow:save',
      'harness:extract',
    ])
  })

  for (const [description, reply] of [
    [
      'a stale event equal to the boundary',
      widgetBroadcasts({ time: '2026-12-03 09:12:05.002' }),
    ],
    ['only the small widget', `${widgetBroadcast('Small')}\n`],
    [
      'a foreign sender with the expected UID',
      widgetBroadcasts({}, { sender: `${PKG}.other` }),
    ],
    ['a foreign UID', widgetBroadcasts({}, { uid: CACHE_PUBLISHER_UID + 1 })],
    ['a previous PID', widgetBroadcasts({}, { pid: CACHE_PUBLISHER_PID - 1 })],
    ['another Android user', widgetBroadcasts({}, { user: 10 })],
    ['a lookalike provider package', widgetBroadcasts({}, { target: `${PKG}.other` })],
    [
      'a different action',
      widgetBroadcasts({}, { action: 'android.intent.action.SCREEN_ON' }),
    ],
    ['an undelivered manifest receiver', widgetBroadcasts({}, { status: 'SKIPPED' })],
    [
      'delivery outside the allowed pair interval',
      widgetBroadcasts({}, { time: '2026-12-03 09:12:06.004' }),
    ],
  ]) {
    test(`keeps the predecessor running when cache evidence contains ${description}`, (t) => {
      const { status, report, trace } = runAndroidUpgrade(t, { cacheBroadcasts: [reply] })
      assert.equal(status, 1)
      assert.ok(report.verdict.reasons.includes('upgrade_cache_publication_missing'))
      assert.equal(trace.filter((event) => event === 'cache:publication').length, 10)
      assert.ok(!trace.includes('SIGUSR2'))
      assert.ok(!trace.includes('app:force-stop'))
      assert.ok(!trace.includes('adb:install -r head.apk'))
    })
  }

  test('stops before the cold probe if the publisher PID changes after the accepted pair', (t) => {
    const { status, report, trace } = runAndroidUpgrade(t, {
      cachePublisherChanged: true,
    })
    assert.equal(status, 1)
    assert.ok(report.verdict.reasons.includes('upgrade_cache_publisher_changed'))
    assert.deepEqual(trace.slice(-2), ['cache:publication', 'cache:pid'])
    assert.ok(!trace.includes('SIGUSR2'))
    assert.ok(!trace.includes('app:force-stop'))
  })

  test('refuses to start the refresh with an invalid device clock', (t) => {
    const { status, report, trace } = runAndroidUpgrade(t, {
      cacheBoundary: 'unavailable',
    })
    assert.equal(status, 1)
    assert.ok(report.verdict.reasons.includes('upgrade_cache_publication_clock_invalid'))
    assert.equal(trace.at(-1), 'cache:boundary')
    assert.ok(!trace.includes('SIGUSR2'))
  })

  test('resumes the API and stops before replacement if the predecessor cannot prove cached data', (t) => {
    const { status, report, trace } = runAndroidUpgrade(t, { noBaseCache: true })
    assert.equal(status, 1)
    assert.equal(
      report.steps.find((step) => step.name === 'base-offline-ritual-cache').pass,
      false
    )
    assert.deepEqual(trace.slice(-2), ['flow:upgrade/cached-ritual.yaml', 'SIGCONT'])
    assert.ok(!trace.includes('adb:install -r head.apk'))
  })

  test('records job loss before candidate startup even if the candidate can schedule again', (t) => {
    const { status, report, trace } = runAndroidUpgrade(t, { lostJob: true })
    assert.equal(status, 1)
    assert.equal(report.observations.backgroundTask.pass, false)
    assert.deepEqual(report.backgroundTaskJobs.after, [])
    assert.equal(report.observations.ritualCache.pass, true)
    assert.ok(trace.indexOf('sample:head-jobs') < trace.indexOf('app:head-launch'))
  })

  test('compares the job that exists immediately before replacement after a predecessor rollover', (t) => {
    const { status, report, trace } = runAndroidUpgrade(t, {
      rolloverBeforeInstall: true,
    })
    assert.equal(status, 0, JSON.stringify(report.observations.backgroundTask))
    assert.deepEqual(report.backgroundTaskJobs, {
      before: [{ id: 'u0a190/615', service: JOB_SERVICE }],
      after: [{ id: 'u0a190/615', service: JOB_SERVICE }],
    })
    const install = trace.indexOf('adb:install -r head.apk')
    assert.deepEqual(trace.slice(install - 2, install), ['SIGUSR2', 'sample:base-jobs'])
    assert.ok(trace.indexOf('sample:head-jobs') < trace.indexOf('app:head-launch'))
  })

  test('resumes the API and stops before replacement when the final predecessor sample has no job', (t) => {
    const { status, report, trace } = runAndroidUpgrade(t, { lostJobBeforeInstall: true })
    assert.equal(status, 1)
    assert.ok(report.verdict.reasons.includes('upgrade_task_missing_at_replacement'))
    assert.deepEqual(trace.slice(-3), ['SIGUSR2', 'sample:base-jobs', 'SIGCONT'])
    assert.ok(!trace.includes('adb:install -r head.apk'))
  })

  test('fails replacement when a different app job survives before candidate startup', (t) => {
    const { status, report, trace } = runAndroidUpgrade(t, { changedJob: true })
    assert.equal(report.backgroundTaskJobs.before.length, 1)
    assert.equal(report.backgroundTaskJobs.after.length, 1)
    assert.notDeepEqual(report.backgroundTaskJobs.before, report.backgroundTaskJobs.after)
    assert.equal(report.observations.backgroundTask.pass, false)
    assert.equal(status, 1)
    assert.ok(trace.indexOf('sample:head-jobs') < trace.indexOf('app:head-launch'))
  })

  for (const [reason, apiPid] of [
    ['the caller process group', 0],
    ['a negative process group', -424242],
    ['init', 1],
    ['the harness process', 424243],
  ]) {
    test(`refuses to pause ${reason}`, (t) => {
      const { status, report, trace } = runAndroidUpgrade(t, { apiPid })
      assert.equal(status, 1)
      assert.match(JSON.stringify(report.steps.at(-1)), /upgrade_api_pid_required/)
      assert.ok(!trace.includes('process:api-owner'))
      assert.ok(!trace.includes('SIGUSR2'))
      assert.ok(!trace.includes('SIGCONT'))
      assert.ok(!trace.includes('adb:install -r head.apk'))
    })
  }

  test('refuses to pause when the harness PID is missing', (t) => {
    const { status, report, trace } = runAndroidUpgrade(t, { harnessPid: null })
    assert.equal(status, 1)
    assert.match(JSON.stringify(report.steps.at(-1)), /upgrade_api_pid_required/)
    assert.ok(!trace.includes('process:api-owner'))
    assert.ok(!trace.includes('SIGUSR2'))
  })

  for (const processOwner of ['missing', 'wrong parent', 'wrong command']) {
    test(`refuses a valid PID with a ${processOwner} owner`, (t) => {
      const { status, report, trace } = runAndroidUpgrade(t, { processOwner })
      assert.equal(status, 1)
      assert.match(JSON.stringify(report.steps.at(-1)), /upgrade_api_process_not_owned/)
      assert.equal(trace.at(-1), 'process:api-owner')
      assert.ok(!trace.includes('SIGUSR2'))
      assert.ok(!trace.includes('SIGCONT'))
    })
  }

  test('does not resume an API it failed to pause', (t) => {
    const { status, trace } = runAndroidUpgrade(t, { failedPause: true })
    assert.equal(status, 1)
    assert.deepEqual(trace.slice(-1), ['SIGUSR2'])
    assert.ok(!trace.includes('SIGCONT'))
  })

  for (const staleHold of [false, true])
    test(`never reads the cache under an unconfirmed hold${staleHold ? ', nor on an older confirmation' : ''}`, (t) => {
      const { status, report, trace } = runAndroidUpgrade(t, {
        unconfirmedHold: true,
        staleHold,
      })
      assert.equal(status, 1)
      assert.ok(report.verdict.reasons.includes('upgrade_api_hold_unconfirmed'))
      // The API is released again, and the app was never stopped or reopened.
      assert.deepEqual(trace.slice(-2), ['SIGUSR2', 'SIGCONT'])
      assert.ok(!trace.includes('app:force-stop'))
    })

  for (const [interrupt, code] of [
    ['SIGINT', 130],
    ['SIGTERM', 143],
  ]) {
    test(`resumes exactly once and preserves ${interrupt} exit semantics`, (t) => {
      const { status, trace } = runAndroidUpgrade(t, {
        interrupt,
        noBaseCache: interrupt === 'SIGTERM',
      })
      assert.equal(status, code)
      assert.equal(trace.filter((item) => item === 'SIGCONT').length, 1)
      assert.deepEqual(trace.slice(-2), [`interrupt:${interrupt}`, 'SIGCONT'])
      assert.ok(!trace.includes('adb:install -r head.apk'))
    })
  }

  test('resumes when TERM arrives as soon as STOP is sent', (t) => {
    const { status, trace } = runAndroidUpgrade(t, {
      interrupt: 'SIGTERM',
      interruptAtPause: true,
    })
    assert.equal(status, 143)
    assert.equal(trace.filter((event) => event === 'SIGCONT').length, 1)
    assert.ok(trace.indexOf('SIGCONT') > trace.indexOf('interrupt:SIGTERM'))
    assert.ok(!trace.includes('adb:install -r head.apk'))
  })

  test('the offline flow needs a visible cached member outfit and excludes fallback UI', () => {
    const flow = new URL('../../maestro/upgrade/cached-ritual.yaml', import.meta.url)
    const documents = parseAllDocuments(fs.readFileSync(flow, 'utf8'))
    assert.deepEqual(
      documents.flatMap((document) => document.errors),
      []
    )
    const steps = documents[1].toJS()
    assert.equal(steps[0].runFlow, 'home-ritual.yaml')
    assert.ok(
      steps.some(
        (step) =>
          step.scrollUntilVisible?.element.id === 'outfit-recommendation-card' &&
          step.scrollUntilVisible.direction === 'DOWN'
      )
    )
    assert.deepEqual(
      steps.flatMap((step) => step.assertNotVisible?.id ?? []),
      ['hero-retry', 'home-session-unavailable']
    )
  })
})

test('online cache rewarming changes tabs and verifies Home is using the configured locale', () => {
  const flow = new URL('../../maestro/upgrade/refresh-ritual.yaml', import.meta.url)
  const documents = parseAllDocuments(fs.readFileSync(flow, 'utf8'))
  assert.deepEqual(
    documents.flatMap((document) => document.errors),
    []
  )
  assert.deepEqual(documents.at(-1).toJSON(), [
    { runFlow: '../story65/open-settings-tab.yaml' },
    { runFlow: 'cached-ritual.yaml' },
    {
      extendedWaitUntil: {
        visible: { id: 'live-font-env-home~.*~${MAESTRO_LOCALE}' },
        timeout: 15000,
      },
    },
  ])
})

describe('android install', () => {
  test('reads both install times', () => {
    assert.deepEqual(
      androidPackageTimes(pkg('2026-12-02 03:10:00', '2026-12-02 03:20:00')),
      {
        firstInstallTime: '2026-12-02 03:10:00',
        lastUpdateTime: '2026-12-02 03:20:00',
      }
    )
  })
  test('an update in place keeps the first install time and moves the update time', () => {
    const result = androidUpdatedInPlace(
      pkg('2026-12-02 03:10:00', '2026-12-02 03:12:00'),
      pkg('2026-12-02 03:10:00', '2026-12-02 03:20:00')
    )
    assert.equal(result.pass, true)
  })
  for (const [what, before, after, reason] of [
    [
      'a reinstall',
      pkg('2026-12-02 03:10:00', '2026-12-02 03:12:00'),
      pkg('2026-12-02 03:20:00', '2026-12-02 03:20:00'),
      /reinstalled/,
    ],
    [
      'no update at all',
      pkg('2026-12-02 03:10:00', '2026-12-02 03:12:00'),
      pkg('2026-12-02 03:10:00', '2026-12-02 03:12:00'),
      /no update/,
    ],
    [
      'an app gone after the update',
      pkg('2026-12-02 03:10:00', 'x'),
      '',
      /not installed/,
    ],
  ])
    test(`${what} is not an update in place`, () => {
      const result = androidUpdatedInPlace(before, after)
      assert.equal(result.pass, false)
      assert.match(result.detail, reason)
    })
})

describe('android background task', () => {
  test("counts only the package's own jobs", () => {
    assert.equal(scheduledJobs(jobs(PKG, 'com.google.android.gms', PKG), PKG), 2)
    assert.equal(scheduledJobs(jobs('com.couturecast.story68x'), PKG), 0)
    assert.equal(scheduledJobs(jobs('com.couturecast.app'), PKG), 0)
  })
  test('retains the same UID, job ID and service when the dump instance hash changes', () => {
    const before = jobs(PKG)
    const after = before.replace('4b6a7f0', 'aaffa7f')
    assert.equal(backgroundTaskRetained(before, after, PKG).pass, true)
  })

  test('fails when only a subset of the original jobs survives', () => {
    assert.equal(backgroundTaskRetained(jobs(PKG, PKG), jobs(PKG), PKG).pass, false)
  })
  for (const [description, original, replacement] of [
    ['owner UID', 'u0a190', 'u0a191'],
    ['job ID', '/1:', '/615:'],
    ['service', 'SystemJobService', 'AnotherService'],
  ]) {
    test(`a change in the ${description} fails even with the same package and count`, () => {
      const before = jobs(PKG)
      const after = before.replace(original, replacement)
      assert.equal(scheduledJobs(after, PKG), 1)
      assert.equal(backgroundTaskRetained(before, after, PKG).pass, false)
    })
  }

  test('a job lost in the update fails', () => {
    const result = backgroundTaskRetained(jobs(PKG), jobs('com.google.android.gms'), PKG)
    assert.equal(result.pass, false)
    assert.match(result.detail, /none after/)
  })
  test('a previous build that never registered proves nothing', () => {
    const result = backgroundTaskRetained(jobs(), jobs(PKG), PKG)
    assert.equal(result.pass, false)
    assert.match(result.detail, /registered no job/)
  })
})

describe('ios install', () => {
  const containers = (t) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'upgrade-container-'))
    t.after(() => fs.rmSync(root, { recursive: true, force: true }))
    const before = path.join(root, 'A1')
    fs.mkdirSync(before)
    return { root, before, marked: markIosContainer(before) }
  }
  test('the same data is retained, also under the new path an install gives it', (t) => {
    const { root, before, marked } = containers(t)
    assert.equal(iosContainerRetained(marked, `${before}\n`).pass, true)
    const after = path.join(root, 'B2')
    fs.renameSync(before, after)
    assert.deepEqual(iosContainerRetained(marked, after), {
      pass: true,
      detail: 'same data, new container path',
    })
  })
  test('a new or emptied data container is lost data', (t) => {
    const { root, before, marked } = containers(t)
    const other = path.join(root, 'B2')
    fs.mkdirSync(other)
    assert.equal(iosContainerRetained(marked, other).pass, false)
    fs.rmSync(path.join(before, 'Documents'), { recursive: true })
    assert.equal(iosContainerRetained(marked, before).pass, false)
  })
  test('no container is no install', (t) => {
    const { marked } = containers(t)
    assert.equal(iosContainerRetained(marked, '').pass, false)
  })
})

describe('the verdict', () => {
  const all = (platform, change = {}) => ({
    ...Object.fromEntries(RETAINED[platform].map((item) => [item, { pass: true }])),
    ...change,
  })

  test('each platform retains its own items', () => {
    assert.deepEqual(RETAINED.android, [
      'install',
      'session',
      'ritualCache',
      'locale',
      'theme',
      'backgroundTask',
      'photoSave',
    ])
    assert.deepEqual(RETAINED.ios, [
      'install',
      'session',
      'ritualCache',
      'locale',
      'theme',
      'scene',
      'deepLink',
      'photoGrant',
      'photoSave',
      'photoDenied',
    ])
    for (const platform of ['android', 'ios'])
      assert.deepEqual(retentionVerdict(platform, all(platform)), {
        pass: true,
        reasons: [],
      })
  })

  for (const platform of ['android', 'ios'])
    for (const item of RETAINED[platform]) {
      test(`${platform}: a lost ${item} fails`, () => {
        const verdict = retentionVerdict(
          platform,
          all(platform, { [item]: { pass: false, detail: 'lost' } })
        )
        assert.deepEqual(verdict, { pass: false, reasons: [`${item}: lost`] })
      })
      test(`${platform}: an unobserved ${item} fails`, () => {
        const observations = all(platform)
        delete observations[item]
        assert.deepEqual(retentionVerdict(platform, observations).reasons, [
          `${item}: not observed`,
        ])
      })
    }

  test('the iOS simulator claims no background task, and Android no scene', () => {
    assert.deepEqual(
      retentionVerdict('ios', all('ios', { backgroundTask: { pass: true } })).reasons,
      ['backgroundTask: not a ios item']
    )
    assert.equal(
      retentionVerdict('android', all('android', { scene: { pass: true } })).pass,
      false
    )
  })

  test('a truthy pass that is not true fails', () => {
    assert.equal(
      retentionVerdict('android', all('android', { session: { pass: 'yes' } })).pass,
      false
    )
  })

  test('an unknown platform is refused', () => {
    assert.throws(() => retentionVerdict('web', {}), /upgrade_platform_invalid/)
  })
})

describe('the flow env', () => {
  const catalog = (locale) =>
    JSON.parse(fs.readFileSync(`apps/mobile/assets/locales/${locale}.json`, 'utf8'))

  test('labels come from the member language the app ships', () => {
    const env = upgradeFlowEnv({
      locale: 'fr-FR',
      appId: 'com.couturecast.story68',
      platform: 'android',
      catalog,
    })
    assert.equal(env.MAESTRO_LOCALE, 'fr-FR')
    assert.equal(env.UPGRADE_DARK, catalog('fr-FR').display.dark)
    assert.equal(env.MAESTRO_ENABLED, catalog('fr-FR').community.notifications.enabled)
    assert.notEqual(env.UPGRADE_DARK, catalog('en-US').display.dark)
  })

  test('a language that reads as English, or lacks a label, is refused', () => {
    const english = catalog('en-US')
    assert.throws(
      () =>
        upgradeFlowEnv({
          locale: 'en-CA',
          appId: 'x',
          platform: 'ios',
          catalog: (locale) => (locale === 'en-CA' ? english : english),
        }),
      /upgrade_locale_not_distinct/
    )
    assert.throws(
      () =>
        upgradeFlowEnv({
          locale: 'fr-FR',
          appId: 'x',
          platform: 'ios',
          catalog: (locale) => (locale === 'fr-FR' ? { display: {} } : english),
        }),
      /upgrade_catalog_incomplete/
    )
  })
})

// Story 6.15c T10 (spec-6-15 D13 Step 2): the simulator's Photos grants, read from its TCC row.
describe('iosPhotoAccess', () => {
  test('add-only granted with read denied, the state the update must keep', () => {
    assert.deepEqual(iosPhotoAccess('{"read":0,"addOnly":2}'), {
      read: false,
      addOnly: true,
    })
    assert.deepEqual(iosPhotoAccess('{"read":null,"addOnly":2}'), {
      read: false,
      addOnly: true,
    })
  })
  test('full or limited read access counts as read', () => {
    assert.equal(iosPhotoAccess('{"read":2,"addOnly":2}').read, true)
    assert.equal(iosPhotoAccess('{"read":3,"addOnly":null}').read, true)
  })
  test('a denied or missing add-only row is no add-only grant', () => {
    assert.equal(iosPhotoAccess('{"read":null,"addOnly":0}').addOnly, false)
    assert.equal(iosPhotoAccess('{"read":null,"addOnly":null}').addOnly, false)
  })
})
