#!/usr/bin/env node
// Learning path Step 132: Build the standalone app once.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-132-build-the-standalone-app-once
//
// The standalone test app of the Mobilewright suite, built once and shared by every device job.
//
// Compiling the native code takes most of a build and depends on native inputs alone. So the
// compiled app is kept as a "shell", under the Release shell key of native-build-cache.mjs. Each run
// exports this commit's JavaScript, puts it in the shell with @expo/repack-app, writes a small
// record of the commit and the exported bundle into the app, and signs it again.
//
//   key     --platform <p>   prints key= and path= of the shell, for $GITHUB_OUTPUT
//   shell   --platform <p>   full native build into the shell folder
//   prepare --platform <p>   this commit's app from the shell, checked and scanned; prints sha256=
//   verify  --platform <p> --sha256 <hash> --commit <sha> [--directory <folder>]
//                            what every device job runs on the file it downloaded
//   compare --platform android --cached <folder>
//                            the nightly's check of a shell built from scratch, after prepare: its
//                            native code matches the cached shell, and its own bundle matches ours
//
// <p> is android or ios. The iOS app is for the simulator and needs macOS. --arch picks another
// architecture than this host's.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createHash, createHmac } from 'node:crypto'
import { createRequire } from 'node:module'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { RELEASE_SHELL_SWITCHES, resolveReleaseShellKey } from './native-build-cache.mjs'
import { assertAppCarriesNoSecret, scanApp } from './native-ios-app-secret-scan.mjs'
import { scanReleaseExport } from './revenuecat-bundle-scan.mjs'
import { summarizeNativeBuildFailure } from '../lib/native-build-failure.mjs'
import {
  IOS_POD_INSTALL,
  MOBILE_DIRECTORY,
  hostNativeArch,
  nativeBuildCommand,
  nativeBuildEnv,
  nativeProjectDirectory,
  prebuildArgs,
  runPodInstallWithRetry,
} from '../lib/story68-native-build.mjs'
import { story68PublicBuildEnv } from '../lib/story68-public-build-env.mjs'
import {
  prepareWorkletsStaging,
  verifyWorkletsStaging,
} from '../lib/story68-worklets-staging.mjs'
import { assertStory68DiskSpace } from '../lib/test-disk-space.mjs'
import { assertNativeProbeMode } from '../lib/text-layout-probe-mode.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const mobile = path.join(root, MOBILE_DIRECTORY)
const output = path.join(root, 'test-results/standalone-app')

export const PACKAGE_ID = 'com.couturecast.story68'
/** The app file each platform publishes, under the name mobilewright/ci.sh installs. */
export const APP_FILES = Object.freeze({
  android: 'story68-android-release.apk',
  ios: 'story68-ios-simulator.zip',
})
const SHELL_FILES = Object.freeze({ android: 'shell.apk', ios: 'shell.zip' })
/** The build record, and the bundle and config it stands beside, inside each platform's app. */
export const APP_LAYOUT = Object.freeze({
  android: Object.freeze({
    record: 'assets/couturecast-build.json',
    bundle: 'assets/index.android.bundle',
    config: 'assets/app.config',
  }),
  ios: Object.freeze({
    record: 'couturecast-build.json',
    bundle: 'main.jsbundle',
    config: 'EXConstants.bundle/app.config',
  }),
})
/** Where @expo/repack-app leaves the bundle it exported, inside its working folder. */
const EXPORTED_BUNDLE = Object.freeze({
  android: 'bundles/index.android.bundle',
  ios: 'bundles/main.bundle',
})
const BUILD_TOOLS = '36.0.0'
// The test-only key apps/mobile/plugins/with-minified-debuggable.js signs this build with.
const KEYSTORE = path.join(mobile, 'plugins/test-signing/couturecast-test-only.keystore')
const KEYSTORE_NAME = 'couturecast-test-only'

export const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')

