// Story CC-6.15e D12/D13: bind the compile-only legacy Release apps to their cron run.
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { memoryBuildDigest } from '../lib/mobile-memory.mjs'
import { story68PublicFixture } from '../lib/story68-public-build-env.mjs'
import { localNetworkKeys, readInfoPlist } from './ios-release-local-network.mjs'
import { assertAppCarriesNoSecret, scanApp } from './native-ios-app-secret-scan.mjs'

export const LEGACY_IOS_SHAS = Object.freeze({
  'sdk55-control': '6c19b0f1cb308d6d325d4b8b8dfed4801c60d0fc',
  'sdk54-direct': 'e74ea08b13cf5d7fb00cf0a9b07eceb09ff8ac2b',
})
const LEGACY_TREES = Object.freeze({
  'sdk55-control': '39322ebdc37d72fecf9ef31383a2deecdd8af816',
  'sdk54-direct': 'e9196a9bae42bbe97615d48c50c3b674b80f588f',
})
const APP_ID = 'com.couturecast.story68'
export const LEGACY_APP = 'CoutureCastStory68.app'
const SHA = /^[a-f0-9]{40}$/
const DIGEST = /^[a-f0-9]{64}$/
const BUILD = /^\d+[A-Za-z][0-9A-Za-z]+$/
const SDK26 = /^26\.\d+(?:\.\d+)?$/
const EXECUTABLE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/
const MAX_ARCHIVE_BYTES = 4 * 1024 ** 3
const MAX_RECEIPT_BYTES = 64 * 1024

class LegacyArtifactError extends Error {}
const fail = (code) => {
  throw new LegacyArtifactError(`ios_legacy_artifact_${code}`)
}

function execute(binary, args, { input, timeout = 60_000 } = {}) {
  try {
    return execFileSync(binary, args, {
      input,
      timeout,
      stdio: ['pipe', 'pipe', 'pipe'],
    })
  } catch {
    fail(`tool_failed:${binary}`)
  }
}

const git = (cwd, args) =>
  execute('git', ['-C', cwd, ...args])
    .toString('utf8')
    .trim()

export function legacyArtifactContext({
  env = process.env,
  cwd = process.cwd(),
  readGit = git,
} = {}) {
  const {
    GITHUB_SHA: candidateSha,
    GITHUB_REPOSITORY: repository,
    GITHUB_RUN_ID: runId,
    GITHUB_RUN_ATTEMPT: runAttempt,
  } = env
  if (
    !SHA.test(candidateSha ?? '') ||
    !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository ?? '') ||
    !/^[1-9][0-9]*$/.test(runId ?? '') ||
    !/^[1-9][0-9]*$/.test(runAttempt ?? '') ||
    env.GITHUB_ACTIONS !== 'true' ||
    env.RUNNER_ENVIRONMENT !== 'github-hosted' ||
    !['schedule', 'workflow_dispatch'].includes(env.GITHUB_EVENT_NAME)
  )
    fail('github_context_invalid')
  if (readGit(cwd, ['rev-parse', 'HEAD']) !== candidateSha)
    fail('candidate_head_mismatch')
  return { candidateSha, repository, runId, runAttempt }
}

function sourceIdentity(role) {
  if (!Object.hasOwn(LEGACY_IOS_SHAS, role)) fail('role_invalid')
  return { sha: LEGACY_IOS_SHAS[role], tree: LEGACY_TREES[role] }
}

function assertLegacyCheckout(checkout, source, readGit) {
  if (
    readGit(checkout, ['rev-parse', 'HEAD']) !== source.sha ||
    readGit(checkout, ['rev-parse', 'HEAD^{tree}']) !== source.tree
  )
    fail('legacy_source_mismatch')
  if (readGit(checkout, ['status', '--porcelain=v1', '--untracked-files=normal']))
    fail('legacy_checkout_dirty')
}

function regularFile(file, max = MAX_ARCHIVE_BYTES) {
  const stat = fs.lstatSync(file)
  if (!stat.isFile() || stat.size <= 0 || stat.size > max) fail('file_invalid')
}

async function fileDigest(file) {
  regularFile(file)
  const digest = createHash('sha256')
  for await (const chunk of fs.createReadStream(file)) digest.update(chunk)
  return digest.digest('hex')
}

function fixtureIdentity(file, env) {
  const fixture = story68PublicFixture(env)
  if (!fixture) fail('canonical_fixture_required')
  regularFile(file, MAX_RECEIPT_BYTES)
  if (!fs.readFileSync(file).equals(fixture.bytes)) fail('public_fixture_mismatch')
  return { alias: fixture.alias, digest: fixture.digest }
}

