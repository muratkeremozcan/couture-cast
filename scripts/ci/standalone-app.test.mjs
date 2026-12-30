// Learning path Step 132: Build the standalone app once.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-132-build-the-standalone-app-once
//
// The checks that decide whether a reused native shell carries this commit's app, and the CI wiring
// that makes every device job run them on one file.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createHmac } from 'node:crypto'
import { describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { parse } from 'yaml'
import {
  APP_FILES,
  PACKAGE_ID,
  assertStandaloneApp,
  digest,
  hermesCode,
  localSupabaseKey,
  nativeDifferences,
  parseArguments,
  parseBadging,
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

const bundleOf = (text) =>
  Buffer.from([STORY68_API_ORIGIN, STORY68_AUTH_ORIGIN, anonKey, text].join('\n'))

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
      { bundle: Buffer.from([STORY68_AUTH_ORIGIN, anonKey].join('\n')) },
      'standalone_app_local_value_missing:EXPO_PUBLIC_API_BASE_URL',
    ],
    [
      'a bundle without the local auth address',
      { bundle: Buffer.from([STORY68_API_ORIGIN, anonKey].join('\n')) },
      'standalone_app_local_value_missing:EXPO_PUBLIC_SUPABASE_URL',
    ],
    [
      'a bundle without the local anon key',
      { bundle: Buffer.from([STORY68_API_ORIGIN, STORY68_AUTH_ORIGIN].join('\n')) },
      'standalone_app_local_value_missing:EXPO_PUBLIC_SUPABASE_ANON_KEY',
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
  /** A Hermes file: magic, version, source hash, bytecode, footer hash. */
  const hermes = ({ source = 1, code = 'bytecode', footer = 2 } = {}) =>
    Buffer.concat([
      Buffer.from('c61fbc03c103191f', 'hex'),
      Buffer.from([99, 0, 0, 0]),
      Buffer.alloc(20, source),
      Buffer.from(code),
      Buffer.alloc(20, footer),
    ])

  test('two bundles of one source match whatever hash their exporter wrote', () => {
    assert.deepEqual(hermesCode(hermes()), hermesCode(hermes({ source: 8, footer: 9 })))
  })

  test('other bytecode does not match, and plain JavaScript is refused', () => {
    assert.notDeepEqual(hermesCode(hermes()), hermesCode(hermes({ code: 'bytecodf' })))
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
      sameResources: true,
      different: [],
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

  test('a moved resource table leaves the Dalvik code out and keeps the libraries', (t) => {
    const cached = shell(t, {
      'resources.arsc': 'older table',
      'classes.dex': 'older ids',
      'lib/x86_64/libreactnative.so': 'older library',
    })
    assert.deepEqual(nativeDifferences(shell(t), cached), {
      sameResources: false,
      different: ['lib/x86_64/libreactnative.so'],
    })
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

describe('every device job tests the one file the app job signed', () => {
  const read = (file) => fs.readFileSync(path.join(root, file), 'utf8')
  const workflow = parse(read('.github/workflows/mobilewright.yml'))
  const action = parse(read('.github/actions/standalone-app/action.yml'))
  const steps = action.runs.steps
  const at = (list, test) => {
    const index = list.findIndex(test)
    assert.notEqual(index, -1, `no step matches ${test}`)
    return index
  }
  const runs = (text) => (step) => String(step.run ?? '').includes(text)

  test('the app job passes on the digest that prepare printed', () => {
    assert.equal(workflow.jobs.app.outputs.sha256, '${{ steps.app.outputs.sha256 }}')
    assert.equal(action.outputs.sha256.value, '${{ steps.prepare.outputs.sha256 }}')
    const prepare = steps[at(steps, runs('standalone-app.mjs prepare'))]
    assert.equal(prepare.id, 'prepare')
    const upload = steps[at(steps, (step) => /upload-artifact/.test(step.uses))]
    assert.equal(upload.with.path, '${{ steps.prepare.outputs.path }}')
  })

  test('each job that downloads the app checks that digest and commit before its tests', () => {
    const name = action.inputs['artifact-name'].default
    const devices = Object.entries(workflow.jobs).filter(([, job]) =>
      (job.steps ?? []).some((step) => step.with?.name === name)
    )
    assert.ok(devices.length > 0, 'a device job downloads the app')
    for (const [id, job] of devices) {
      assert.ok([job.needs].flat().includes('app'), `${id} waits for the app job`)
      const download = at(job.steps, (step) => step.with?.name === name)
      const verify = at(job.steps, runs('standalone-app.mjs verify'))
      const specs = at(job.steps, (step) => /android-emulator-runner/.test(step.uses))
      assert.ok(
        download < verify && verify < specs,
        `${id}: ${download}, ${verify}, ${specs}`
      )
      assert.equal(job.steps[verify].env.APP_SHA256, '${{ needs.app.outputs.sha256 }}')
      assert.equal(job.steps[verify]['continue-on-error'], undefined)
      assert.match(
        job.steps[verify].run,
        /--sha256 "\$APP_SHA256" --commit "\$GITHUB_SHA"/
      )
    }
  })

  test('the device script installs the file name the app job publishes', () => {
    assert.ok(read('mobilewright/ci.sh').includes(APP_FILES.android))
  })

  test('a cache miss builds the shell, and it is saved only after its app passed', () => {
    const build = steps[at(steps, runs('standalone-app.mjs shell'))]
    assert.equal(build.if, "steps.build.outputs.needed == 'true'")
    const prepare = at(steps, runs('standalone-app.mjs prepare'))
    const compare = at(steps, runs('standalone-app.mjs compare'))
    const save = at(steps, (step) => /cache\/save/.test(step.uses))
    assert.ok(prepare < compare && compare < save, `${prepare}, ${compare}, ${save}`)
    assert.match(steps[save].if, /steps\.shell_cache\.outputs\.cache-hit != 'true'/)
  })

  test('the nightly builds from scratch', () => {
    assert.equal(workflow.on.schedule.length, 1)
    const app = workflow.jobs.app.steps.find((step) => step.id === 'app')
    assert.match(app.with['from-scratch'], /github\.event_name == 'schedule'/)
  })
})
