// Learning path Step 55: Expo SDK 58 upgrade for live font-scale layout.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-55-expo-sdk-58-upgrade-for-live-font-scale-layout
//
// Learning path Step 104: Email signup and database identity safety.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-104-email-signup-and-database-identity-safety
//
// Story 6.15 D15: the journey's own calls to our API (local or preview), and the env-file reads
// it needs. Members are made the way the Expo Go harness makes them (run-maestro.mjs): since
// Story 8.1 a verified Supabase identity and the signup finish step (verified-signup.mjs), then
// the TEST_ENV-gated mobile E2E bearer for that user id, which the local and preview APIs accept
// and the app honors only in a `__DEV__` bundle.
//
// Secrets are read by name and handed straight to a header or a child env; nothing here prints,
// logs or returns one.
import fs from 'node:fs'
import { get } from 'node:http'
import { parse } from 'dotenv'
import { buildMobileE2EAccessToken } from './mobile-e2e-token.mjs'
import { syntheticEmail } from './synthetic-account.mjs'
import { JourneyError, readData } from './test-store-journey.mjs'
import { signUpVerifiedMember, verifiedSignupAuthConfig } from './verified-signup.mjs'

/** One variable from a dotenv file, or undefined. The value is never echoed. */
export function readEnvValue(file, name) {
  if (!file || !fs.existsSync(file)) return undefined
  const value = parse(fs.readFileSync(file))[name]?.trim()
  return value ? value : undefined
}

/** A required variable; the error names the variable and the file, never a value. */
export function requireEnvValue(file, name) {
  const value = readEnvValue(file, name)
  if (!value) throw new JourneyError('test_store_env_missing', `${name} in ${file}`)
  return value
}

/**
 * The Supabase project a member is minted on, read by name from the same env file as the run's
 * other secrets. It must be the project the target API verifies bearers against.
 */
export function journeyAuthConfig(file) {
  const env = Object.fromEntries(
    [
      'SUPABASE_URL',
      'NEXT_PUBLIC_SUPABASE_URL',
      'SUPABASE_SERVICE_ROLE_KEY',
      'SUPABASE_ANON_KEY',
      'NEXT_PUBLIC_SUPABASE_ANON_KEY',
    ].map((name) => [name, readEnvValue(file, name)])
  )
  try {
    return verifiedSignupAuthConfig(env)
  } catch (error) {
    throw new JourneyError('test_store_env_missing', `${error.message} (${file})`)
  }
}

const SUBSCRIPTION = '/api/v1/commerce/subscription'
const PREMIUM_ACCESS = '/api/v1/commerce/premium/access'
const HEALTH = '/api/health'
const LOCAL_HOSTS = new Set(['127.0.0.1', '[::1]', 'localhost'])
const TRANSPORT_CODES = new Set([
  'ABORT_ERR',
  'EAI_AGAIN',
  'ECONNREFUSED',
  'ECONNRESET',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ENOTFOUND',
  'EPIPE',
  'ETIMEDOUT',
  'UND_ERR_BODY_TIMEOUT',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_SOCKET',
])

function transportCode(error) {
  const cause = error?.cause?.code
  if (TRANSPORT_CODES.has(cause)) return cause
  const code = error?.code
  return TRANSPORT_CODES.has(code) ? code : null
}

/** Read only the status of the local listener over a fresh unauthenticated connection. */
function probeLocalHealth(origin) {
  return new Promise((resolve) => {
    const route = HEALTH
    const request = get(
      new URL(route, origin),
      { agent: false, signal: AbortSignal.timeout(3_000) },
      (response) => {
        response.destroy()
        resolve({ route, httpStatus: response.statusCode, transportCode: null })
      }
    )
    request.once('error', (error) =>
      resolve({ route, httpStatus: null, transportCode: transportCode(error) })
    )
  })
}

/**
 * The client the driver uses. `headers` go on every API call (the preview bypass header) and
 * never to Supabase; `auth` is the project `signup` mints the member's identity on.
 */
