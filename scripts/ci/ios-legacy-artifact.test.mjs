// Learning path Step 122: Expo SDK 58 upgrade and live font-scale fix.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-122-expo-sdk-58-upgrade-and-live-font-scale-fix
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import {
  LEGACY_APP,
  LEGACY_IOS_SHAS,
  inspectLegacyRelease,
  legacyArtifactContext,
  recordLegacyArtifact,
  verifyLegacyArtifact,
} from './ios-legacy-artifact.mjs'
import { story68PublicFixture } from '../lib/story68-public-build-env.mjs'
import { memoryBuildDigest } from '../lib/mobile-memory.mjs'

const env = {
  GITHUB_ACTIONS: 'true',
  RUNNER_ENVIRONMENT: 'github-hosted',
  RUNNER_OS: 'macOS',
  GITHUB_EVENT_NAME: 'schedule',
  GITHUB_JOB: 'ios-legacy-build',
  GITHUB_WORKFLOW_REF:
    'example/couture-cast/.github/workflows/ios-native.yml@refs/heads/main',
  GITHUB_REPOSITORY: 'example/couture-cast',
  GITHUB_RUN_ID: '123456',
  GITHUB_RUN_ATTEMPT: '2',
  GITHUB_SHA: 'f'.repeat(40),
  CC68_PUBLIC_FIXTURE_ALIAS: '1',
}
const sources = {
  'sdk55-control': {
    sha: LEGACY_IOS_SHAS['sdk55-control'],
    tree: '39322ebdc37d72fecf9ef31383a2deecdd8af816',
  },
  'sdk54-direct': {
    sha: LEGACY_IOS_SHAS['sdk54-direct'],
    tree: 'e9196a9bae42bbe97615d48c50c3b674b80f588f',
  },
}
const toolchain = { version: '26.4.1', build: '17E100', simulatorSdk: '26.4' }
const plist = {
  CFBundleIdentifier: 'com.couturecast.story68',
  CFBundleExecutable: 'CoutureCastStory68',
  DTPlatformName: 'iphonesimulator',
  DTSDKName: 'iphonesimulator26.4',
  DTXcodeBuild: '17E100',
}

function fakeTools({
  sdk = toolchain.simulatorSdk,
  xcode = toolchain.version,
  entitlements,
  calls = [],
} = {}) {
  return (binary, args) => {
    calls.push([binary, args])
    if (binary === 'xcodebuild')
      return Buffer.from(`Xcode ${xcode}\nBuild version ${toolchain.build}\n`)
    if (binary === 'xcrun') return Buffer.from(sdk)
    if (binary === 'codesign') {
      if (args[0] === '--display')
        assert.deepEqual(args.slice(1, -1), ['--xml', '--entitlements', '-'])
      return Buffer.from(
        args[0] === '--display' && entitlements ? 'entitlement data' : ''
      )
    }
    if (binary === 'plutil') return Buffer.from(JSON.stringify(entitlements))
    assert.fail(`unexpected test tool ${binary}`)
  }
}

function testFixture(t, role = 'sdk55-control') {
  const fixture = story68PublicFixture(env)
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ios-legacy-artifact-'))
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }))
  const app = path.join(tmp, 'local-release.app')
  const framework = path.join(app, 'Frameworks', 'Sample.framework', 'Versions')
  const out = path.join(tmp, 'artifact')
  const fixtureFile = path.join(tmp, 'public-build-env.json')
  fs.mkdirSync(path.join(framework, 'A'), { recursive: true })
  fs.writeFileSync(path.join(app, plist.CFBundleExecutable), 'mock signed Mach-O', {
    mode: 0o755,
  })
  fs.writeFileSync(path.join(app, 'main.jsbundle'), `fixture:${fixture.alias}`)
  fs.writeFileSync(path.join(framework, 'A', 'Sample'), 'sample code')
  fs.symlinkSync('A', path.join(framework, 'Current'))
  fs.symlinkSync('Versions/Current/Sample', path.join(framework, '..', 'Sample'))
  fs.writeFileSync(fixtureFile, fixture.bytes)
  const readGit = (cwd, args) => {
    switch (String(args)) {
      case 'rev-parse,HEAD':
        return cwd === '/candidate' ? env.GITHUB_SHA : sources[role].sha
      case 'rev-parse,HEAD^{tree}':
        return sources[role].tree
      case 'status,--porcelain=v1,--untracked-files=normal':
        return ''
      default:
        assert.fail('unexpected git read')
    }
  }
  const calls = []
  const options = {
    env,
    cwd: '/candidate',
    readGit,
    run: fakeTools({ calls }),
    inspect: (appPath, tools, alias, opts) =>
      inspectLegacyRelease(appPath, tools, alias, {
        ...opts,
        readPlist: () => plist,
      }),
  }
  return {
    app,
    tmp,
    out,
    role,
    fixture,
    fixtureFile,
    calls,
    options,
    build: { role, checkout: '/pinned', app, fixtureFile, out },
    load: { role, download: out, fixtureFile },
  }
}

