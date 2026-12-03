/**
 * The public build environment of the Story 6.8 native harness: loopback origins and the
 * isolated-build switch, plus the runtime's anon key. prepare.mjs writes it for each runtime, and
 * scripts/ci/native-build-cache.mjs keys the native development client by the same values, so the
 * two cannot drift apart.
 */
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const STORY68_API_ORIGIN = 'http://127.0.0.1:4088'
/**
 * The owned auth proxy's port (scripts/e2e-share-card/auth.mjs). Below 32768, outside every
 * runner's ephemeral range: on 53068 an outgoing connection could hold it as its local port, and
 * the proxy's listen then failed (run 44145335277; scripts/lib/owned-listener-ports.test.mjs).
 */
export const STORY68_AUTH_PROXY_PORT = 23068
export const STORY68_AUTH_ORIGIN = `http://127.0.0.1:${STORY68_AUTH_PROXY_PORT}`

/** @param {string} anonKey the anon key of the runtime's own Supabase stack */
export const story68PublicBuildEnv = (anonKey) => ({
  STORY68_NATIVE_TEST_BUILD: '1',
  TEST_ENV: 'local',
  EXPO_PUBLIC_API_BASE_URL: STORY68_API_ORIGIN,
  EXPO_PUBLIC_SUPABASE_URL: STORY68_AUTH_ORIGIN,
  EXPO_PUBLIC_SUPABASE_ANON_KEY: anonKey,
  POSTHOG_API_KEY: '',
})

/** Reserved even when a stack has no fixture alias enabled. */
export const STORY68_FIXTURE_ALIAS_PREFIX = 'sb_publishable_cc68_fixture_'
export const isCanonicalStory68FixtureAlias = (value) =>
  typeof value === 'string' &&
  value.startsWith(STORY68_FIXTURE_ALIAS_PREFIX) &&
  /^[a-f0-9]{64}$/.test(value.slice(STORY68_FIXTURE_ALIAS_PREFIX.length))

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')

/** The compile-only and live jobs have these same public GitHub coordinates in one attempt. */
export function story68PublicFixture(env = process.env) {
  if (env.CC68_PUBLIC_FIXTURE_ALIAS !== '1') return null
  if (
    env.GITHUB_ACTIONS !== 'true' ||
    env.RUNNER_ENVIRONMENT !== 'github-hosted' ||
    !['schedule', 'workflow_dispatch'].includes(env.GITHUB_EVENT_NAME)
  )
    throw new Error('story68_public_fixture_requires_hosted_native_ci')
  const {
    GITHUB_REPOSITORY: repository,
    GITHUB_RUN_ID: run,
    GITHUB_RUN_ATTEMPT: attempt,
  } = env
  if (
    !/^[a-z\d_.-]+\/[a-z\d_.-]+$/i.test(repository ?? '') ||
    !/^[1-9]\d{0,19}$/.test(run ?? '') ||
    !/^[1-9]\d{0,19}$/.test(attempt ?? '')
  )
    throw new Error('story68_public_fixture_run_coordinates_invalid')
  const caller = `${repository.toLowerCase()}/.github/workflows/ios-native.yml@`
  const workflowRef = env.GITHUB_WORKFLOW_REF?.toLowerCase() ?? ''
  if (
    !['ios-legacy-build', 'ios-upgrade'].includes(env.GITHUB_JOB) ||
    !workflowRef.startsWith(caller) ||
    workflowRef.length === caller.length
  )
    throw new Error('story68_public_fixture_native_job_required')
  const alias =
    STORY68_FIXTURE_ALIAS_PREFIX +
    sha256(
      JSON.stringify([
        'story68-public-fixture-v1',
        repository.toLowerCase(),
        run,
        attempt,
      ])
    )
  const publicBuildEnv = story68PublicBuildEnv(alias)
  const bytes = Buffer.from(JSON.stringify(publicBuildEnv, null, 2) + '\n', 'utf8')
  return { alias, publicBuildEnv, bytes, digest: sha256(bytes) }
}

/** A live runtime can use the canonical fixture only after its own gateway admits the alias. */
export function story68RuntimePublicBuildEnv(env, anonKey) {
  const fixture = story68PublicFixture(env)
  if (!fixture) return story68PublicBuildEnv(anonKey)
  if (env.CC68_PUBLIC_FIXTURE_ADMITTED !== fixture.alias)
    throw new Error('story68_public_fixture_not_admitted')
  return fixture.publicBuildEnv
}

export function writeStory68PublicFixture(directory, env = process.env) {
  if (!path.isAbsolute(directory ?? ''))
    throw new Error('story68_public_fixture_dir_required')
  const fixture = story68PublicFixture(env)
  if (!fixture) throw new Error('story68_public_fixture_opt_in_required')
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 })
  fs.writeFileSync(path.join(directory, 'public-build-env.json'), fixture.bytes, {
    mode: 0o600,
    flag: 'wx',
  })
  return fixture.digest
}

if (
  process.argv[1] &&
  fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    const [action, directory, ...extra] = process.argv.slice(2)
    if (action !== 'write' || extra.length)
      throw new Error('usage: story68-public-build-env.mjs write <absolute-directory>')
    console.log(`fixture_digest=${writeStory68PublicFixture(directory)}`)
  } catch (error) {
    console.error(`::error::${error.message}`)
    process.exitCode = 1
  }
}