export function journeyApi({ origin, headers = {}, auth, fetchImpl = fetch }) {
  const call = (path, { token, method = 'GET', body } = {}) =>
    fetchImpl(new URL(path, origin), {
      method,
      headers: {
        ...headers,
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    })
  const commerceRead = async (route, label, token, reads) => {
    if (!reads) return readData(await call(route, { token }), label)
    const read = {
      route,
      outcome: 'pending',
      httpStatus: null,
      transportCode: null,
      elapsedMs: null,
    }
    reads.push(read)
    const start = performance.now()
    try {
      const response = await call(route, { token })
      read.httpStatus = response.status
      const result = await readData(response, label)
      read.outcome = 'success'
      return result
    } catch (error) {
      read.outcome = 'failure'
      read.transportCode = transportCode(error)
      throw error
    } finally {
      read.elapsedMs = Math.round(performance.now() - start)
    }
  }
  return {
    async health() {
      const response = await call(HEALTH)
      if (!response.ok)
        throw new JourneyError('test_store_api_unreachable', String(response.status))
    },
    /** A fresh verified member; returns { userId, authUserId, token }. */
    async signup() {
      if (!auth) throw new JourneyError('test_store_env_missing', 'Supabase Auth config')
      let member
      try {
        member = await signUpVerifiedMember({
          apiBaseUrl: new URL(origin).origin,
          email: syntheticEmail('test-store-'),
          birthdate: '2000-01-15',
          config: auth,
          headers,
          fetchImpl,
        })
      } catch (error) {
        throw new JourneyError(
          'test_store_signup_failed',
          error?.step ? `${error.step}:${error.status}` : String(error?.message)
        )
      }
      return {
        userId: member.userId,
        authUserId: member.authUserId,
        token: buildMobileE2EAccessToken(member.userId),
      }
    },
    subscription: (token, reads) =>
      commerceRead(SUBSCRIPTION, 'subscription', token, reads),
    access: (token, reads) =>
      commerceRead(PREMIUM_ACCESS, 'premium/access', token, reads),
    /** The ledger pull; the status tells a configured ledger (200) from none (503). */
    async refresh(token) {
      const response = await call('/api/v1/commerce/subscription/refresh', {
        method: 'POST',
        token,
      })
      return { status: response.status }
    },
  }
}

/** Both server reads for a member. */
export async function serverState(api, token, reads) {
  const [subscription, access] = await Promise.all([
    api.subscription(token, reads),
    api.access(token, reads),
  ])
  return { subscription, access }
}

/** Adds metadata to a failed direct host commerce read without repeating either commerce request. */
export async function serverStateWithDiagnostics(api, token, origin) {
  const url = new URL(origin)
  if (url.protocol !== 'http:' || !LOCAL_HOSTS.has(url.hostname))
    return serverState(api, token)
  const reads = []
  try {
    return await serverState(api, token, reads)
  } catch (error) {
    // Copy the results at the failing read boundary. A parallel sibling can still be pending.
    const snapshot = reads.map((read) => ({ ...read }))
    const health = await probeLocalHealth(url.origin).catch(() => null)
    if (error instanceof Error) {
      try {
        error.diagnostics = {
          ...error.diagnostics,
          hostServerState: { origin: url.origin, reads: snapshot, health },
        }
      } catch {
        // Evidence collection must preserve the original error, including frozen errors.
      }
    }
    throw error
  }
}

/**
 * Polls the server reads until `accept(state)` returns true. Resolves to the accepted state, or
 * rejects with the last state's failure once `timeoutMs` has passed.
 */
export async function waitForServerState({
  api,
  token,
  accept,
  timeoutMs = 120_000,
  intervalMs = 3_000,
  now = Date.now,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}) {
  const deadline = now() + timeoutMs
  for (;;) {
    const state = await serverState(api, token)
    try {
      if (accept(state)) return state
    } catch (error) {
      if (now() >= deadline) throw error
    }
    if (now() >= deadline)
      throw new JourneyError('test_store_server_wait_timeout', state.subscription?.status)
    await sleep(intervalMs)
  }
}
