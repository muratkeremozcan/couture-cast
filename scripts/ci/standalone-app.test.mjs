// Learning path Step 132: Build the standalone app once.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-132-build-the-standalone-app-once
//
// The checks that decide whether a reused native shell carries this commit's app, and the CI wiring
// that makes every device job run them on one file.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { createHmac } from 'node:crypto'
import { describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { parse } from 'yaml'
import {
  APP_FILES,
  APP_JOB_LIMIT_SECONDS,
  APP_JOB_RUNS,
  APP_LAYOUT,
  PACKAGE_ID,
  REUSED_SHELL_STEP,
  appJobTiming,
  assertExportedSources,
  assertStandaloneApp,
  digest,
  hermesCode,
  hermesStrings,
  localSupabaseKey,
  nativeDifferences,
  parseArguments,
  parseBadging,
  prepareApp,
  scanStandaloneApp,
  standaloneBuildEnv,
} from './standalone-app.mjs'
import { E2E_ACCESS_TOKEN_SENTINEL } from './revenuecat-bundle-scan.mjs'
import {
  STORY68_API_ORIGIN,
  STORY68_AUTH_ORIGIN,
} from '../lib/story68-public-build-env.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const commit = 'a'.repeat(40)
const earlierCommit = 'b'.repeat(40)
const anonKey = localSupabaseKey('anon')

/**
 * A Hermes bundle that holds `strings`, laid out as the real ones: a 128 byte header, one entry per
 * string, the strings end to end, and a 20 byte footer. `source` and `footer` fill the two checksums.
 */
function hermesBundle(strings, { source = 1, footer = 2 } = {}) {
  const storage = Buffer.from(strings.join(''), 'latin1')
  const long = strings.filter((text) => text.length >= 255)
  const header = Buffer.alloc(128)
  Buffer.from('c61fbc03c103191f', 'hex').copy(header)
  header.fill(source, 12, 32)
  const entries = Buffer.alloc(4 * strings.length)
  const overflow = Buffer.alloc(8 * long.length)
  let offset = 0
  strings.forEach((text, at) => {
    const index = long.indexOf(text)
    if (index >= 0) {
      overflow.writeUInt32LE(offset, 8 * index)
      overflow.writeUInt32LE(text.length, 8 * index + 4)
    }
    const [place, length] = index >= 0 ? [index, 255] : [offset, text.length]
    entries.writeUInt32LE(((length << 24) | (place << 1)) >>> 0, 4 * at)
    offset += text.length
  })
  for (const [at, value] of [
    [8, 99],
    [32, 128 + entries.length + overflow.length + storage.length + 20],
    [52, strings.length],
    [56, long.length],
    [60, storage.length],
  ])
    header.writeUInt32LE(value, at)
  return Buffer.concat([header, entries, overflow, storage, Buffer.alloc(20, footer)])
}
const bundleOf = (...texts) =>
  hermesBundle([STORY68_API_ORIGIN, STORY68_AUTH_ORIGIN, anonKey, ...texts])

/** What readApp returns for the right app of `commit`, with `changes` applied. */
function appFacts(changes = {}) {
  const bundle = changes.bundle ?? bundleOf('screen text of this commit')
  return {
    packageId: PACKAGE_ID,
    debuggable: false,
    sha256: 'c'.repeat(64),
    record: { platform: 'android', commit, bundleSha256: digest(bundle) },
    config: {
      extra: {
        supabaseUrl: STORY68_AUTH_ORIGIN,
        supabaseAnonKey: anonKey,
        posthogApiKey: '',
      },
    },
    bundle,
    ...changes,
  }
}
/** A temporary folder of text files, removed with its test. A null text leaves the file out. */
function folder(t, files) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'standalone-app-test-'))
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }))
  for (const [name, text] of Object.entries(files)) {
    if (text === null) continue
    fs.mkdirSync(path.dirname(path.join(directory, name)), { recursive: true })
    fs.writeFileSync(path.join(directory, name), text)
  }
  return directory
}
const expected = { platform: 'android', commit, sha256: 'c'.repeat(64) }