// The JWT secret every local Supabase stack starts with. It is published in Supabase's docs and
// signs nothing outside a stack on this machine.
const LOCAL_JWT_SECRET = 'super-secret-jwt-token-with-at-least-32-characters-long'
const base64url = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')

/**
 * The key the Supabase CLI prints for a role of a local stack. Computing it saves the app job a
 * Supabase start. Each device job compares it with the key of the stack it really started
 * (verifyArtifact in mobilewright/support/device.mjs).
 */
export function localSupabaseKey(role) {
  const body = `${base64url({ alg: 'HS256', typ: 'JWT' })}.${base64url({
    iss: 'supabase-demo',
    role,
    exp: 1983812996,
  })}`
  return `${body}.${createHmac('sha256', LOCAL_JWT_SECRET).update(body).digest('base64url')}`
}

const publicBuildEnv = () => ({
  ...story68PublicBuildEnv(localSupabaseKey('anon')),
  ...RELEASE_SHELL_SWITCHES,
})

/** Host variables Expo would put in the app: its own inlined ones and those app.config.ts reads. */
const APP_VARIABLE =
  /^(?:EXPO_PUBLIC_|NEXT_PUBLIC_|POSTHOG_|REVENUECAT_|STORY\d|CC68_|COUTURE_|MOBILE_ANALYTICS_|FIREBASE_)/

/** The build environment: the host's without anything that reaches the app, then the fixed one. */
export function standaloneBuildEnv(hostEnv) {
  return {
    ...Object.fromEntries(
      Object.entries(hostEnv).filter(([name]) => !APP_VARIABLE.test(name))
    ),
    ...publicBuildEnv(),
  }
}

/** Whether the bundle and config point at the local stack this suite starts. */
function assertLocalValues({ bundle, config }) {
  const env = publicBuildEnv()
  const missing = [
    'EXPO_PUBLIC_API_BASE_URL',
    'EXPO_PUBLIC_SUPABASE_URL',
    'EXPO_PUBLIC_SUPABASE_ANON_KEY',
  ].find((name) => !bundle.includes(env[name]))
  if (missing) throw new Error(`standalone_app_local_value_missing:${missing}`)
  const extra = config?.extra ?? {}
  if (
    extra.supabaseUrl !== env.EXPO_PUBLIC_SUPABASE_URL ||
    extra.supabaseAnonKey !== env.EXPO_PUBLIC_SUPABASE_ANON_KEY ||
    extra.posthogApiKey !== ''
  )
    throw new Error('standalone_app_config_not_local')
}

/**
 * Whether an app is the one this commit should be tested with. `facts` come from readApp. The
 * record names the commit and the digest of the bundle that commit exported, so an app that still
 * holds the shell's JavaScript fails here even when its record is new.
 */
export function assertStandaloneApp(facts, { platform, commit, bundleSha256, sha256 }) {
  if (!/^[a-f0-9]{40}$/.test(commit ?? ''))
    throw new Error('standalone_app_commit_required')
  if (sha256 !== undefined && facts.sha256 !== sha256)
    throw new Error('standalone_app_sha256_mismatch')
  if (facts.packageId !== PACKAGE_ID) throw new Error('standalone_app_package_mismatch')
  if (facts.debuggable !== false) throw new Error('standalone_app_debuggable')
  if (facts.record?.platform !== platform || facts.record?.commit !== commit)
    throw new Error('standalone_app_commit_mismatch')
  const embedded = digest(facts.bundle)
  if (embedded !== facts.record.bundleSha256 || embedded !== (bundleSha256 ?? embedded))
    throw new Error('standalone_app_stale_javascript')
  assertLocalValues(facts)
}

/** Package, architecture and debuggable flag from `aapt2 dump badging`. */
export function parseBadging(text) {
  return {
    packageId: /^package: name='([^']+)'/m.exec(text)?.[1] ?? null,
    debuggable: /^application-debuggable/m.test(text),
    architectures: [
      ...(/^native-code: (.+)$/m.exec(text)?.[1] ?? '').matchAll(/'([^']+)'/g),
    ].map((match) => match[1]),
  }
}