function changeReceipt(out, change) {
  const file = path.join(out, 'receipt.json')
  const receipt = JSON.parse(fs.readFileSync(file, 'utf8'))
  change(receipt)
  fs.writeFileSync(file, JSON.stringify(receipt))
}

for (const role of Object.keys(sources))
  test(`records and verifies a fixed ${role} source with the CI fixture and signed Release app`, async (t) => {
    const f = testFixture(t, role)
    const receipt = await recordLegacyArtifact(f.build, f.options)
    assert.deepEqual(Object.keys(receipt.context), [
      'candidateSha',
      'repository',
      'runId',
      'runAttempt',
    ])
    assert.deepEqual(receipt.source, sources[role])
    assert.deepEqual(receipt.toolchain, toolchain)
    assert.equal(receipt.fixtureDigest, f.fixture.digest)
    assert.equal(receipt.release.nonDebuggable, true)
    assert.equal(receipt.release.scannedFiles, 3)
    assert.equal(JSON.stringify(receipt).includes(f.fixture.alias), false)
    assert.equal(fs.existsSync(path.join(f.out, LEGACY_APP)), false)
    assert.deepEqual(
      await verifyLegacyArtifact(f.load, {
        ...f.options,
        env: { ...env, GITHUB_JOB: 'ios-upgrade' },
      }),
      receipt
    )
    const app = path.join(f.out, LEGACY_APP)
    assert.equal(
      fs.readlinkSync(path.join(app, 'Frameworks/Sample.framework/Sample')),
      'Versions/Current/Sample'
    )
    assert.equal(
      fs.readFileSync(path.join(app, 'Frameworks/Sample.framework/Sample'), 'utf8'),
      'sample code'
    )
    assert.equal(
      fs.statSync(path.join(app, plist.CFBundleExecutable)).mode & 0o777,
      0o755
    )
    assert.equal(
      f.calls.filter(([tool, args]) => tool === 'codesign' && args[0] === '--verify')
        .length,
      2
    )
  })

test('refuses an untrusted GitHub coordinate or a candidate checkout that differs from the run', () => {
  for (const change of [
    { GITHUB_EVENT_NAME: 'pull_request' },
    { GITHUB_REPOSITORY: 'example/not a repository' },
    { GITHUB_RUN_ATTEMPT: '02' },
    { GITHUB_SHA: 'short' },
  ])
    assert.throws(
      () => legacyArtifactContext({ env: { ...env, ...change } }),
      /github_context_invalid/
    )
  assert.throws(
    () => legacyArtifactContext({ env, readGit: () => 'a'.repeat(40) }),
    /candidate_head_mismatch/
  )
})

