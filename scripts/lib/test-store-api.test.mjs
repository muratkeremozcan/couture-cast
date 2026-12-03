// Learning path Step 55: Expo SDK 58 upgrade for live font-scale layout.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-55-expo-sdk-58-upgrade-for-live-font-scale-layout
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import {
  journeyApi,
  journeyAuthConfig,
  readEnvValue,
  requireEnvValue,
  serverStateWithDiagnostics,
  waitForServerState,
} from './test-store-api.mjs'
import { MOBILE_E2E_TOKEN_MARKER } from './mobile-e2e-token.mjs'
import { assertServerPaid } from './test-store-journey.mjs'

function envFile(t, text) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'test-store-env-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const file = path.join(dir, '.env.local')
  fs.writeFileSync(file, text)
  return file
}

test('env values are read by name; a missing one names the variable and file, never a value', (t) => {
  const file = envFile(t, 'PRESENT=fixture-value\nEMPTY=\n')
  assert.equal(readEnvValue(file, 'PRESENT'), 'fixture-value')
  assert.equal(readEnvValue(file, 'EMPTY'), undefined)
  assert.equal(readEnvValue('/nonexistent/.env', 'PRESENT'), undefined)
  assert.throws(
    () => requireEnvValue(file, 'EMPTY'),
    (error) =>
      error.code === 'test_store_env_missing' &&
      error.message.includes('EMPTY') &&
      !error.message.includes('fixture-value')
  )
})

const json = (status, body) => ({
  ok: status < 300,
  status,
  json: async () => body,
  text: async () => JSON.stringify(body),
})

const AUTH = {
  url: 'https://auth.example.test',
  serviceRoleKey: 'fixture-service-role',
  anonKey: 'fixture-anon',
}

/** Supabase Auth's three minting answers, then the API's. */
function authAnswer(url) {
  if (url.endsWith('/auth/v1/admin/users')) return json(200, { id: 'auth-1' })
  if (url.endsWith('/auth/v1/admin/generate_link'))
    return json(200, { hashed_token: 'fixture-hash' })
  if (url.endsWith('/auth/v1/verify'))
    return json(200, { access_token: 'fixture-session', user: { id: 'auth-1' } })
  return undefined
}

test('the Auth config is read by name from the env file and a missing key names it, never a value', (t) => {
  const file = envFile(
    t,
    'SUPABASE_URL=http://127.0.0.1:54321\nSUPABASE_SERVICE_ROLE_KEY=fixture-svc\nNEXT_PUBLIC_SUPABASE_ANON_KEY=fixture-anon\n'
  )
  assert.deepEqual(journeyAuthConfig(file), {
    url: 'http://127.0.0.1:54321',
    serviceRoleKey: 'fixture-svc',
    anonKey: 'fixture-anon',
  })
  const partial = envFile(t, 'SUPABASE_URL=http://127.0.0.1:54321\nSUPABASE_ANON_KEY=x\n')
  assert.throws(
    () => journeyAuthConfig(partial),
    (error) =>
      error.code === 'test_store_env_missing' &&
      error.message.includes('SUPABASE_SERVICE_ROLE_KEY') &&
      !error.message.includes('54321')
  )
})

