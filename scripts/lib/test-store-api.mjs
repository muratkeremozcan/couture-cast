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
const LOCAL_READ_BUDGET_MS = 3_000
const PREMIUM_ACCESS_BODY_LIMIT = 4_096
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
function probeLocalHealth(origin, signal) {
  return new Promise((resolve) => {
    const route = HEALTH
    const request = get(new URL(route, origin), { agent: false, signal }, (response) => {
      response.destroy()
      resolve({ route, httpStatus: response.statusCode, transportCode: null })
    })
    request.once('error', (error) =>
      resolve({ route, httpStatus: null, transportCode: transportCode(error) })
    )
  })
}

async function observedRead(route, reads, request) {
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
    const result = await request(read)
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

const isSuccessStatus = (status) => status >= 200 && status < 300

async function readAccessBody(response) {
  const chunks = []
  let size = 0
  for await (const chunk of response) {
    size += chunk.length
    if (size > PREMIUM_ACCESS_BODY_LIMIT)
      throw new JourneyError('test_store_access_body_limit')
    chunks.push(chunk)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new JourneyError('test_store_api_shape')
  }
}

/** The wire shape of the premium access contract. Stage-specific assertions still run. */
function completeAccess(data) {
  if (!data || Object.keys(data).length !== 2) return false
  if (data.source === 'none') return data.premium === false
  return data.premium === true && ['subscription', 'complimentary'].includes(data.source)
}

async function readFreshPremiumAccess(origin, token, signal, read) {
  const response = await new Promise((resolve, reject) => {
    get(
      new URL(PREMIUM_ACCESS, origin),
      { agent: false, signal, headers: { authorization: `Bearer ${token}` } },
      resolve
    ).once('error', reject)
  })
  read.httpStatus = response.statusCode
  if (!isSuccessStatus(read.httpStatus)) {
    response.destroy()
    throw new JourneyError('test_store_api_failed')
  }
  const { data } = (await readAccessBody(response)) ?? {}
  if (!response.complete || !completeAccess(data))
    throw new JourneyError('test_store_api_shape')
  return data
}

/**
 * The client the driver uses. `headers` go on every API call (the preview bypass header) and
 * never to Supabase; `auth` is the project `signup` mints the member's identity on.
 *
 * Every call takes its own connection. The driver runs Maestro and adb or simctl synchronously, so
 * a pooled socket the server closed meanwhile still looks open to the next call, which then fails
 * with ECONNRESET or EPIPE (Test Store journeys of runs 50783339175 and 51569332487).
 */
export function journeyApi({ origin, headers = {}, auth, fetchImpl: send = fetch }) {
  const fetchImpl = (url, init = {}) => {
    const fresh = new Headers(init.headers)
    fresh.set('connection', 'close')
    return send(url, { ...init, headers: Object.fromEntries(fresh) })
  }
  const call = (path, { token, method = 'GET', body, redirect } = {}) =>
    fetchImpl(new URL(path, origin), {
      method,
      headers: {
        ...headers,
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      ...(redirect && { redirect }),
    })
  const commerceRead = async (route, label, token, reads, redirect) => {
    if (!reads) return readData(await call(route, { token }), label)
    return observedRead(route, reads, async (read) => {
      const response = await call(route, { token, redirect })
      read.httpStatus = response.status
      return readData(response, label)
    })
  }
  return {
    origin: new URL(origin).origin,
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
    access: (token, reads, redirect) =>
      commerceRead(PREMIUM_ACCESS, 'premium/access', token, reads, redirect),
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

/** Only the direct loopback premium read can recover from a pre-response socket close. */
export async function serverStateWithDiagnostics(api, token, origin) {
  const url = new URL(origin)
  if (url.protocol !== 'http:' || !LOCAL_HOSTS.has(url.hostname))
    return serverState(api, token)
  const reads = []
  const repeated = []
  const stop = new AbortController()
  let deadline
  let health
  const probe = () => {
    deadline ??= AbortSignal.timeout(LOCAL_READ_BUDGET_MS)
    return (health ??= probeLocalHealth(url.origin, deadline).catch(() => null))
  }
  const matched = api.origin === url.origin && !url.username && !url.password && token
  const accessWithRecovery = async () => {
    try {
      return await api.access(token, reads, matched ? 'manual' : undefined)
    } catch (error) {
      const first = reads.find(({ route }) => route === PREMIUM_ACCESS)
      const retryable =
        matched && first?.httpStatus === null && transportCode(error) === 'UND_ERR_SOCKET'
      if (
        !retryable ||
        stop.signal.aborted ||
        !isSuccessStatus((await probe())?.httpStatus)
      )
        throw error
      const signal = AbortSignal.any([deadline, stop.signal])
      if (signal.aborted) throw error
      try {
        return await observedRead(PREMIUM_ACCESS, repeated, (read) =>
          readFreshPremiumAccess(url.origin, token, signal, read)
        )
      } catch (repeatError) {
        const code = deadline.aborted
          ? 'test_store_access_deadline'
          : repeatError instanceof JourneyError
            ? repeatError.code
            : null
        if (code) repeated[0].failureCode = code
        throw error
      }
    }
  }
  try {
    const [subscription, access] = await Promise.all([
      api.subscription(token, reads),
      accessWithRecovery(),
    ])
    const result = { subscription, access }
    if (repeated.length) {
      result.hostServerStateRecovery = {
        origin: url.origin,
        firstRead: reads.find(({ route }) => route === PREMIUM_ACCESS),
        health: await health,
        repeat: repeated[0],
      }
    }
    return result
  } catch (error) {
    stop.abort()
    // Copy the results at the failing read boundary. A parallel sibling can still be pending.
    const snapshot = reads.map((read) => ({ ...read }))
    const repeat = repeated[0] && { ...repeated[0] }
    const healthResult = await probe()
    if (error instanceof Error) {
      try {
        error.diagnostics = {
          ...error.diagnostics,
          hostServerState: {
            origin: url.origin,
            reads: snapshot,
            health: healthResult,
            ...(repeat && { repeat }),
          },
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