describe('an app is accepted only when it is this commit, local and not debuggable', () => {
  test('the app prepared for the commit passes', () => {
    assert.doesNotThrow(() => assertStandaloneApp(appFacts(), expected))
  })

  test('a shell whose JavaScript was not replaced fails the commit check', () => {
    const shell = appFacts({ bundle: bundleOf('screen text of an earlier commit') })
    shell.record.commit = earlierCommit
    assert.throws(() => assertStandaloneApp(shell, expected), {
      message: 'standalone_app_commit_mismatch',
    })
  })

  test('a shell straight from the native build, with no record, fails the commit check', () => {
    assert.throws(() => assertStandaloneApp(appFacts({ record: null }), expected), {
      message: 'standalone_app_commit_mismatch',
    })
  })

  test('a new record over the old JavaScript fails, at the seal and in a device job', () => {
    const exported = digest(bundleOf('screen text of this commit'))
    const stale = appFacts({ bundle: bundleOf('screen text of an earlier commit') })
    const sealed = { ...stale.record, bundleSha256: exported }
    assert.throws(() => assertStandaloneApp({ ...stale, record: sealed }, expected), {
      message: 'standalone_app_stale_javascript',
    })
    assert.throws(
      () => assertStandaloneApp(stale, { ...expected, bundleSha256: exported }),
      { message: 'standalone_app_stale_javascript' }
    )
  })

  const config = (extra) => ({
    config: { extra: { ...appFacts().config.extra, ...extra } },
  })
  for (const [title, changes, message] of [
    ['another file', { sha256: 'd'.repeat(64) }, 'standalone_app_sha256_mismatch'],
    [
      'the store package',
      { packageId: 'com.couturecast.app' },
      'standalone_app_package_mismatch',
    ],
    ['a debuggable build', { debuggable: true }, 'standalone_app_debuggable'],
    [
      'an unknown debuggable flag',
      { debuggable: undefined },
      'standalone_app_debuggable',
    ],
    [
      'the app of another platform',
      { record: { ...appFacts().record, platform: 'ios' } },
      'standalone_app_commit_mismatch',
    ],
    [
      'a bundle without the local API address',
      { bundle: hermesBundle([STORY68_AUTH_ORIGIN, anonKey]) },
      'standalone_app_local_value_missing:EXPO_PUBLIC_API_BASE_URL',
    ],
    [
      'a bundle without the local auth address',
      { bundle: hermesBundle([STORY68_API_ORIGIN, anonKey]) },
      'standalone_app_local_value_missing:EXPO_PUBLIC_SUPABASE_URL',
    ],
    [
      'a bundle without the local anon key',
      { bundle: hermesBundle([STORY68_API_ORIGIN, STORY68_AUTH_ORIGIN]) },
      'standalone_app_local_value_missing:EXPO_PUBLIC_SUPABASE_ANON_KEY',
    ],
    [
      'an API port that only starts with the right one',
      { bundle: hermesBundle([`${STORY68_API_ORIGIN}0`, STORY68_AUTH_ORIGIN, anonKey]) },
      'standalone_app_local_value_missing:EXPO_PUBLIC_API_BASE_URL',
    ],
    [
      'an auth address that only starts with the right one',
      { bundle: hermesBundle([STORY68_API_ORIGIN, `${STORY68_AUTH_ORIGIN}0`, anonKey]) },
      'standalone_app_local_value_missing:EXPO_PUBLIC_SUPABASE_URL',
    ],
    [
      'a bundle that is no Hermes bundle',
      { bundle: Buffer.from([STORY68_API_ORIGIN, STORY68_AUTH_ORIGIN, anonKey].join()) },
      'standalone_app_hermes_bundle_required',
    ],
    [
      'a config that names a hosted project',
      config({ supabaseUrl: 'https://project.supabase.co' }),
      'standalone_app_config_not_local',
    ],
    [
      'a config that sends analytics',
      config({ posthogApiKey: 'phc_key' }),
      'standalone_app_config_not_local',
    ],
    ['an app with no config', { config: null }, 'standalone_app_config_not_local'],
  ])
    test(`${title} is refused by name`, () => {
      assert.throws(() => assertStandaloneApp(appFacts(changes), expected), { message })
    })

  test('a check with no full commit refuses every app', () => {
    for (const missing of [undefined, '', 'a'.repeat(7)])
      assert.throws(
        () => assertStandaloneApp(appFacts(), { ...expected, commit: missing }),
        { message: 'standalone_app_commit_required' }
      )
  })
})