test('signup mints a verified identity, finishes it, and makes a mobile E2E bearer; only API calls carry the bypass header', async () => {
  const calls = []
  const api = journeyApi({
    origin: 'https://api.example.test',
    headers: { 'x-vercel-protection-bypass': 'fixture' },
    auth: AUTH,
    fetchImpl: async (url, init) => {
      calls.push({ url: String(url), init })
      const minted = authAnswer(String(url))
      if (minted) return minted
      if (String(url).endsWith('/api/v1/auth/signup/federated'))
        return json(201, { userId: 'user-1', accountStatus: 'active' })
      if (String(url).endsWith('/refresh')) return json(503, {})
      return json(200, { data: { status: 'none' } })
    },
  })
  const member = await api.signup()
  assert.equal(member.userId, 'user-1')
  assert.equal(member.authUserId, 'auth-1')
  assert.doesNotMatch(JSON.stringify(member), /fixture-session/)
  const [, payload, marker] = member.token.split('.')
  assert.equal(marker, MOBILE_E2E_TOKEN_MARKER)
  assert.equal(JSON.parse(Buffer.from(payload, 'base64url')).sub, 'user-1')
  assert.deepEqual(await api.subscription(member.token), { status: 'none' })
  assert.deepEqual(await api.refresh(member.token), { status: 503 })
  const apiCalls = calls.filter((call) => call.url.startsWith('https://api.example.test'))
  const authCalls = calls.filter((call) => call.url.startsWith(AUTH.url))
  assert.equal(authCalls.length, 3)
  assert.ok(
    apiCalls.every(
      (call) => call.init.headers['x-vercel-protection-bypass'] === 'fixture'
    )
  )
  assert.ok(
    authCalls.every((call) => !('x-vercel-protection-bypass' in call.init.headers))
  )
  assert.match(
    JSON.parse(authCalls[0].init.body).email,
    /^test-store-.+@synthetic\.test$/
  )
  // The finish carries the minted session and the birthdate alone.
  assert.equal(apiCalls[0].init.headers.authorization, 'Bearer fixture-session')
  assert.deepEqual(JSON.parse(apiCalls[0].init.body), { birthdate: '2000-01-15' })
  assert.equal(apiCalls[1].init.headers.authorization, `Bearer ${member.token}`)
})

test('a failed signup is a coded failure naming the step and status', async () => {
  const api = journeyApi({
    origin: 'http://x.test',
    auth: AUTH,
    fetchImpl: async (url) => authAnswer(String(url)) ?? json(500, {}),
  })
  await assert.rejects(
    api.signup(),
    (error) =>
      error.code === 'test_store_signup_failed' && error.message.endsWith('finish:500')
  )
  const refused = journeyApi({
    origin: 'http://x.test',
    auth: AUTH,
    fetchImpl: async () => json(500, {}),
  })
  await assert.rejects(
    refused.signup(),
    (error) =>
      error.code === 'test_store_signup_failed' &&
      error.message.endsWith('Auth Admin create:500')
  )
  const unconfigured = journeyApi({
    origin: 'http://x.test',
    fetchImpl: async () => json(500, {}),
  })
  await assert.rejects(
    unconfigured.signup(),
    (error) => error.code === 'test_store_env_missing'
  )
})

test('waitForServerState polls until the paid state holds, then times out with the last status', async () => {
  let reads = 0
  const states = ['none', 'none', 'active']
  const api = {
    subscription: async () => {
      const status = states[Math.min(reads++, states.length - 1)]
      return status === 'active'
        ? { status, store: 'test_store', productId: 'premium_monthly' }
        : { status }
    },
    access: async () =>
      reads >= 3
        ? { premium: true, source: 'subscription' }
        : { premium: false, source: 'none' },
  }
  let clock = 0
  const accept = (state) => {
    assertServerPaid(state)
    return true
  }
  const options = {
    api,
    token: 't',
    accept,
    now: () => clock,
    sleep: async (ms) => (clock += ms),
  }
  const state = await waitForServerState({
    ...options,
    timeoutMs: 60_000,
    intervalMs: 1_000,
  })
  assert.equal(state.subscription.status, 'active')
  assert.equal(reads, 3)

  const never = {
    subscription: async () => ({ status: 'none' }),
    access: async () => ({}),
  }
  clock = 0
  await assert.rejects(
    waitForServerState({ ...options, api: never, timeoutMs: 5_000, intervalMs: 1_000 }),
    (error) => error.code === 'test_store_server_not_entitled'
  )
})