const fields = (value, keys) =>
  value !== null &&
  typeof value === 'object' &&
  isDeepStrictEqual(Object.keys(value).sort(), [...keys].sort())

function validToolchain(toolchain) {
  return (
    fields(toolchain, ['version', 'build', 'simulatorSdk']) &&
    typeof toolchain.version === 'string' &&
    SDK26.test(toolchain.version) &&
    Number(toolchain.version.split('.')[1]) >= 4 &&
    BUILD.test(toolchain.build) &&
    SDK26.test(toolchain.simulatorSdk)
  )
}

function readToolchain(run) {
  const text = run('xcodebuild', ['-version']).toString('utf8')
  const toolchain = {
    version: /^Xcode (\S+)$/m.exec(text)?.[1],
    build: /^Build version (\S+)$/m.exec(text)?.[1],
    simulatorSdk: run('xcrun', ['--sdk', 'iphonesimulator', '--show-sdk-version'])
      .toString('utf8')
      .trim(),
  }
  if (!validToolchain(toolchain)) fail('xcode26_release_toolchain_required')
  return toolchain
}

function validRelease(release) {
  return (
    fields(release, [
      'bundleId',
      'executable',
      'executableDigest',
      'bundleDigest',
      'nonDebuggable',
      'scannedFiles',
    ]) &&
    release.bundleId === APP_ID &&
    EXECUTABLE.test(release.executable) &&
    DIGEST.test(release.executableDigest) &&
    DIGEST.test(release.bundleDigest) &&
    release.nonDebuggable === true &&
    Number.isInteger(release.scannedFiles) &&
    release.scannedFiles > 0
  )
}

// Public certificates and _CodeSignature are ordinary Release inputs. Block the
// common private containers and a PEM private-key header followed by material.
const SIGNING_CONTAINER =
  /\.(?:mobileprovision|provisionprofile|p12|pfx|keychain(?:-db)?)$/i
const PRIVATE_KEY_PEM =
  /-----BEGIN (?:(?:ENCRYPTED |RSA |DSA |EC |OPENSSH )?PRIVATE KEY|PGP PRIVATE KEY BLOCK)-----\r?\n(?:[A-Za-z0-9+/]{16,}|Proc-Type:|Version:)/

function assertNoSigningMaterial(app) {
  for (const entry of fs.readdirSync(app, { withFileTypes: true })) {
    const file = path.join(app, entry.name)
    if (
      SIGNING_CONTAINER.test(entry.name) ||
      entry.name.toLowerCase() === 'embedded.profile'
    )
      fail('embedded_signing_material')
    if (entry.isDirectory()) assertNoSigningMaterial(file)
    if (entry.isFile() && PRIVATE_KEY_PEM.test(fs.readFileSync(file, 'latin1')))
      fail('embedded_signing_material')
  }
}

export async function inspectLegacyRelease(
  app,
  toolchain,
  alias,
  { run = execute, readPlist = readInfoPlist } = {}
) {
  assertNoSigningMaterial(app)
  const plist = readPlist(app)
  const executable = plist.CFBundleExecutable
  if (
    plist.CFBundleIdentifier !== APP_ID ||
    !EXECUTABLE.test(executable ?? '') ||
    plist.DTPlatformName !== 'iphonesimulator' ||
    plist.DTSDKName !== `iphonesimulator${toolchain.simulatorSdk}` ||
    plist.DTXcodeBuild !== toolchain.build ||
    localNetworkKeys(plist).length
  )
    fail('release_bundle_identity_invalid')
  const binary = path.join(app, executable)
  const bundle = path.join(app, 'main.jsbundle')
  regularFile(binary)
  regularFile(bundle)
  if (!(fs.statSync(binary).mode & 0o111)) fail('release_executable_required')
  if (!fs.readFileSync(bundle).includes(Buffer.from(alias)))
    fail('fixture_alias_not_embedded')
  run('codesign', ['--verify', '--strict', app])
  const entitlementData = run('codesign', [
    '--display',
    '--xml',
    '--entitlements',
    '-',
    app,
  ])
  if (entitlementData.length) {
    const json = run('plutil', ['-convert', 'json', '-o', '-', '-'], {
      input: entitlementData,
    })
    const entitlements = JSON.parse(json.toString('utf8'))
    if (
      ['get-task-allow', 'com.apple.security.get-task-allow'].some(
        (key) => Object.hasOwn(entitlements, key) && entitlements[key] !== false
      )
    )
      fail('debuggable_release')
  }
  const secretScan = assertAppCarriesNoSecret(scanApp(app, { anonKey: alias }))
  if (secretScan.anonKeyEmbedded) fail('unexpected_embedded_anon_jwt')
  return {
    bundleId: APP_ID,
    executable,
    executableDigest: await fileDigest(binary),
    bundleDigest: await fileDigest(bundle),
    nonDebuggable: true,
    scannedFiles: secretScan.scanned,
  }
}