describe('preparing the app from a reused shell', () => {
  const earlierText = 'screen text of an earlier commit'
  const thisText = 'screen text of this commit'
  const screen = 'apps/mobile/src/home.tsx'
  const { bundle: bundlePath, config: configPath } = APP_LAYOUT.android

  function apk(file, contents, directory) {
    const zipped = spawnSync('zip', ['-q', '-r', file, '.'], { cwd: contents })
    assert.equal(zipped.status, 0, `zip into ${directory}`)
  }
  /** A checkout whose screen says `thisText`, and a cached shell that says `earlierText`. */
  function setUp(t) {
    const checkout = folder(t, { [screen]: thisText })
    const place = folder(t, { 'published/left-over.apk': 'an app of an earlier run' })
    const shell = path.join(place, 'shell.apk')
    apk(
      shell,
      folder(t, {
        [bundlePath]: bundleOf(earlierText),
        [configPath]: JSON.stringify(appFacts().config),
      }),
      'the shell'
    )
    return { commit, checkout, shell, target: path.join(place, 'published') }
  }
  /**
   * Stands in for the SDK steps. `exported` is what the exporter says and `source` the module text
   * in its source map. `embedded` is what the repacker leaves in the app, and `extra` a file it adds.
   */
  const fakeTools = (
    t,
    { exported = thisText, source = thisText, embedded = exported, extra = {} } = {}
  ) => ({
    async repack(_platform, _shell, working, repacked) {
      fs.mkdirSync(path.join(working, 'bundles'), { recursive: true })
      const bundles = path.join(working, 'bundles')
      fs.writeFileSync(path.join(bundles, 'index.android.bundle'), bundleOf(exported))
      fs.writeFileSync(
        path.join(bundles, 'bundle.map'),
        JSON.stringify({ sources: [`/${screen}`], sourcesContent: [source] })
      )
      const contents = {
        [bundlePath]: bundleOf(embedded),
        [configPath]: JSON.stringify(appFacts().config),
        ...extra,
      }
      apk(repacked, folder(t, contents), 'the repacked app')
    },
    sign: (from, to) => fs.copyFileSync(from, to),
    identify: () => ({ packageId: PACKAGE_ID, debuggable: false, architectures: [] }),
  })
  /** The strings of the published file, read without the code under test. */
  function publishedText(t, target) {
    const file = path.join(target, APP_FILES.android)
    const read = spawnSync('unzip', ['-p', file, bundlePath], { maxBuffer: 1e7 })
    assert.equal(read.status, 0, 'the published app opens')
    return read.stdout.toString('latin1')
  }

  test('the published app says what this commit says, from a shell that said otherwise', async (t) => {
    const options = setUp(t)
    const app = await prepareApp('android', { ...options, tools: fakeTools(t) })
    const text = publishedText(t, options.target)
    assert.ok(text.includes(thisText), 'the new text is in the app')
    assert.ok(!text.includes(earlierText), "the shell's text is gone")
    const file = fs.readFileSync(path.join(options.target, APP_FILES.android))
    assert.equal(app.sha256, digest(file))
    assert.deepEqual(fs.readdirSync(options.target).sort(), [
      'artifact.sha256',
      'commit.txt',
      APP_FILES.android,
    ])
  })

  for (const [title, changes, message] of [
    [
      "a repack that keeps the shell's JavaScript",
      { embedded: earlierText },
      'standalone_app_stale_javascript',
    ],
    [
      'an exporter that answers with an earlier commit, embedded as it came',
      { exported: earlierText, source: earlierText },
      `standalone_app_export_is_stale:/${screen}`,
    ],
    [
      'a Test Store key that only the final package holds',
      { extra: { 'assets/late.txt': `${'test'}_${'AbCdEfGhIjKlMnOpQr'}` } },
      'standalone_app_test_store_key_or_member_token:assets/late.txt',
    ],
  ])
    test(`${title} fails by name and publishes nothing`, async (t) => {
      const options = setUp(t)
      await assert.rejects(
        prepareApp('android', { ...options, tools: fakeTools(t, changes) }),
        { message }
      )
      assert.ok(!fs.existsSync(options.target), 'nothing is left to publish')
    })

  test('an export whose map names no app module proves nothing', (t) => {
    const checkout = folder(t, { [screen]: thisText })
    const map = { sources: ['/node_modules/react/index.js'], sourcesContent: ['x'] }
    assert.throws(() => assertExportedSources(map, checkout), {
      message: 'standalone_app_export_has_no_app_source',
    })
  })

  test('dependencies and generated modules are left out of the source check', (t) => {
    const checkout = folder(t, { [screen]: thisText })
    const map = {
      sources: [
        `/${screen}`,
        '/apps/mobile/node_modules/posthog/index.js',
        '/apps/mobile/app?ctx=abc',
      ],
      sourcesContent: [thisText, 'other', 'generated'],
    }
    assert.equal(assertExportedSources(map, checkout), 1)
  })
})

describe('reading the strings of a Hermes bundle', () => {
  test('gives each string whole, a long one included', () => {
    const long = 'x'.repeat(300)
    assert.deepEqual(
      [...hermesStrings(hermesBundle(['one', long, 'two']))],
      ['one', long, 'two']
    )
  })

  test('refuses a truncated bundle', () => {
    assert.throws(() => hermesStrings(bundleOf('text').subarray(0, 200)), {
      message: 'standalone_app_hermes_bundle_required',
    })
  })
})