test('retains the original error with both direct route observations and fresh unauthenticated health', async (t) => {
  const probes = []
  const listener = http.createServer((request, response) => {
    probes.push({
      path: request.url,
      authorization: request.headers.authorization,
      fixtureHeader: request.headers['x-private-fixture'],
    })
    response.writeHead(200)
    response.end('private-response-fixture')
  })
  await new Promise((resolve) => listener.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise((resolve) => listener.close(resolve)))
  const { port } = listener.address()
  const origin = 'http://127.0.0.1:' + port
  const wanted = Object.assign(new TypeError('fetch failed'), {
    cause: { code: 'ECONNRESET', address: 'private-socket-fixture' },
    diagnostics: { before: true },
  })
  const calls = []
  const api = journeyApi({
    origin,
    headers: { 'x-private-fixture': 'secret-header-fixture' },
    fetchImpl: async (url) => {
      calls.push(url.pathname)
      if (url.pathname.endsWith('/subscription')) {
        await new Promise(setImmediate)
        throw wanted
      }
      return json(200, { data: { premium: true } })
    },
  })
  await assert.rejects(
    serverStateWithDiagnostics(
      api,
      'secret-member-fixture',
      origin.replace('://', '://private:private@')
    ),
    (error) => {
      assert.equal(error, wanted)
      assert.equal(error.diagnostics.before, true)
      const { hostServerState: evidence } = error.diagnostics
      assert.equal(evidence.origin, origin)
      assert.deepEqual(evidence.health, {
        route: '/api/health',
        httpStatus: 200,
        transportCode: null,
      })
      assert.deepEqual(
        evidence.reads.map(({ elapsedMs, ...read }) => {
          assert.ok(Number.isInteger(elapsedMs) && elapsedMs >= 0)
          return read
        }),
        [
          {
            route: '/api/v1/commerce/subscription',
            outcome: 'failure',
            httpStatus: null,
            transportCode: 'ECONNRESET',
          },
          {
            route: '/api/v1/commerce/premium/access',
            outcome: 'success',
            httpStatus: 200,
            transportCode: null,
          },
        ]
      )
      assert.doesNotMatch(JSON.stringify(evidence), /secret|private/)
      return true
    }
  )
  assert.equal(calls.length, 2)
  assert.deepEqual(probes, [
    { path: '/api/health', authorization: undefined, fixtureHeader: undefined },
  ])

  await t.test(
    'preserves the error when existing diagnostics are read-only',
    async () => {
      const previous = wanted.diagnostics
      Object.defineProperty(wanted, 'diagnostics', { writable: false })
      await assert.rejects(
        serverStateWithDiagnostics(api, 'secret-member-fixture', origin),
        (thrown) => thrown === wanted
      )
      assert.equal(wanted.diagnostics, previous)
      assert.equal(probes.length, 2)
    }
  )
})

test('does not run a health probe for a non-local API origin', async () => {
  const origin = 'https://preview.example.test'
  const error = new TypeError('fetch failed')
  let reads = 0
  const api = journeyApi({
    origin,
    fetchImpl: async () => {
      reads += 1
      throw error
    },
  })
  await assert.rejects(serverStateWithDiagnostics(api, 'test', origin), (thrown) => {
    assert.equal(thrown, error)
    assert.equal(thrown.diagnostics, undefined)
    return true
  })
  assert.equal(reads, 2)
})

test('a stalled unauthenticated health probe times out and leaves the first read error intact', async (t) => {
  let probes = 0
  const listener = http.createServer(() => {
    probes += 1
  })
  await new Promise((resolve) => listener.listen(0, '127.0.0.1', resolve))
  t.after(
    () =>
      new Promise((resolve) => {
        listener.closeAllConnections()
        listener.close(resolve)
      })
  )
  const origin = 'http://127.0.0.1:' + listener.address().port
  const failure = Object.assign(new TypeError('fetch failed'), {
    cause: { code: 'private-code-fixture' },
  })
  const sibling = Promise.withResolvers()
  const api = journeyApi({
    origin,
    fetchImpl(url) {
      if (url.pathname.endsWith('/subscription')) throw failure
      return sibling.promise
    },
  })
  await assert.rejects(serverStateWithDiagnostics(api, 'test', origin), (error) => {
    assert.equal(error, failure)
    const { reads, health } = error.diagnostics.hostServerState
    assert.deepEqual(health, {
      route: '/api/health',
      httpStatus: null,
      transportCode: 'ABORT_ERR',
    })
    assert.equal(reads[0].outcome, 'failure')
    assert.equal(reads[0].transportCode, null)
    assert.equal(reads[1].outcome, 'pending')
    assert.equal(reads[1].elapsedMs, null)
    return true
  })
  assert.equal(probes, 1)
})