test('refuses recording wrong source, dirty source, wrong toolchain, and alternate fixture bytes', async (t) => {
  const f = testFixture(t)
  const controls = [
    [
      'legacy_source_mismatch',
      {
        readGit: (root, args) =>
          args[1] === 'HEAD^{tree}' ? 'a'.repeat(40) : f.options.readGit(root, args),
      },
    ],
    [
      'legacy_checkout_dirty',
      {
        readGit: (root, args) =>
          args[0] === 'status' ? ' M fixture' : f.options.readGit(root, args),
      },
    ],
    ['xcode26_release_toolchain_required', { run: fakeTools({ xcode: '26.3' }) }],
    ['xcode26_release_toolchain_required', { run: fakeTools({ sdk: '27.0' }) }],
  ]
  for (const [reason, overrides] of controls)
    await assert.rejects(
      recordLegacyArtifact(f.build, { ...f.options, ...overrides }),
      new RegExp(reason)
    )
  fs.writeFileSync(
    f.fixtureFile,
    JSON.stringify({
      ...f.fixture.publicBuildEnv,
      other: 'fixture-only-value',
    })
  )
  await assert.rejects(
    recordLegacyArtifact(f.build, f.options),
    /public_fixture_mismatch/
  )
  assert.equal(fs.existsSync(f.out), false)
})

test('accepts the build of an earlier attempt of the same run', async (t) => {
  const f = testFixture(t)
  await recordLegacyArtifact(f.build, f.options)
  const file = path.join(f.out, 'receipt.json')
  const receipt = JSON.parse(fs.readFileSync(file))
  receipt.context.runAttempt = '1'
  fs.writeFileSync(file, JSON.stringify(receipt))
  const verified = await verifyLegacyArtifact(f.load, f.options)
  assert.equal(verified.context.runAttempt, '1')
})

test('refuses a different receipt coordinate, source, role or app metadata before extraction', async (t) => {
  const f = testFixture(t)
  await recordLegacyArtifact(f.build, f.options)
  const initial = fs.readFileSync(path.join(f.out, 'receipt.json'))
  const controls = [
    [
      'receipt_provenance_mismatch',
      (r) => {
        r.role = 'sdk54-direct'
      },
    ],
    [
      'receipt_provenance_mismatch',
      (r) => {
        r.source.tree = 'b'.repeat(40)
      },
    ],
    [
      'receipt_provenance_mismatch',
      (r) => {
        // A later attempt than the one verifying: attempt 2 cannot use attempt 3's build.
        r.context.runAttempt = '3'
      },
    ],
    [
      'receipt_provenance_mismatch',
      (r) => {
        r.context.candidateSha = 'a'.repeat(40)
      },
    ],
    [
      'receipt_provenance_mismatch',
      (r) => {
        r.context.repository = 'example/other'
      },
    ],
    [
      'receipt_provenance_mismatch',
      (r) => {
        r.context.runId = '123455'
      },
    ],
    [
      'receipt_provenance_mismatch',
      (r) => {
        r.fixtureDigest = '0'.repeat(64)
      },
    ],
    [
      'receipt_provenance_mismatch',
      (r) => {
        r.extra = 'private fixture value'
      },
    ],
    [
      'receipt_artifact_metadata_invalid',
      (r) => {
        r.toolchain.version = '27.0'
      },
    ],
    [
      'receipt_artifact_metadata_invalid',
      (r) => {
        r.release.nonDebuggable = false
      },
    ],
  ]
  for (const [reason, change] of controls) {
    fs.writeFileSync(path.join(f.out, 'receipt.json'), initial)
    changeReceipt(f.out, change)
    await assert.rejects(
      verifyLegacyArtifact(f.load, {
        ...f.options,
        inspect: () => assert.fail('invalid receipt reached extraction'),
      }),
      new RegExp(reason)
    )
    assert.equal(fs.existsSync(path.join(f.out, LEGACY_APP)), false)
  }
})

test('refuses a corrupted tar or a tar that disagrees with the recorded app-tree digest', async (t) => {
  const f = testFixture(t)
  await recordLegacyArtifact(f.build, f.options)
  const tar = path.join(f.out, 'app.tar')
  const archive = fs.readFileSync(tar)
  fs.appendFileSync(tar, 'changed bytes')
  await assert.rejects(verifyLegacyArtifact(f.load, f.options), /tar_digest_mismatch/)
  fs.writeFileSync(tar, archive)
  changeReceipt(f.out, (r) => {
    r.appDigest = 'a'.repeat(64)
  })
  await assert.rejects(verifyLegacyArtifact(f.load, f.options), /app_digest_mismatch/)
  assert.deepEqual(fs.readdirSync(f.out).sort(), ['app.tar', 'receipt.json'])
})

