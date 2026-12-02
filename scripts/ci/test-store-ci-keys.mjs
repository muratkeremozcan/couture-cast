// Learning path Step 111: Expo SDK 55 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-111-expo-sdk-55-upgrade
//
// Story 6.15b review finding 7 (spec-6-15 D15): the android-test-store legs of android-native.yml
// read the RevenueCat Test Store project's two GitHub secrets:
//   REVENUECAT_TEST_STORE_API_KEY          the public SDK key, which Metro bakes into the
//                                          development bundle (EXPO_PUBLIC_..._TEST_STORE_API_KEY)
//   REVENUECAT_TEST_STORE_SECRET_API_KEY   the project's secret key, which the local API reads as
//                                          REVENUECAT_SECRET_API_KEY for its ledger pull
// `check` runs before anything is installed or built and refuses a public key that is not a Test
// Store key (test_ prefix, revenuecat-key-hygiene.mjs's pattern) and a missing secret key, so a
// production key can never reach the emulator. `write <file>` hands both to the journey as the
// dotenv file run-test-store-journey.mjs reads by name (--secrets-env), owner-readable only.
// Neither command prints a value.
import fs from 'node:fs'
import { pathToFileURL } from 'node:url'

// revenuecat-key-hygiene.mjs's pattern and variable, restated: this check runs before the install,
// and that module loads installed packages. test-store-ci-keys.test.mjs holds the two equal.
export const TEST_KEY_PATTERN = /test_[A-Za-z0-9]{16,}/
export const TEST_STORE_KEY_VARIABLE = 'EXPO_PUBLIC_REVENUECAT_TEST_STORE_API_KEY'

export const PUBLIC_SECRET = 'REVENUECAT_TEST_STORE_API_KEY'
export const SECRET_SECRET = 'REVENUECAT_TEST_STORE_SECRET_API_KEY'
export const API_SECRET_VARIABLE = 'REVENUECAT_SECRET_API_KEY'

/** Why the two keys cannot run the Test Store journey; names only, never a value. */
export function testStoreKeyProblems(env) {
  const publicKey = String(env?.[PUBLIC_SECRET] ?? '')
  const secretKey = String(env?.[SECRET_SECRET] ?? '')
  const problems = []
  if (!publicKey.startsWith('test_'))
    problems.push(`${PUBLIC_SECRET} is not a RevenueCat Test Store key (no test_ prefix)`)
  else if (!new RegExp(`^${TEST_KEY_PATTERN.source}$`).test(publicKey))
    problems.push(`${PUBLIC_SECRET} is not one Test Store key`)
  if (!secretKey) problems.push(`${SECRET_SECRET} is empty`)
  else if (secretKey.startsWith('test_'))
    problems.push(
      `${SECRET_SECRET} holds a public Test Store key, not the project secret`
    )
  else if (/\s/.test(secretKey)) problems.push(`${SECRET_SECRET} holds whitespace`)
  return problems
}

/**
 * The job's local Supabase project (start-local-supabase exports it), which the journey mints its
 * verified member on since Story 8.1 (scripts/lib/test-store-api.mjs journeyAuthConfig). PR 347
 * android-native 46880107626: every Test Store leg stopped at test_store_env_missing because the
 * file held only the RevenueCat keys. Only a loopback project is written, so a hosted project's
 * keys never reach the journey's file.
 */
export const LOCAL_SUPABASE_VARIABLES = Object.freeze([
  'SUPABASE_URL',
  'SUPABASE_ANON_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
])

function localSupabaseLines(env) {
  const values = LOCAL_SUPABASE_VARIABLES.map((name) => String(env?.[name] ?? '').trim())
  if (values.some((value) => !value || /\s/.test(value))) return []
  let url
  try {
    url = new URL(values[0])
  } catch {
    return []
  }
  if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(url.hostname))
    return []
  return LOCAL_SUPABASE_VARIABLES.map((name, index) => `${name}=${values[index]}`)
}

/** The journey's dotenv file body; refuses keys the check refuses. */
export function secretsEnvBody(env) {
  const problems = testStoreKeyProblems(env)
  if (problems.length) throw new Error(`test_store_keys_refused:${problems.join('; ')}`)
  return [
    `${TEST_STORE_KEY_VARIABLE}=${env[PUBLIC_SECRET]}`,
    `${API_SECRET_VARIABLE}=${env[SECRET_SECRET]}`,
    ...localSupabaseLines(env),
    '',
  ].join('\n')
}

export function main([command, file], { env = process.env, log = console } = {}) {
  if (command === 'check') {
    const problems = testStoreKeyProblems(env)
    for (const problem of problems) log.error(`::error::${problem}`)
    if (!problems.length)
      log.log('The Test Store keys are a test_ public key and a secret.')
    return problems.length ? 1 : 0
  }
  if (command === 'write' && file) {
    fs.writeFileSync(file, secretsEnvBody(env), { mode: 0o600 })
    fs.chmodSync(file, 0o600)
    log.log(`Wrote the Test Store keys for the journey to ${file}.`)
    return 0
  }
  log.error('usage: test-store-ci-keys.mjs check | write <file>')
  return 2
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href
) {
  try {
    process.exitCode = main(process.argv.slice(2))
  } catch (error) {
    console.error(`::error::${error.message}`)
    process.exitCode = 1
  }
}