describe('the build environment', () => {
  test('keeps the host tools and drops every host value that would reach the app', () => {
    const env = standaloneBuildEnv({
      PATH: '/usr/bin',
      ANDROID_HOME: '/sdk',
      EXPO_PUBLIC_E2E_ACCESS_TOKEN: 'host member token',
      EXPO_PUBLIC_REVENUECAT_TEST_KEY: 'host store key',
      EXPO_PUBLIC_API_BASE_URL: 'https://api.example.test',
      NEXT_PUBLIC_SUPABASE_URL: 'https://project.supabase.co',
      POSTHOG_API_KEY: 'host analytics key',
      STORY65_NATIVE_TEST_BUILD: '1',
      FIREBASE_GOOGLE_SERVICES_FILE: '/host/google-services.json',
    })
    assert.equal(env.PATH, '/usr/bin')
    assert.equal(env.ANDROID_HOME, '/sdk')
    for (const name of [
      'EXPO_PUBLIC_E2E_ACCESS_TOKEN',
      'EXPO_PUBLIC_REVENUECAT_TEST_KEY',
      'NEXT_PUBLIC_SUPABASE_URL',
      'STORY65_NATIVE_TEST_BUILD',
      'FIREBASE_GOOGLE_SERVICES_FILE',
    ])
      assert.ok(!(name in env), `${name} stays out`)
    assert.equal(env.EXPO_PUBLIC_API_BASE_URL, STORY68_API_ORIGIN)
    assert.equal(env.EXPO_PUBLIC_SUPABASE_URL, STORY68_AUTH_ORIGIN)
    assert.equal(env.POSTHOG_API_KEY, '')
    assert.equal(env.EXPO_PUBLIC_MOBILE_ANALYTICS_DIAGNOSTICS, '1')
  })

  test('the computed key is an anon key signed with the local stack secret', () => {
    const [header, payload, signature] = anonKey.split('.')
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
    // The claims `supabase status` prints for every local stack; the expiry is fixed there.
    assert.deepEqual(decoded, { iss: 'supabase-demo', role: 'anon', exp: 1983812996 })
    assert.equal(
      signature,
      createHmac('sha256', 'super-secret-jwt-token-with-at-least-32-characters-long')
        .update(`${header}.${payload}`)
        .digest('base64url')
    )
  })
})

describe('the secret scan of the signed app', () => {
  const bundle = 'assets/index.android.bundle'
  const scan = (t, text) =>
    scanStandaloneApp(
      folder(t, { [bundle]: text, 'assets/app.config': `{"key":"${anonKey}"}` })
    )
  const memberClaims = JSON.stringify({ sub: 'member', role: 'authenticated' })
  const memberToken = [
    anonKey.split('.')[0],
    Buffer.from(memberClaims).toString('base64url'),
    'signature-bytes',
  ].join('.')
  // Built from parts, so no secret scanner reads a key in this file.
  const secretKey = `${'sb_secret'}_${'Ab1_dEf2'.repeat(3).slice(0, 22)}_${'aB3dE6gH'}`
  const storeKey = `${'test'}_${'AbCdEfGhIjKlMnOpQr'}`

  test('passes with the local anon key and the bare prefix supabase-js holds', (t) => {
    const packed = `${'sb_secret'}__setFunctionNametroIsomeOtherIdentifier`
    assert.deepEqual(scan(t, packed), {
      scanned: 2,
      foreignJwt: 0,
      ownedValue: 0,
      anonKeyEmbedded: true,
    })
  })

  for (const [title, text, message] of [
    [
      'the service key of the local stack',
      localSupabaseKey('service_role'),
      'ios_app_embeds_non_anon_jwt',
    ],
    ['a member token', memberToken, 'ios_app_embeds_non_anon_jwt'],
    [
      'the signing secret of the local stack',
      'super-secret-jwt-token-with-at-least-32-characters-long',
      'ios_app_embeds_owned_env_value',
    ],
    ['a Supabase secret key', secretKey, `standalone_app_secret_shape:${bundle}`],
    [
      'a database address with a password',
      'postgresql://owner:hunter2hunter2@127.0.0.1:54322/db',
      `standalone_app_secret_shape:${bundle}`,
    ],
    [
      'a RevenueCat Test Store key',
      storeKey,
      `standalone_app_test_store_key_or_member_token:${bundle}`,
    ],
    [
      'the marker of a development member token',
      E2E_ACCESS_TOKEN_SENTINEL,
      `standalone_app_test_store_key_or_member_token:${bundle}`,
    ],
  ])
    test(`${title} fails by name`, (t) => {
      assert.throws(() => scan(t, `before ${text} after`), { message })
    })

  test('an empty app is a failure', (t) => {
    assert.throws(() => scanStandaloneApp(folder(t, {})), {
      message: 'ios_app_scan_empty',
    })
  })
})

describe('reading an APK', () => {
  const badging = [
    "package: name='com.couturecast.story68' versionCode='6' versionName='1.0.0'",
    "targetSdkVersion:'36'",
    "native-code: 'arm64-v8a' 'x86_64'",
  ].join('\n')

  test('badging gives the package, the architectures and a Release flag', () => {
    assert.deepEqual(parseBadging(badging), {
      packageId: PACKAGE_ID,
      debuggable: false,
      architectures: ['arm64-v8a', 'x86_64'],
    })
  })

  test('a debuggable APK reads as debuggable, and unreadable badging has no package', () => {
    assert.equal(parseBadging(`${badging}\napplication-debuggable`).debuggable, true)
    assert.equal(parseBadging('').packageId, null)
  })
})