test('rejects non-contained or non-regular archive entries even with a matching tar digest', async (t) => {
  const script = `import io, sys, tarfile
archive, app, case = sys.argv[1:]
with tarfile.open(archive, 'w:') as out:
    root = tarfile.TarInfo(app)
    root.type = tarfile.DIRTYPE
    out.addfile(root)
    entry = tarfile.TarInfo(app + '/member')
    if case == 'traversal':
        entry.name = app + '/../outside'
    if case == 'absolute':
        entry.name = '/outside'
    if case == 'link':
        entry.type = tarfile.SYMTYPE
        entry.linkname = '../../outside'
    if case == 'hardlink':
        entry.type = tarfile.LNKTYPE
        entry.linkname = app + '/elsewhere'
    if case == 'duplicate':
        duplicate = tarfile.TarInfo(app + '/MEMBER')
        out.addfile(duplicate, io.BytesIO())
    out.addfile(entry, io.BytesIO())
`
  for (const mode of ['traversal', 'absolute', 'link', 'hardlink', 'duplicate'])
    await t.test(mode, async (t) => {
      const f = testFixture(t)
      await recordLegacyArtifact(f.build, f.options)
      const tar = path.join(f.out, 'app.tar')
      execFileSync('python3', ['-c', script, tar, LEGACY_APP, mode])
      changeReceipt(f.out, (r) => {
        r.tarDigest = createHash('sha256').update(fs.readFileSync(tar)).digest('hex')
      })
      await assert.rejects(
        verifyLegacyArtifact(f.load, f.options),
        /unsafe_or_invalid_app_archive/
      )
      assert.deepEqual(fs.readdirSync(f.out).sort(), ['app.tar', 'receipt.json'])
    })
})

test('rejects a wrong embedded fixture, dev-launcher plist keys, and either debugger entitlement', async (t) => {
  const f = testFixture(t)
  const checks = [
    [
      { ...plist, NSBonjourServices: ['_expo._tcp'] },
      undefined,
      'release_bundle_identity_invalid',
    ],
    [{ ...plist, DTXcodeBuild: '18A100' }, undefined, 'release_bundle_identity_invalid'],
    [plist, { 'get-task-allow': true }, 'debuggable_release'],
    [plist, { 'com.apple.security.get-task-allow': 'true' }, 'debuggable_release'],
  ]
  for (const [info, entitlements, reason] of checks)
    await assert.rejects(
      inspectLegacyRelease(f.app, toolchain, f.fixture.alias, {
        readPlist: () => info,
        run: fakeTools({ entitlements }),
      }),
      new RegExp(reason)
    )
  await assert.rejects(
    inspectLegacyRelease(f.app, toolchain, 'other-alias', {
      readPlist: () => plist,
      run: fakeTools(),
    }),
    /fixture_alias_not_embedded/
  )
})

test('same-run manual dispatch can compile and verify the alias without exchanging a private fixture', async (t) => {
  const f = testFixture(t)
  const event = { ...env, GITHUB_EVENT_NAME: 'workflow_dispatch' }
  await recordLegacyArtifact(f.build, { ...f.options, env: event })
  await verifyLegacyArtifact(f.load, {
    ...f.options,
    env: { ...event, GITHUB_JOB: 'ios-upgrade' },
  })
})

test('a non-anon JWT stops the record before any tar is published', async (t) => {
  const f = testFixture(t)
  const encoded = (str) => Buffer.from(str).toString('base64url')
  const synthetic = `${encoded('{"alg":"HS256","typ":"JWT"}')}.${encoded('{"role":"service_role"}')}.synthetic-signature`
  fs.writeFileSync(path.join(f.app, 'fixture-token.txt'), synthetic)
  await assert.rejects(
    recordLegacyArtifact(f.build, f.options),
    /ios_app_embeds_non_anon_jwt/
  )
  assert.equal(fs.existsSync(f.out), false)
})