function run(binary, args, options = {}) {
  const result = spawnSync(binary, args, {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    ...options,
  })
  if (result.status !== 0)
    throw new Error(
      `standalone_app_command_failed:${path.basename(binary)}:${result.status ?? result.error?.code}:${String(result.stderr ?? '').slice(-1500)}`
    )
  return result.stdout
}

function androidHome() {
  const home = process.env.ANDROID_HOME ?? path.join(os.homedir(), 'Library/Android/sdk')
  if (!fs.existsSync(home)) throw new Error('standalone_app_android_home_required')
  return home
}
const buildTool = (name) => path.join(androidHome(), 'build-tools', BUILD_TOOLS, name)

/** Unpacks an app file and returns the folder that holds its contents. */
function unpack(file, directory) {
  run('unzip', ['-q', '-o', file, '-d', directory])
  if (file.endsWith('.apk')) return directory
  const apps = fs.readdirSync(directory).filter((name) => name.endsWith('.app'))
  if (apps.length !== 1) throw new Error('standalone_app_single_app_required')
  return path.join(directory, apps[0])
}

const readJson = (file) =>
  fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null

/** What an app file says about itself. `contents` is its unpacked folder. */
function readApp(platform, file, contents) {
  const layout = APP_LAYOUT[platform]
  let identity
  if (platform === 'android') {
    run(buildTool('apksigner'), ['verify', file])
    identity = parseBadging(run(buildTool('aapt2'), ['dump', 'badging', file]))
  } else {
    run('codesign', ['--verify', '--deep', '--strict', contents])
    const info = path.join(contents, 'Info.plist')
    identity = {
      packageId: run('plutil', [
        '-extract',
        'CFBundleIdentifier',
        'raw',
        '-o',
        '-',
        info,
      ]).trim(),
      // A Debug simulator app keeps its code in <name>.debug.dylib and embeds no bundle.
      debuggable:
        fs.readdirSync(contents).some((name) => name.endsWith('.debug.dylib')) ||
        !fs.existsSync(path.join(contents, layout.bundle)),
    }
  }
  return {
    ...identity,
    sha256: digest(fs.readFileSync(file)),
    record: readJson(path.join(contents, layout.record)),
    config: readJson(path.join(contents, layout.config)),
    bundle: fs.readFileSync(path.join(contents, layout.bundle)),
  }
}

/** Runs `work` with a new temporary folder and removes it afterwards. */
async function withTemporary(work) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'standalone-app-'))
  try {
    return await work(directory)
  } finally {
    fs.rmSync(directory, { recursive: true, force: true })
  }
}

/**
 * Shapes no test app may hold: a Supabase secret key, and a database or Redis address with a
 * password. Hermes packs its strings end to end, and supabase-js holds the bare `sb_secret_` prefix,
 * so the key shape is the full one: 22 characters with a digit, then `_` and 8 more.
 */