describe('the nightly comparison with a build from scratch', () => {
  test('two bundles of one source match whatever hash their exporter wrote', () => {
    assert.deepEqual(
      hermesCode(hermesBundle(['text'])),
      hermesCode(hermesBundle(['text'], { source: 8, footer: 9 }))
    )
  })

  test('other bytecode does not match, and plain JavaScript is refused', () => {
    assert.notDeepEqual(
      hermesCode(hermesBundle(['text'])),
      hermesCode(hermesBundle(['texu']))
    )
    assert.throws(() => hermesCode(Buffer.from('var a = 1; '.repeat(10))), {
      message: 'standalone_app_hermes_bundle_required',
    })
  })

  const shellFiles = {
    'AndroidManifest.xml': 'manifest',
    'resources.arsc': 'table',
    'classes.dex': 'dex',
    'classes2.dex': 'dex two',
    'lib/x86_64/libreactnative.so': 'library',
    'assets/index.android.bundle': 'javascript',
  }
  const shell = (t, changes = {}) => folder(t, { ...shellFiles, ...changes })

  test('shells that differ only in JavaScript match', (t) => {
    const cached = shell(t, { 'assets/index.android.bundle': 'older javascript' })
    assert.deepEqual(nativeDifferences(shell(t), cached), {
      different: [],
      inconclusive: [],
    })
  })

  for (const [title, changes, different] of [
    [
      'a changed library',
      { 'lib/x86_64/libreactnative.so': 'older library' },
      ['lib/x86_64/libreactnative.so'],
    ],
    [
      'a missing library',
      { 'lib/x86_64/libreactnative.so': null },
      ['lib/x86_64/libreactnative.so'],
    ],
    ['a changed manifest', { 'AndroidManifest.xml': 'older' }, ['AndroidManifest.xml']],
    ['changed Kotlin code', { 'classes2.dex': 'older dex' }, ['classes2.dex']],
  ])
    test(`${title} is named`, (t) => {
      assert.deepEqual(
        nativeDifferences(shell(t), shell(t, changes)).different,
        different
      )
    })

  test('with other resource tables, changed Dalvik code is inconclusive and libraries count', (t) => {
    const cached = shell(t, {
      'resources.arsc': 'older table',
      'classes.dex': 'older ids',
      'lib/x86_64/libreactnative.so': 'older library',
    })
    assert.deepEqual(nativeDifferences(shell(t), cached), {
      different: ['lib/x86_64/libreactnative.so'],
      inconclusive: ['classes.dex', 'resources.arsc'],
    })
  })

  test('a Dalvik file that only one shell has counts, whatever the resource tables say', (t) => {
    const cached = shell(t, { 'resources.arsc': 'older table', 'classes2.dex': null })
    assert.deepEqual(nativeDifferences(shell(t), cached), {
      different: ['classes2.dex'],
      inconclusive: ['resources.arsc'],
    })
    assert.deepEqual(nativeDifferences(cached, shell(t)).different, ['classes2.dex'])
  })

  test('an empty folder is no match', (t) => {
    assert.throws(() => nativeDifferences(shell(t), folder(t, {})), {
      message: 'standalone_app_shell_empty',
    })
  })
})

describe('the command line', () => {
  test('reads a command, its platform and its options', () => {
    assert.deepEqual(
      parseArguments(['verify', '--platform', 'android', '--commit', commit]),
      { command: 'verify', platform: 'android', commit }
    )
  })

  test('reads the runs of a timing check, which has no platform', () => {
    assert.deepEqual(parseArguments(['timing', '--runs', '1,2']), {
      command: 'timing',
      runs: '1,2',
    })
  })

  for (const argv of [
    [],
    ['publish', '--platform', 'android'],
    ['prepare'],
    ['prepare', '--platform', 'web'],
    ['prepare', '--platform'],
    ['prepare', '--platform', 'ios', '--platform', 'android'],
    ['prepare', '--platform', 'ios', '--token', 'x'],
  ])
    test(`refuses ${JSON.stringify(argv)}`, () => {
      assert.throws(() => parseArguments(argv), /^Error: standalone_app_usage/)
    })
})

const read = (file) => fs.readFileSync(path.join(root, file), 'utf8')
const workflowText = read('.github/workflows/mobilewright.yml')
const actionSteps = parse(read('.github/actions/standalone-app/action.yml')).runs.steps
const stepNamed = (name) => {
  const step = actionSteps.find((candidate) => candidate.name === name)
  assert.ok(step, `the action has a step "${name}"`)
  return step
}

