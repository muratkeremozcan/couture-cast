// Learning path Step 122: Expo SDK 58 upgrade and live font-scale fix.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-122-expo-sdk-58-upgrade-and-live-font-scale-fix
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import {
  story68PublicBuildEnv,
  story68PublicFixture,
  story68RuntimePublicBuildEnv,
} from './story68-public-build-env.mjs'

const env = {
  CC68_PUBLIC_FIXTURE_ALIAS: '1',
  GITHUB_ACTIONS: 'true',
  RUNNER_ENVIRONMENT: 'github-hosted',
  GITHUB_EVENT_NAME: 'schedule',
  GITHUB_REPOSITORY: 'group/project',
  GITHUB_WORKFLOW_REF: 'group/project/.github/workflows/ios-native.yml@refs/heads/main',
  GITHUB_JOB: 'ios-legacy-build',
  GITHUB_RUN_ID: '8204372183',
  GITHUB_RUN_ATTEMPT: '2',
}

test('canonical fixture is stable across a run attempts and changes with the run', () => {
  const fixture = story68PublicFixture(env)
  assert.deepEqual(story68PublicFixture({ ...env, GITHUB_JOB: 'ios-upgrade' }), fixture)
  assert.deepEqual(
    story68PublicFixture({ ...env, GITHUB_EVENT_NAME: 'workflow_dispatch' }),
    fixture
  )
  // A repeat of the failed jobs keeps the legacy app an earlier attempt compiled with this alias.
  assert.deepEqual(story68PublicFixture({ ...env, GITHUB_RUN_ATTEMPT: '3' }), fixture)
  assert.match(fixture.alias, /^sb_publishable_cc68_fixture_[a-f0-9]{64}$/)
  assert.deepEqual(fixture.publicBuildEnv, story68PublicBuildEnv(fixture.alias))
  assert.equal(
    fixture.bytes.toString('utf8'),
    JSON.stringify(fixture.publicBuildEnv, null, 2) + '\n'
  )
  assert.equal(fixture.digest, createHash('sha256').update(fixture.bytes).digest('hex'))
  for (const change of [
    { GITHUB_RUN_ID: '8204372184' },
    {
      GITHUB_REPOSITORY: 'other/project',
      GITHUB_WORKFLOW_REF:
        'other/project/.github/workflows/ios-native.yml@refs/heads/main',
    },
  ]) {
    const other = story68PublicFixture({ ...env, ...change })
    assert.notEqual(other.alias, fixture.alias)
    assert.notEqual(other.digest, fixture.digest)
  }
})

test('the live build environment uses the alias only after native gateway admission', () => {
  const fixture = story68PublicFixture(env)
  assert.deepEqual(
    story68RuntimePublicBuildEnv(
      { CC68_PUBLIC_FIXTURE_ADMITTED: fixture.alias },
      'runtime-anon'
    ),
    story68PublicBuildEnv('runtime-anon')
  )
  for (const admitted of [
    undefined,
    story68PublicFixture({ ...env, GITHUB_RUN_ID: '8204372184' }).alias,
  ])
    assert.throws(
      () =>
        story68RuntimePublicBuildEnv(
          { ...env, CC68_PUBLIC_FIXTURE_ADMITTED: admitted },
          'runtime-anon'
        ),
      /not_admitted/
    )
  assert.deepEqual(
    story68RuntimePublicBuildEnv(
      { ...env, CC68_PUBLIC_FIXTURE_ADMITTED: fixture.alias },
      'runtime-anon'
    ),
    fixture.publicBuildEnv
  )
  assert.doesNotMatch(fixture.bytes.toString(), /runtime-anon|SERVICE_ROLE|JWT_SECRET/)
})

test('fixture opt-in requires an approved GitHub-hosted job and valid coordinates', () => {
  assert.equal(story68PublicFixture({}), null)
  for (const change of [
    { GITHUB_EVENT_NAME: 'push' },
    { GITHUB_EVENT_NAME: 'pull_request' },
    { RUNNER_ENVIRONMENT: 'self-hosted' },
    { GITHUB_ACTIONS: '' },
  ])
    assert.throws(() => story68PublicFixture({ ...env, ...change }), /hosted_native_ci/)
  for (const change of [
    { GITHUB_JOB: 'ios-live-font' },
    {
      GITHUB_WORKFLOW_REF:
        'other/project/.github/workflows/ios-native.yml@refs/heads/main',
    },
    {
      GITHUB_WORKFLOW_REF:
        'group/project/.github/workflows/ios-native-canary.yml@refs/heads/main',
    },
    { GITHUB_WORKFLOW_REF: undefined },
  ])
    assert.throws(
      () => story68PublicFixture({ ...env, ...change }),
      /native_job_required/
    )
  for (const change of [{ GITHUB_RUN_ID: '01' }, { GITHUB_REPOSITORY: 'missing-owner' }])
    assert.throws(
      () => story68PublicFixture({ ...env, ...change }),
      /coordinates_invalid/
    )
})

test('the compile-only CLI writes exactly the canonical bytes and prints only their digest', (t) => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'story68-public-fixture-'))
  t.after(() => fs.rmSync(base, { recursive: true, force: true }))
  const location = path.join(base, 'fixtures')
  const runner = fileURLToPath(new URL('./story68-public-build-env.mjs', import.meta.url))
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    [runner, 'write', location],
    {
      env: {
        ...env,
        SUPABASE_SERVICE_ROLE_KEY: 'synthetic-service',
        JWT_SECRET: 'synthetic-signer',
      },
      encoding: 'utf8',
      timeout: 2000,
    }
  )
  const fixture = story68PublicFixture(env)
  assert.equal(status, 0, stderr)
  assert.equal(stdout, `fixture_digest=${fixture.digest}\n`)
  assert.equal(stderr, '')
  assert.deepEqual(fs.readdirSync(location), ['public-build-env.json'])
  const file = path.join(location, 'public-build-env.json')
  assert.deepEqual(fs.readFileSync(file), fixture.bytes)
  assert.equal(fs.statSync(file).mode & 0o777, 0o600)
})
