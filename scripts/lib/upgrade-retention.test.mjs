// Learning path Step 111: Expo SDK 55 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-111-expo-sdk-55-upgrade
// Learning path Step 119: Expo SDK 56 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-119-expo-sdk-56-upgrade
//
// Story 6.15b review finding 7 (spec-6-15 D13): what counts as retained after the head's Release
// build is installed over the previous step's.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { describe, test } from 'node:test'
import {
  RETAINED,
  androidPackageTimes,
  androidUpdatedInPlace,
  backgroundTaskRetained,
  iosContainerRetained,
  iosPhotoAccess,
  retentionVerdict,
  scheduledJobs,
  upgradeFlowEnv,
} from './upgrade-retention.mjs'

const PKG = 'com.couturecast.story68'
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
  test('a job before and after the update is retained', () => {
    assert.equal(backgroundTaskRetained(jobs(PKG), jobs(PKG), PKG).pass, true)
  })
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
  const container =
    '/Users/runner/Library/Developer/CoreSimulator/Devices/X/data/Containers/Data/Application/A1'
  test('the same data container is retained', () => {
    assert.equal(iosContainerRetained(`${container}\n`, container).pass, true)
  })
  test('a new data container is a reinstall', () => {
    assert.equal(iosContainerRetained(container, `${container}B`).pass, false)
  })
  test('no container is no install', () => {
    assert.equal(iosContainerRetained('', container).pass, false)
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