describe('every device job tests the one file the app job signed', () => {
  const ARTIFACT = 'mobilewright-android-apk'
  const DIRECTORY = '${{ runner.temp }}/mw-artifact'
  const VERIFY = [
    'node scripts/ci/standalone-app.mjs verify --platform android',
    '--sha256 "$APP_SHA256" --commit "$GITHUB_SHA"',
    '--directory "$RUNNER_TEMP/mw-artifact"',
  ].join(' ')
  const startsDevice = (step) =>
    /android-emulator-runner/.test(step.uses ?? '') ||
    /mobilewright\/(?:ci\.sh|run\.mjs)|\bmobilewright test\b/.test(step.run ?? '')
  const unconditional = (step) =>
    step.if === undefined && step['continue-on-error'] === undefined

  /** Every way a job that starts a device could test something else, as `job: problem`. */
  function deviceJobProblems(workflow) {
    const problems = []
    for (const [id, job] of Object.entries(workflow.jobs)) {
      const steps = job.steps ?? []
      const device = steps.findIndex(startsDevice)
      if (device === -1) continue
      const before = steps.slice(0, device)
      const download = before.findIndex((step) =>
        /download-artifact/.test(step.uses ?? '')
      )
      const verify = before.findIndex((step) =>
        /standalone-app\.mjs/.test(step.run ?? '')
      )
      const check = (ok, problem) => ok || problems.push(`${id}: ${problem}`)
      check([job.needs].flat().includes('app'), 'does not wait for the app job')
      check(
        before.filter((step) => /download-artifact/.test(step.uses ?? '')).length === 1 &&
          before[download].with?.name === ARTIFACT &&
          before[download].with?.path === DIRECTORY &&
          unconditional(before[download]),
        'does not download the published app'
      )
      check(
        verify > download &&
          before[verify].run?.trim() === VERIFY &&
          before[verify].env?.APP_SHA256 === '${{ needs.app.outputs.sha256 }}' &&
          unconditional(before[verify]),
        'does not verify the app it downloaded'
      )
      check(
        steps[device].with?.script === 'bash mobilewright/ci.sh' &&
          steps[device].env?.MW_ARTIFACT_DIR === DIRECTORY,
        'does not install from the verified folder'
      )
    }
    return problems
  }

  test('the workflow has a device job, and none of them has a problem', () => {
    const workflow = parse(workflowText)
    assert.ok(Object.values(workflow.jobs).some((job) => job.steps?.some(startsDevice)))
    assert.deepEqual(deviceJobProblems(workflow), [])
  })

  const stepOf = (workflow, pattern) =>
    workflow.jobs['run-android'].steps.find((step) =>
      pattern.test(`${step.uses ?? ''} ${step.run ?? ''}`)
    )
  for (const [title, plant, problem] of [
    [
      'a verify step that is switched off',
      (workflow) => (stepOf(workflow, /mjs verify/).if = false),
      'run-android: does not verify the app it downloaded',
    ],
    [
      'a verify step that may fail',
      (workflow) => (stepOf(workflow, /mjs verify/)['continue-on-error'] = true),
      'run-android: does not verify the app it downloaded',
    ],
    [
      'a digest from the downloaded folder',
      (workflow) => (stepOf(workflow, /mjs verify/).env.APP_SHA256 = '$(cat x)'),
      'run-android: does not verify the app it downloaded',
    ],
    [
      'another artifact',
      (workflow) => (stepOf(workflow, /download-artifact/).with.name = 'other-apk'),
      'run-android: does not download the published app',
    ],
    [
      'a device script that reads another folder',
      (workflow) =>
        (stepOf(workflow, /emulator-runner/).env.MW_ARTIFACT_DIR = '/tmp/other'),
      'run-android: does not install from the verified folder',
    ],
    [
      'a second device job with its own app and no check',
      (workflow) =>
        (workflow.jobs.second = {
          needs: 'app',
          steps: [
            {
              uses: 'actions/download-artifact@v4',
              with: { name: 'other-apk', path: DIRECTORY },
            },
            {
              uses: 'reactivecircus/android-emulator-runner@v2',
              env: { MW_ARTIFACT_DIR: DIRECTORY },
              with: { script: 'bash mobilewright/ci.sh' },
            },
          ],
        }),
      'second: does not verify the app it downloaded',
    ],
  ])
    test(`${title} is named`, () => {
      const workflow = parse(workflowText)
      plant(workflow)
      assert.ok(deviceJobProblems(workflow).includes(problem), problem)
    })

  /** Runs ci.sh with stand-ins for adb, node and npm; `runs` lists the runner commands. */
  function deviceScript(t, env = {}) {
    const hash = 'e'.repeat(64)
    const place = folder(t, {
      'app/artifact.sha256': `${hash}\n`,
      'bin/adb':
        "#!/bin/sh\nprintf 'List of devices attached\\nemulator-5554\\tdevice\\n'\n",
      'bin/node': '#!/bin/sh\necho "node $*" >> "$CALLS"\n',
      'bin/npm': '#!/bin/sh\nexit 0\n',
    })
    for (const name of ['adb', 'node', 'npm'])
      fs.chmodSync(path.join(place, 'bin', name), 0o755)
    const calls = path.join(place, 'calls.log')
    // ci.sh puts the SDK folders first on the PATH, so its SDK here is the empty test folder.
    const result = spawnSync('bash', ['mobilewright/ci.sh'], {
      cwd: root,
      encoding: 'utf8',
      env: {
        PATH: `${path.join(place, 'bin')}:/usr/bin:/bin`,
        ANDROID_HOME: place,
        MW_ARTIFACT_DIR: path.join(place, 'app'),
        CALLS: calls,
        ...env,
      },
    })
    const runs = (fs.existsSync(calls) ? fs.readFileSync(calls, 'utf8') : '')
      .split('\n')
      .filter((line) => line.startsWith('node mobilewright/run.mjs emulator-5554 '))
    return { result, runs, app: path.join(place, 'app', APP_FILES.android), hash }
  }

  test('the device script hands the runner the verified file and its digest', (t) => {
    const { result, runs, app, hash } = deviceScript(t)
    assert.equal(result.status, 0, result.stderr)
    assert.ok(runs.length > 0, 'the script starts the runner')
    assert.deepEqual(
      runs.filter((line) => !line.includes(` ${app} ${hash}`)),
      []
    )
  })

  test('the device script refuses the sign-in and guest proofs together', (t) => {
    const { result, runs } = deviceScript(t, { MW_SIGN_INS: '1', MW_GUESTS: '1' })
    assert.equal(result.status, 1)
    assert.match(result.stdout, /two separate proofs/)
    assert.deepEqual(runs, [])
  })

  test('the app job passes on the digest that prepare printed', () => {
    const action = parse(read('.github/actions/standalone-app/action.yml'))
    const { app } = parse(workflowText).jobs
    assert.equal(app.outputs.sha256, '${{ steps.app.outputs.sha256 }}')
    assert.equal(action.outputs.sha256.value, '${{ steps.prepare.outputs.sha256 }}')
    assert.equal(action.inputs['artifact-name'].default, ARTIFACT)
    const upload = actionSteps.find((step) => /upload-artifact/.test(step.uses))
    assert.equal(upload.with.path, '${{ steps.prepare.outputs.path }}')
  })
})