test('record refuses a source bundle with an external framework link', async (t) => {
  const f = testFixture(t)
  const sentinel = path.join(f.tmp, 'outside')
  fs.writeFileSync(sentinel, 'fixture')
  fs.symlinkSync(sentinel, path.join(f.app, 'unowned'))
  await assert.rejects(
    recordLegacyArtifact(f.build, f.options),
    /unsafe_or_invalid_app_archive/
  )
  assert.deepEqual(fs.readdirSync(f.out), [])
})

const SIGNING_FIXTURES = {
  'embedded.mobileprovision': 'fixture',
  'embedded.profile': 'fixture',
  'ci.provisionprofile': 'fixture',
  'ci.p12': 'fixture',
  'ci.PFX': 'fixture',
  'ci.keychain': 'fixture',
  'ci.keychain-db': 'fixture',
  'arbitrary-extension.txt':
    '-----BEGIN PRIVATE KEY-----\nQUJDREVGR0hJSktMTU5PUA==\n-----END PRIVATE KEY-----',
}

test('record refuses embedded provisioning profiles and private signing containers before publication', async (t) => {
  for (const [name, value] of Object.entries(SIGNING_FIXTURES))
    await t.test(name, async (t) => {
      const f = testFixture(t)
      fs.writeFileSync(path.join(f.app, 'Frameworks', name), value)
      await assert.rejects(
        recordLegacyArtifact(f.build, f.options),
        /embedded_signing_material/
      )
      assert.equal(fs.existsSync(f.out), false)
    })
})

test('verify rejects signing material in a re-sealed tar without exposing the app', async (t) => {
  for (const name of ['embedded.mobileprovision', 'arbitrary-extension.txt'])
    await t.test(name, async (t) => {
      const f = testFixture(t)
      await recordLegacyArtifact(f.build, f.options)
      fs.writeFileSync(path.join(f.app, name), SIGNING_FIXTURES[name])
      const tar = path.join(f.out, 'app.tar')
      execFileSync('python3', [
        '-c',
        'import sys, tarfile; archive, source, app = sys.argv[1:]; out = tarfile.open(archive, "w:"); out.add(source, arcname=app); out.close()',
        tar,
        f.app,
        LEGACY_APP,
      ])
      changeReceipt(f.out, (r) => {
        r.appDigest = memoryBuildDigest(f.app)
        r.tarDigest = createHash('sha256').update(fs.readFileSync(tar)).digest('hex')
        r.release.scannedFiles++
      })
      await assert.rejects(
        verifyLegacyArtifact(f.load, f.options),
        /embedded_signing_material/
      )
      assert.deepEqual(fs.readdirSync(f.out).sort(), ['app.tar', 'receipt.json'])
    })
})

test('preserves ordinary code signatures, public certificates and license text', async (t) => {
  const f = testFixture(t)
  fs.mkdirSync(path.join(f.app, '_CodeSignature'))
  fs.writeFileSync(
    path.join(f.app, '_CodeSignature', 'CodeResources'),
    'fixture signature'
  )
  fs.writeFileSync(
    path.join(f.app, 'public.pem'),
    '-----BEGIN CERTIFICATE-----\nQUJDREVGR0hJSktMTU5PUA==\n-----END CERTIFICATE-----'
  )
  fs.writeFileSync(
    path.join(f.app, 'LICENSE'),
    'A private key has a boundary such as -----BEGIN PRIVATE KEY-----\nThis is documentation.'
  )
  await recordLegacyArtifact(f.build, f.options)
  await verifyLegacyArtifact(f.load, f.options)
  assert.equal(
    fs.readFileSync(
      path.join(f.out, LEGACY_APP, '_CodeSignature', 'CodeResources'),
      'utf8'
    ),
    'fixture signature'
  )
})

test('the CLI fails closed without logging any untrusted arguments', () => {
  const result = spawnSync(
    process.execPath,
    [
      'scripts/ci/ios-legacy-artifact.mjs',
      'verify',
      'fixture-only-value',
      'none',
      'none',
    ],
    { encoding: 'utf8' }
  )
  assert.equal(result.status, 1)
  assert.equal(result.stdout, '')
  assert.equal(result.stderr.trim(), 'ios_legacy_artifact_role_invalid')
})