// Use Python's stdlib tar parser to preserve executable modes and internal framework symlinks.
// Extraction writes only regular files and directories before creating verified internal links.
const ARCHIVE_SCRIPT = String.raw`
import os
import posixpath
import shutil
import sys
import tarfile
import unicodedata
from pathlib import Path

action, archive, source_or_dest, app = sys.argv[1:]
entries = {}
folded = set()
allowed = (tarfile.REGTYPE, tarfile.AREGTYPE, tarfile.DIRTYPE, tarfile.SYMTYPE)

def safe_parts(name):
    if '\\' in name or any(ord(char) < 32 or ord(char) == 127 for char in name):
        raise ValueError('invalid path')
    parts = name.split('/')
    if any(part in ('', '.', '..') for part in parts):
        raise ValueError('noncanonical path')
    return parts

def verify_links(root, links):
    for entry in links:
        relative = safe_parts(entry.name)[1:]
        target = root.joinpath(*relative).resolve(strict=True)
        if target != root and root not in target.parents:
            raise ValueError('resolved external link')

if action == 'pack':
    with tarfile.open(archive, 'x:', format=tarfile.PAX_FORMAT) as writer:
        writer.add(source_or_dest, arcname=app)

with tarfile.open(archive, 'r:') as reader:
    for entry in reader:
        parts = safe_parts(entry.name)
        key = unicodedata.normalize('NFC', entry.name).casefold()
        if parts[0] != app or key in folded or entry.type not in allowed or entry.issparse():
            raise ValueError('invalid archive member')
        if len(entries) >= 100000 or entry.mode & 0o7000:
            raise ValueError('invalid member metadata')
        entries[entry.name] = entry
        folded.add(key)
        if entry.issym():
            target = entry.linkname
            if not target or target.startswith('/') or '\\' in target or any(ord(c) < 32 or ord(c) == 127 for c in target):
                raise ValueError('invalid link')
            joined = posixpath.normpath(posixpath.join(posixpath.dirname(entry.name), target))
            if joined != app and not joined.startswith(app + '/'):
                raise ValueError('external link')
    if app not in entries or not entries[app].isdir():
        raise ValueError('missing app directory')
    for name in entries:
        if name != app:
            parent = entries.get(posixpath.dirname(name))
            if parent is None or not parent.isdir():
                raise ValueError('non-directory parent')

    links = [e for e in entries.values() if e.issym()]
    if action == 'pack':
        verify_links(Path(source_or_dest).resolve(), links)
    if action == 'unpack':
        destination = Path(source_or_dest)
        root = (destination / app).resolve()
        dirs = [e for e in entries.values() if e.isdir()]
        for entry in sorted(dirs, key=lambda e: e.name.count('/')):
            (destination / entry.name).mkdir(mode=0o700)
        for entry in entries.values():
            if entry.isfile():
                with reader.extractfile(entry) as source, (destination / entry.name).open('xb') as output:
                    shutil.copyfileobj(source, output)
                    os.fchmod(output.fileno(), entry.mode & 0o777)
        for entry in links:
            (destination / entry.name).symlink_to(entry.linkname)
        verify_links(root, links)
        for entry in sorted(dirs, key=lambda e: -e.name.count('/')):
            (destination / entry.name).chmod(entry.mode & 0o777)
`

function archiveFiles(action, archive, sourceOrDest) {
  try {
    execute(
      'python3',
      ['-c', ARCHIVE_SCRIPT, action, archive, sourceOrDest, LEGACY_APP],
      {
        timeout: 180_000,
      }
    )
  } catch {
    fail('unsafe_or_invalid_app_archive')
  }
}

function directory(directoryPath) {
  if (!fs.lstatSync(directoryPath).isDirectory()) fail('directory_invalid')
}

function requireAbsent(file) {
  if (fs.lstatSync(file, { throwIfNoEntry: false })) fail('output_exists')
}

function receiptContext(role, fixtureFile, options) {
  const source = sourceIdentity(role)
  const context = legacyArtifactContext(options)
  const fixture = fixtureIdentity(fixtureFile, options.env ?? process.env)
  return {
    fixture,
    expected: {
      version: 1,
      role,
      source,
      context,
      fixtureDigest: fixture.digest,
    },
  }
}