describe('when the native shell is built', () => {
  /** Runs the action's own decision script on a folder that holds what the restore left. */
  function decide(t, { hit, fromScratch }) {
    const place = folder(t, {
      'output.txt': '',
      'checkout/shell/shell.apk': hit === 'true' ? 'cached shell' : null,
      'checkout/.keep': '',
    })
    const result = spawnSync(
      'bash',
      [
        '-eo',
        'pipefail',
        '-c',
        stepNamed('Decide whether to build the native shell').run,
      ],
      {
        cwd: path.join(place, 'checkout'),
        encoding: 'utf8',
        env: {
          PATH: process.env.PATH,
          FROM_SCRATCH: fromScratch,
          CACHE_HIT: hit,
          SHELL_DIRECTORY: 'shell',
          RUNNER_TEMP: place,
          GITHUB_OUTPUT: path.join(place, 'output.txt'),
        },
      }
    )
    assert.equal(result.status, 0, result.stderr)
    return {
      output: fs.readFileSync(path.join(place, 'output.txt'), 'utf8').trim(),
      inPlace: fs.existsSync(path.join(place, 'checkout/shell/shell.apk')),
      keptAside: fs.existsSync(path.join(place, 'cached-shell/shell.apk')),
    }
  }

  for (const [title, input, expectedResult] of [
    [
      'an exact hit is used as it is',
      { hit: 'true', fromScratch: 'false' },
      { output: 'needed=false', inPlace: true, keptAside: false },
    ],
    [
      'a miss, which GitHub reports as an empty value, builds',
      { hit: '', fromScratch: 'false' },
      { output: 'needed=true', inPlace: false, keptAside: false },
    ],
    [
      'a partial match builds',
      { hit: 'false', fromScratch: 'false' },
      { output: 'needed=true', inPlace: false, keptAside: false },
    ],
    [
      'a forced build keeps the cached copy aside to compare with',
      { hit: 'true', fromScratch: 'true' },
      { output: 'needed=true', inPlace: false, keptAside: true },
    ],
    [
      'a forced build with no cached copy builds',
      { hit: '', fromScratch: 'true' },
      { output: 'needed=true', inPlace: false, keptAside: false },
    ],
  ])
    test(title, (t) => {
      assert.deepEqual(decide(t, input), expectedResult)
    })

  test('the decision reads the cache and the input, and every build step follows it', () => {
    const decision = stepNamed('Decide whether to build the native shell')
    assert.equal(decision.id, 'build')
    assert.deepEqual(decision.env, {
      FROM_SCRATCH: '${{ inputs.from-scratch }}',
      CACHE_HIT: '${{ steps.shell_cache.outputs.cache-hit }}',
      SHELL_DIRECTORY: '${{ steps.shell_key.outputs.path }}',
    })
    for (const name of [
      'Free runner disk for the native build',
      'Size the Gradle daemon',
      'Install the Android SDK packages Gradle builds with',
      'Restore Gradle cache read-only',
      'Build the native shell',
    ])
      assert.equal(stepNamed(name).if, "steps.build.outputs.needed == 'true'", name)
  })

  test('a built shell is saved only after its app passed every check', () => {
    const order = [
      'Restore the native shell',
      'Decide whether to build the native shell',
      'Build the native shell',
      "Put this commit's JavaScript in the app, sign, check and scan it",
      'Compare the shell built from scratch with the cached one',
      'Save the native shell',
      'Upload the standalone Android app',
    ].map((name) => actionSteps.indexOf(stepNamed(name)))
    assert.deepEqual(
      order,
      [...order].sort((a, b) => a - b)
    )
    assert.equal(
      stepNamed('Save the native shell').if,
      "steps.build.outputs.needed == 'true' && steps.shell_cache.outputs.cache-hit != 'true'"
    )
  })

  test('the nightly builds from scratch and proves the reuse on the real tools', () => {
    const { on, jobs } = parse(workflowText)
    assert.equal(on.schedule.length, 1)
    const nightly = "github.event_name == 'schedule' || inputs.from-scratch == true"
    const app = jobs.app.steps.find((step) => step.id === 'app')
    assert.equal(app.with['from-scratch'], `\${{ ${nightly} }}`)
    assert.equal(jobs['prove-reuse'].if, `\${{ ${nightly} }}`)
    assert.equal(
      jobs['prove-reuse'].steps.at(-1).run,
      'node scripts/ci/standalone-app.mjs prove --platform android'
    )
  })
})