const SECRET_SHAPES = [
  /sb_secret_(?=[A-Za-z0-9_-]{0,21}\d)[A-Za-z0-9_-]{22}_[A-Za-z0-9_-]{8}/,
  /(?:postgres(?:ql)?|rediss?):\/\/[^\s:/@"']+:[^\s@"']+@/,
]

/**
 * Scans the unpacked app. Only the local anon key may appear. It refuses any other JWT, the signing
 * secret of the local stack, the shapes above, a RevenueCat Test Store key and the markers
 * of a development member token. Returns counts and booleans.
 */
export function scanStandaloneApp(contents) {
  const result = assertAppCarriesNoSecret(
    scanApp(contents, {
      anonKey: localSupabaseKey('anon'),
      candidates: [LOCAL_JWT_SECRET],
    })
  )
  for (const entry of fs.readdirSync(contents, {
    recursive: true,
    withFileTypes: true,
  })) {
    if (!entry.isFile()) continue
    const file = path.join(entry.parentPath, entry.name)
    const text = fs.readFileSync(file, 'latin1')
    if (SECRET_SHAPES.some((shape) => shape.test(text)))
      throw new Error(`standalone_app_secret_shape:${path.relative(contents, file)}`)
  }
  const found = scanReleaseExport(contents)
  if (found.length)
    throw new Error(`standalone_app_test_store_key_or_member_token:${found.join(',')}`)
  return result
}

const shellFile = (platform) => path.join(output, 'shell', SHELL_FILES[platform])

/** The full native build. It leaves the scanned shell in the folder the cache saves. */
async function buildShell(platform, arch) {
  assertStory68DiskSpace(root)
  const env = standaloneBuildEnv(process.env)
  const project = path.join(root, nativeProjectDirectory(platform))
  const logs = path.join(output, 'logs')
  fs.mkdirSync(logs, { recursive: true })
  const log = path.join(logs, `build-${platform}.log`)
  fs.rmSync(log, { force: true })
  const logged = (binary, args, cwd, stepEnv = env) => {
    const fd = fs.openSync(log, 'a')
    try {
      return spawnSync(binary, args, { cwd, env: stepEnv, stdio: ['ignore', fd, fd] })
    } finally {
      fs.closeSync(fd)
    }
  }
  const failed = (step) => {
    console.error(fs.readFileSync(log, 'utf8').slice(-4000))
    return new Error(`standalone_app_${step}_failed`)
  }
  const expo = path.join(root, 'node_modules/.bin/expo')
  if (logged(expo, prebuildArgs(platform, { clean: true }), mobile).status !== 0)
    throw failed('prebuild')
  if (platform === 'ios')
    runPodInstallWithRetry(
      () =>
        spawnSync(IOS_POD_INSTALL.binary, [...IOS_POD_INSTALL.args], {
          cwd: project,
          env,
          encoding: 'utf8',
          maxBuffer: 30 * 1024 * 1024,
        }),
      {
        wait: (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms),
        log: (message) => console.log(`::warning::${message}`),
      }
    )
  else if (
    logged('bash', [path.join(root, 'scripts/ci/fetch-gradle-wrapper.sh'), project], root)
      .status !== 0
  )
    throw failed('gradle_wrapper')
  assertNativeProbeMode({ platform, mobileDirectory: mobile, env })
  const staging =
    platform === 'android'
      ? prepareWorkletsStaging({
          projectRoot: project,
          configuration: 'Release',
          architectures: arch,
          evidenceDirectory: logs,
        })
      : null
  const derivedData = path.join(output, 'derived-data')
  const { binary, args } = nativeBuildCommand({
    platform,
    configuration: 'Release',
    arch,
    derivedData,
    workletsArgs: staging?.args ?? [],
    buildEnv: env,
  })
  const started = Date.now()
  const built = logged(
    binary,
    args,
    project,
    platform === 'android' ? nativeBuildEnv(env, {}, androidHome()) : env
  )
  if (built.status !== 0) {
    console.error(
      JSON.stringify(
        summarizeNativeBuildFailure({
          platform,
          configuration: 'Release',
          durationMs: Date.now() - started,
          status: built.status,
          signal: built.signal,
          log: fs.readFileSync(log, 'utf8'),
        })
      )
    )
    throw failed('native_build')
  }
  if (staging) verifyWorkletsStaging(staging)
  const target = shellFile(platform)
  fs.rmSync(path.dirname(target), { recursive: true, force: true })
  fs.mkdirSync(path.dirname(target), { recursive: true })
  if (platform === 'android')
    fs.copyFileSync(
      path.join(project, 'app/build/outputs/apk/release/app-release.apk'),
      target
    )
  else {
    const products = path.join(derivedData, 'Build/Products/Release-iphonesimulator')
    packIos(path.join(products, 'CoutureCastStory68.app'), target)
  }
  // The generated project is an isolated test build, and a later `expo prebuild` or `expo config` of
  // the real app refuses to run over it.
  fs.rmSync(project, { recursive: true, force: true })
  // The cache is readable by every pull request, so the shell is scanned before it is saved.
  await withTemporary((directory) => scanStandaloneApp(unpack(target, directory)))
  console.log(
    `Built the ${platform} ${arch} shell: ${fs.statSync(target).size} bytes in ${Math.round((Date.now() - started) / 1000)} s.`
  )
}

const packIos = (app, file) =>
  run('ditto', ['-c', '-k', '--norsrc', '--keepParent', app, file])

/**
 * @expo/repack-app at the version the action folder pins, installed beside this script's output. Its
 * lockfile is an npm-shrinkwrap.json, which npm ci reads the same way: the Playwright browser cache
 * is keyed by every package-lock.json in the repository. A changed pin installs again.
 */
function repackTool() {
  const source = path.join(root, '.github/actions/standalone-app')
  const directory = path.join(output, 'tool')
  const files = ['package.json', 'npm-shrinkwrap.json']
  const pinned = files.map((name) => fs.readFileSync(path.join(source, name), 'utf8'))
  const stamp = path.join(directory, 'node_modules/.pinned')
  if (!fs.existsSync(stamp) || fs.readFileSync(stamp, 'utf8') !== pinned.join('')) {
    fs.rmSync(directory, { recursive: true, force: true })
    fs.mkdirSync(directory, { recursive: true })
    files.forEach((name, at) => fs.writeFileSync(path.join(directory, name), pinned[at]))
    run('npm', ['ci', '--no-audit', '--no-fund'], { cwd: directory })
    fs.writeFileSync(stamp, pinned.join(''))
  }
  return createRequire(path.join(directory, 'package.json'))('@expo/repack-app')
}

/** Exports this commit's JavaScript and puts it in the shell. Returns the exported bundle's digest. */
async function repack(platform, workingDirectory, outputPath) {
  const api = repackTool()
  // The tool reads the Expo config in this process, so the build environment replaces ours.
  const env = standaloneBuildEnv(process.env)
  for (const name of Object.keys(process.env))
    if (!(name in env)) delete process.env[name]
  Object.assign(process.env, env)
  // Its default logger prints to stdout, which carries this script's outputs in CI.
  const log = (...message) => console.error(...message)
  const options = {
    platform,
    logger: { debug: log, info: log, warn: log, error: log },
    projectRoot: mobile,
    sourceAppPath: shellFile(platform),
    workingDirectory,
    outputPath,
    skipWorkingDirCleanup: true,
    exportEmbedOptions: {},
  }
  const previous = process.cwd()
  try {
    if (platform === 'android')
      await api.repackAppAndroidAsync({
        ...options,
        androidBuildToolsDir: path.dirname(buildTool('aapt2')),
      })
    else await api.repackAppIosAsync(options)
  } catch (error) {
    throw new Error(
      `standalone_app_repack_failed: ${error.message}\n${String(error.stderr ?? '').slice(-3000)}`
    )
  } finally {
    process.chdir(previous)
  }
  return digest(fs.readFileSync(path.join(workingDirectory, EXPORTED_BUNDLE[platform])))
}

/** Adds the build record to a repacked APK, aligns it and signs it with the test-only key. */
function sealAndroid(apk, record, directory, target) {
  const staging = path.join(directory, 'record')
  const { record: name } = APP_LAYOUT.android
  fs.mkdirSync(path.dirname(path.join(staging, name)), { recursive: true })
  fs.writeFileSync(path.join(staging, name), JSON.stringify(record))
  run('zip', ['-q', '-X', apk, name], { cwd: staging })
  run(buildTool('zipalign'), ['-f', '-P', '16', '4', apk, target])
  run(buildTool('apksigner'), [
    'sign',
    '--ks',
    KEYSTORE,
    '--ks-pass',
    `pass:${KEYSTORE_NAME}`,
    '--ks-key-alias',
    KEYSTORE_NAME,
    target,
  ])
  fs.rmSync(`${target}.idsig`, { force: true })
}

/** Adds the build record to a repacked simulator app and signs what the repack changed, ad hoc. */
function sealIos(app, record, target) {
  fs.writeFileSync(path.join(app, APP_LAYOUT.ios.record), JSON.stringify(record))
  const plugins = path.join(app, 'PlugIns')
  const extensions = fs.existsSync(plugins)
    ? fs.readdirSync(plugins).filter((name) => name.endsWith('.appex'))
    : []
  for (const bundle of [...extensions.map((name) => path.join(plugins, name)), app])
    run('codesign', [
      '--force',
      '--sign',
      '-',
      '--timestamp=none',
      '--preserve-metadata=identifier,entitlements,flags',
      bundle,
    ])
  packIos(app, target)
}

const headCommit = () => run('git', ['rev-parse', 'HEAD'], { cwd: root }).trim()

/** Builds this commit's app from the shell, then checks and scans the signed file. */
async function prepare(platform) {
  if (!fs.existsSync(shellFile(platform)))
    throw new Error('standalone_app_shell_required')
  const started = Date.now()
  const commit = headCommit()
  const target = path.join(output, 'app')
  fs.rmSync(target, { recursive: true, force: true })
  fs.mkdirSync(target, { recursive: true })
  const file = path.join(target, APP_FILES[platform])
  await withTemporary(async (directory) => {
    const repacked = path.join(
      directory,
      platform === 'android' ? 'repacked.apk' : 'CoutureCastStory68.app'
    )
    const working = path.join(directory, 'work')
    const bundleSha256 = await repack(platform, working, repacked)
    const record = { platform, commit, bundleSha256 }
    if (platform === 'android') sealAndroid(repacked, record, directory, file)
    else sealIos(repacked, record, file)
    const contents = unpack(file, path.join(directory, 'check'))
    const facts = readApp(platform, file, contents)
    assertStandaloneApp(facts, { platform, commit, bundleSha256 })
    const scanned = scanStandaloneApp(contents)
    fs.writeFileSync(path.join(target, 'artifact.sha256'), `${facts.sha256}\n`)
    fs.writeFileSync(path.join(target, 'commit.txt'), `${commit}\n`)
    console.error(
      JSON.stringify({
        standaloneApp: {
          platform,
          commit,
          sha256: facts.sha256,
          bundleSha256,
          architectures: facts.architectures,
          bytes: fs.statSync(file).size,
          seconds: Math.round((Date.now() - started) / 1000),
          scan: scanned,
        },
      })
    )
    console.log(`sha256=${facts.sha256}`)
    console.log(`path=${target}`)
  })
}

/** The device job's check of the file it downloaded. */
async function verify(platform, { sha256, commit, directory }) {
  if (!/^[a-f0-9]{64}$/.test(sha256 ?? ''))
    throw new Error('standalone_app_sha256_required')
  const file = path.join(directory ?? path.join(output, 'app'), APP_FILES[platform])
  await withTemporary((temporary) => {
    const facts = readApp(platform, file, unpack(file, temporary))
    assertStandaloneApp(facts, { platform, commit, sha256 })
    console.log(
      `Verified ${APP_FILES[platform]}: ${sha256}, commit ${commit}, ${facts.packageId}.`
    )
  })
}

const HERMES_MAGIC = 'c61fbc03c103191f'
/**
 * A Hermes bundle without its two checksums: 20 bytes of the source's hash after the magic and
 * version, and the file's own hash in the last 20. Gradle and `expo export:embed` give the same
 * source another hash and compile the same bytecode from it.
 */
export function hermesCode(bundle) {
  if (bundle.subarray(0, 8).toString('hex') !== HERMES_MAGIC)
    throw new Error('standalone_app_hermes_bundle_required')
  return Buffer.concat([bundle.subarray(0, 12), bundle.subarray(32, -20)])
}

/** Digests by path of the files under `directory` that `keep` accepts. */
function digests(directory, keep) {
  return new Map(
    fs
      .readdirSync(directory, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => path.join(entry.parentPath, entry.name))
      .map((file) => [path.relative(directory, file).split(path.sep).join('/'), file])
      .filter(([name]) => keep.test(name))
      .map(([name, file]) => [name, digest(fs.readFileSync(file))])
  )
}

/**
 * The native files in which two unpacked Android shells differ. The libraries and the manifest
 * always count. The Dalvik code counts while the resource tables are equal: R8 writes resource ids
 * into it, and an image added in JavaScript moves those ids.
 */
export function nativeDifferences(fresh, cached) {
  const all = /^(?:lib\/|AndroidManifest\.xml$|classes\d*\.dex$|resources\.arsc$)/
  const [left, right] = [digests(fresh, all), digests(cached, all)]
  if (!left.size || !right.size) throw new Error('standalone_app_shell_empty')
  const sameResources = left.get('resources.arsc') === right.get('resources.arsc')
  const names = [...new Set([...left.keys(), ...right.keys()])].sort()
  return {
    sameResources,
    different: names.filter(
      (name) =>
        left.get(name) !== right.get(name) &&
        name !== 'resources.arsc' &&
        (sameResources || !name.startsWith('classes'))
    ),
  }
}

/** Compares the shell built in this job with the cached one, and its bundle with the app's. */
async function compare(platform, cached) {
  if (platform !== 'android' || !cached)
    throw new Error('standalone_app_usage: compare --platform android --cached <folder>')
  await withTemporary((directory) => {
    const at = (name, file) => unpack(file, path.join(directory, name))
    const fresh = at('fresh', shellFile(platform))
    const app = at('app', path.join(output, 'app', APP_FILES[platform]))
    const code = (contents) =>
      digest(
        hermesCode(fs.readFileSync(path.join(contents, APP_LAYOUT[platform].bundle)))
      )
    if (code(fresh) !== code(app))
      throw new Error('standalone_app_bundle_differs_from_gradle')
    console.log("Gradle's own bundle and the exported one hold the same bytecode.")
    const older = path.join(cached, SHELL_FILES[platform])
    if (!fs.existsSync(older)) {
      console.log(
        '::notice::No cached shell for this key yet, so there is none to compare.'
      )
      return
    }
    const { different, sameResources } = nativeDifferences(fresh, at('cached', older))
    if (different.length)
      throw new Error(`standalone_app_cached_shell_differs:${different.join(',')}`)
    console.log(
      `The cached shell matches a build from scratch${sameResources ? '' : ' (resources moved, so classes.dex was left out)'}.`
    )
  })
}

export function parseArguments(argv) {
  const [command, ...rest] = argv
  const options = {}
  for (let at = 0; at < rest.length; at += 2) {
    const name = /^--(platform|arch|sha256|commit|directory|cached)$/.exec(rest[at])?.[1]
    if (!name || rest[at + 1] === undefined || name in options)
      throw new Error(`standalone_app_usage: unexpected ${rest[at]}`)
    options[name] = rest[at + 1]
  }
  if (!['key', 'shell', 'prepare', 'verify', 'compare'].includes(command))
    throw new Error('standalone_app_usage: key | shell | prepare | verify | compare')
  if (!(options.platform in APP_FILES))
    throw new Error('standalone_app_usage: --platform android|ios')
  return { command, ...options }
}

if (
  process.argv[1] &&
  fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    const { command, platform, ...options } = parseArguments(process.argv.slice(2))
    const arch = options.arch ?? hostNativeArch(platform)
    if (command === 'key') {
      const resolved = await resolveReleaseShellKey(platform, arch)
      console.error(JSON.stringify({ releaseShell: { platform, arch, ...resolved } }))
      console.log(`key=${resolved.key}`)
      console.log(`path=${path.relative(root, path.dirname(shellFile(platform)))}`)
    } else if (command === 'shell') await buildShell(platform, arch)
    else if (command === 'prepare') await prepare(platform)
    else if (command === 'verify') await verify(platform, options)
    else await compare(platform, options.cached)
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