export async function recordLegacyArtifact(
  { role, checkout, app, fixtureFile, out },
  {
    env = process.env,
    cwd = process.cwd(),
    readGit = git,
    run = execute,
    inspect = inspectLegacyRelease,
  } = {}
) {
  const { fixture, expected } = receiptContext(role, fixtureFile, {
    env,
    cwd,
    readGit,
  })
  assertLegacyCheckout(checkout, expected.source, readGit)
  const toolchain = readToolchain(run)
  directory(app)
  const release = await inspect(app, toolchain, fixture.alias, { run })
  if (!validRelease(release)) fail('release_receipt_invalid')
  const appDigest = memoryBuildDigest(app)
  fs.mkdirSync(out, { recursive: true })
  directory(out)
  requireAbsent(path.join(out, 'app.tar'))
  requireAbsent(path.join(out, 'receipt.json'))
  const temp = fs.mkdtempSync(path.join(out, '.legacy-'))
  try {
    const archive = path.join(temp, 'app.tar')
    archiveFiles('pack', archive, app)
    const receipt = {
      ...expected,
      toolchain,
      release,
      appDigest,
      tarDigest: await fileDigest(archive),
    }
    assertLegacyCheckout(checkout, expected.source, readGit)
    fs.writeFileSync(
      path.join(temp, 'receipt.json'),
      JSON.stringify(receipt, null, 2) + '\n',
      { mode: 0o600 }
    )
    fs.renameSync(archive, path.join(out, 'app.tar'))
    fs.renameSync(path.join(temp, 'receipt.json'), path.join(out, 'receipt.json'))
    return receipt
  } finally {
    fs.rmSync(temp, { recursive: true, force: true })
  }
}

/**
 * Whether a receipt has exactly the expected provenance. Its build may come from an earlier attempt
 * of this run, when only the failed jobs were repeated.
 */
function sameRun(provenance, expected) {
  const { runAttempt, ...context } = provenance.context ?? {}
  const { runAttempt: attempt, ...expectedContext } = expected.context
  return (
    /^[1-9]\d*$/.test(runAttempt ?? '') &&
    Number(runAttempt) <= Number(attempt) &&
    isDeepStrictEqual(
      { ...provenance, context },
      { ...expected, context: expectedContext }
    )
  )
}

export async function verifyLegacyArtifact(
  { role, download, fixtureFile },
  {
    env = process.env,
    cwd = process.cwd(),
    readGit = git,
    run = execute,
    inspect = inspectLegacyRelease,
  } = {}
) {
  const { fixture, expected } = receiptContext(role, fixtureFile, {
    env,
    cwd,
    readGit,
  })
  directory(download)
  const receiptPath = path.join(download, 'receipt.json')
  regularFile(receiptPath, MAX_RECEIPT_BYTES)
  const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
  const { toolchain, release, appDigest, tarDigest, ...provenance } = receipt ?? {}
  if (!sameRun(provenance, expected)) fail('receipt_provenance_mismatch')
  if (
    !validToolchain(toolchain) ||
    !validRelease(release) ||
    !DIGEST.test(appDigest ?? '') ||
    !DIGEST.test(tarDigest ?? '')
  )
    fail('receipt_artifact_metadata_invalid')
  const archive = path.join(download, 'app.tar')
  if ((await fileDigest(archive)) !== tarDigest) fail('tar_digest_mismatch')
  const output = path.join(download, LEGACY_APP)
  requireAbsent(output)
  const temp = fs.mkdtempSync(path.join(download, '.legacy-'))
  try {
    archiveFiles('unpack', archive, temp)
    const app = path.join(temp, LEGACY_APP)
    if (memoryBuildDigest(app) !== appDigest) fail('app_digest_mismatch')
    if (
      !isDeepStrictEqual(await inspect(app, toolchain, fixture.alias, { run }), release)
    )
      fail('release_receipt_mismatch')
    fs.renameSync(app, output)
    return receipt
  } finally {
    fs.rmSync(temp, { recursive: true, force: true })
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href
) {
  try {
    const [action, role, ...args] = process.argv.slice(2)
    let receipt
    if (action === 'record' && args.length === 4) {
      const [checkout, app, fixtureFile, out] = args.map((value) => path.resolve(value))
      receipt = await recordLegacyArtifact({
        role,
        checkout,
        app,
        fixtureFile,
        out,
      })
    } else if (action === 'verify' && args.length === 2) {
      const [download, fixtureFile] = args.map((value) => path.resolve(value))
      receipt = await verifyLegacyArtifact({ role, download, fixtureFile })
    } else fail('arguments_invalid')
    console.log(
      JSON.stringify({
        legacyIosArtifact: action,
        role,
        appDigest: receipt.appDigest,
      })
    )
  } catch (error) {
    console.error(
      error instanceof LegacyArtifactError ? error.message : 'ios_legacy_artifact_failed'
    )
    process.exitCode = 1
  }
}