describe('the six minute limit of a reused shell', () => {
  const job = (seconds, conclusion = 'success') => ({
    started_at: '2026-12-30T00:00:00Z',
    completed_at: new Date(Date.UTC(2026, 11, 30) + seconds * 1000).toISOString(),
    steps: [{ name: REUSED_SHELL_STEP, conclusion }],
  })
  const jobs = (seconds) => Array.from({ length: APP_JOB_RUNS }, () => job(seconds))

  test('ten jobs at the limit pass, and the slowest one is the p95', () => {
    const measured = [...jobs(200).slice(1), job(APP_JOB_LIMIT_SECONDS)]
    const { runs, p95 } = appJobTiming(measured)
    assert.deepEqual({ runs, p95 }, { runs: 10, p95: 360 })
  })

  test('ten seven minute jobs fail, and so does one slow job in ten', () => {
    for (const slow of [jobs(420), [...jobs(200).slice(1), job(361)]])
      assert.throws(() => appJobTiming(slow), /^Error: standalone_app_timing_over_limit:/)
  })

  test('a job that built the shell does not count, so nine reuses are too few', () => {
    const mixed = [...jobs(200).slice(1), job(200, 'skipped')]
    assert.throws(() => appJobTiming(mixed), {
      message: 'standalone_app_timing_runs_required:9',
    })
  })

  // One run counted ten times would pass as ten runs. The refusal comes before any call to GitHub.
  test('the timing command refuses a run id given twice, and an id that is no number', () => {
    for (const [runs, message] of [
      ['101,102,101', 'standalone_app_timing_duplicate_run:101\n'],
      ['101,0101', 'standalone_app_usage: timing --runs <id,id,...>\n'],
      ['101,', 'standalone_app_usage: timing --runs <id,id,...>\n'],
    ]) {
      const result = spawnSync(
        process.execPath,
        ['scripts/ci/standalone-app.mjs', 'timing', '--runs', runs],
        { cwd: root, encoding: 'utf8', env: { PATH: '' } }
      )
      assert.deepEqual([result.status, result.stderr, result.stdout], [1, message, ''])
    }
  })

  test('the app job times itself from its first step to its last', () => {
    const { steps } = parse(workflowText).jobs.app
    assert.match(steps[0].run, /APP_JOB_STARTED=\$\(date \+%s\)/)
    const report = steps.findIndex((step) => step.name === REUSED_SHELL_STEP)
    assert.ok(report > steps.findIndex((step) => step.id === 'app'))
    assert.equal(steps[report].if, "steps.app.outputs.reused-shell == 'true'")
    const { outputs } = parse(read('.github/actions/standalone-app/action.yml'))
    assert.equal(
      outputs['reused-shell'].value,
      "${{ steps.build.outputs.needed == 'false' }}"
    )
  })
})
