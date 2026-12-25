// Learning path Step 55: Expo SDK 58 upgrade for live font-scale layout.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-55-expo-sdk-58-upgrade-for-live-font-scale-layout
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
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

const LOCAL_SUBSCRIPTION = '/api/v1/commerce/subscription'
const LOCAL_ACCESS = '/api/v1/commerce/premium/access'
const LOCAL_HEALTH = '/api/health'
const LOCAL_REFRESH = LOCAL_SUBSCRIPTION + '/refresh'
const HOST_TOKEN = 'socket-fixture-token'
const ENTITLED = { premium: true, source: 'subscription' }

async function socketFixture(
  t,
  { health = 200, first, repeat, subscription, headers } = {}
) {
  const events = []
  const jsonReply = (response, status, data) => {
    response.writeHead(status, { 'content-type': 'application/json' })
    response.end(JSON.stringify({ data }))
  }
  const close = (request) => request.socket.destroy()
  const listener = http.createServer((request, response) => {
    events.push({
      route: request.url,
      method: request.method,
      socket: request.socket,
      hasBearer: request.headers.authorization === `Bearer ${HOST_TOKEN}`,
      hasFixtureHeader: 'x-private-fixture' in request.headers,
    })
    switch (request.url) {
      case LOCAL_SUBSCRIPTION:
        if (subscription) return subscription(request, response, jsonReply)
        return jsonReply(response, 200, { status: 'active' })
      case LOCAL_ACCESS: {
        const count = events.filter(({ route }) => route === LOCAL_ACCESS).length
        return count === 1
          ? (first ?? close)(request, response, jsonReply)
          : (repeat ?? ((_request, response) => jsonReply(response, 200, ENTITLED)))(
              request,
              response,
              jsonReply
            )
      }
      case LOCAL_HEALTH:
        return typeof health === 'function'
          ? health(request, response, jsonReply)
          : jsonReply(response, health, null)
      case LOCAL_REFRESH:
        return close(request)
      default:
        return jsonReply(response, 404, null)
    }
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
  return { origin, events, api: journeyApi({ origin, headers }) }
}

test('one fresh local premium GET recovers a real socket close and keeps the first failure', async (t) => {
  const { api, origin, events } = await socketFixture(t, {
    headers: { 'x-private-fixture': 'socket-fixture-header' },
  })
  const state = await serverStateWithDiagnostics(api, HOST_TOKEN, origin)
  assert.deepEqual(state.subscription, { status: 'active' })
  assert.deepEqual(state.access, ENTITLED)
  const calls = events.filter(({ route }) => route !== LOCAL_SUBSCRIPTION)
  assert.deepEqual(
    calls.map(({ route }) => route),
    [LOCAL_ACCESS, LOCAL_HEALTH, LOCAL_ACCESS]
  )
  assert.ok(calls.every(({ method }) => method === 'GET'))
  assert.equal(events.filter(({ route }) => route === LOCAL_SUBSCRIPTION).length, 1)
  assert.equal(new Set(calls.map(({ socket }) => socket)).size, 3)
  assert.deepEqual(
    calls.map(({ hasBearer }) => hasBearer),
    [true, false, true]
  )
  assert.deepEqual(
    calls.map(({ hasFixtureHeader }) => hasFixtureHeader),
    [true, false, false]
  )
  const evidence = state.hostServerStateRecovery
  assert.equal(evidence.firstRead.transportCode, 'UND_ERR_SOCKET')
  assert.equal(evidence.firstRead.outcome, 'failure')
  assert.equal(evidence.health.httpStatus, 200)
  assert.equal(evidence.repeat.httpStatus, 200)
  assert.equal(evidence.repeat.outcome, 'success')
  assert.doesNotMatch(JSON.stringify(evidence), /socket-fixture-token|authorization/i)
})

test('bad fresh premium responses retain the original socket error and one repeat observation', async (t) => {
  const cases = [
    ['second socket close', (request) => request.socket.destroy(), null, 'ECONNRESET'],
    [
      'HTTP 503',
      (_request, response, jsonReply) => jsonReply(response, 503, null),
      503,
      null,
    ],
    [
      'HTTP redirect',
      (_request, response) => {
        response.writeHead(302, { location: LOCAL_REFRESH })
        response.end()
      },
      302,
      null,
    ],
    [
      'partial body',
      (_request, response) => {
        response.writeHead(200, { 'content-length': 100 })
        response.write('{"data":', () => setImmediate(() => response.destroy()))
      },
      200,
      'ECONNRESET',
    ],
    [
      'invalid entitlement',
      (_request, response, jsonReply) => {
        jsonReply(response, 200, { premium: true, source: 'none' })
      },
      200,
      null,
    ],
  ]
  for (const [name, repeat, httpStatus, code] of cases) {
    await t.test(name, async (t) => {
      const { api, origin, events } = await socketFixture(t, { repeat })
      await assert.rejects(
        serverStateWithDiagnostics(api, HOST_TOKEN, origin),
        (error) => {
          assert.equal(error.cause?.code, 'UND_ERR_SOCKET')
          const evidence = error.diagnostics.hostServerState
          assert.equal(
            evidence.reads.find(({ route }) => route === LOCAL_ACCESS).transportCode,
            'UND_ERR_SOCKET'
          )
          assert.equal(evidence.health.httpStatus, 200)
          assert.equal(evidence.repeat.outcome, 'failure')
          assert.equal(evidence.repeat.httpStatus, httpStatus)
          assert.equal(evidence.repeat.transportCode, code)
          assert.doesNotMatch(
            JSON.stringify(evidence),
            /socket-fixture-token|authorization/i
          )
          return true
        }
      )
      assert.equal(events.filter(({ route }) => route === LOCAL_ACCESS).length, 2)
      assert.equal(events.filter(({ route }) => route === LOCAL_HEALTH).length, 1)
      assert.equal(events.filter(({ route }) => route === LOCAL_REFRESH).length, 0)
    })
  }
})

test('the fresh health check and full entitlement body share one deadline', async (t) => {
  const { api, origin, events } = await socketFixture(t, {
    health: (_request, response, jsonReply) => {
      const timer = setTimeout(() => jsonReply(response, 200, null), 1_500)
      response.once('close', () => clearTimeout(timer))
    },
    repeat: (_request, response) => {
      response.writeHead(200)
      response.flushHeaders()
      const timer = setTimeout(
        () => response.end(JSON.stringify({ data: ENTITLED })),
        2_200
      )
      response.once('close', () => clearTimeout(timer))
    },
  })
  await assert.rejects(serverStateWithDiagnostics(api, HOST_TOKEN, origin), (error) => {
    assert.equal(error.cause?.code, 'UND_ERR_SOCKET')
    const { health, repeat } = error.diagnostics.hostServerState
    assert.equal(health.httpStatus, 200)
    assert.equal(repeat.httpStatus, 200)
    assert.equal(repeat.failureCode, 'test_store_access_deadline')
    assert.equal(repeat.outcome, 'failure')
    return true
  })
  assert.equal(events.filter(({ route }) => route === LOCAL_ACCESS).length, 2)
})

test('HTTP or unhealthy local failures and mutation or preview socket closes do not repeat', async (t) => {
  await t.test('unhealthy listener', async (t) => {
    const { api, origin, events } = await socketFixture(t, { health: 503 })
    await assert.rejects(serverStateWithDiagnostics(api, HOST_TOKEN, origin), (error) => {
      assert.equal(error.cause?.code, 'UND_ERR_SOCKET')
      assert.equal(error.diagnostics.hostServerState.health.httpStatus, 503)
      assert.equal(error.diagnostics.hostServerState.repeat, undefined)
      return true
    })
    assert.equal(events.filter(({ route }) => route === LOCAL_ACCESS).length, 1)
  })
  await t.test('initial HTTP failure', async (t) => {
    const { api, origin, events } = await socketFixture(t, {
      first: (_request, response, jsonReply) => jsonReply(response, 503, null),
    })
    await assert.rejects(serverStateWithDiagnostics(api, HOST_TOKEN, origin), {
      code: 'test_store_api_failed',
    })
    assert.equal(events.filter(({ route }) => route === LOCAL_ACCESS).length, 1)
  })
  await t.test('a real subscription socket close never repeats', async (t) => {
    const { api, origin, events } = await socketFixture(t, {
      subscription: (request) => request.socket.destroy(),
      first: (_request, response, jsonReply) => jsonReply(response, 200, ENTITLED),
    })
    await assert.rejects(serverStateWithDiagnostics(api, HOST_TOKEN, origin), (error) => {
      assert.equal(error.cause?.code, 'UND_ERR_SOCKET')
      assert.equal(error.diagnostics.hostServerState.repeat, undefined)
      return true
    })
    assert.equal(events.filter(({ route }) => route === LOCAL_SUBSCRIPTION).length, 1)
    assert.equal(events.filter(({ route }) => route === LOCAL_ACCESS).length, 1)
  })
  await t.test(
    'a different supplied loopback origin cannot receive a bearer',
    async (t) => {
      const original = await socketFixture(t)
      const alternate = await socketFixture(t)
      await assert.rejects(
        serverStateWithDiagnostics(original.api, HOST_TOKEN, alternate.origin),
        (error) => error.cause?.code === 'UND_ERR_SOCKET'
      )
      assert.equal(
        original.events.filter(({ route }) => route === LOCAL_ACCESS).length,
        1
      )
      assert.deepEqual(
        alternate.events.map(({ route, hasBearer }) => ({ route, hasBearer })),
        [{ route: LOCAL_HEALTH, hasBearer: false }]
      )
    }
  )
  await t.test('POST and non-local diagnostic mode', async (t) => {
    const { api, events } = await socketFixture(t)
    await assert.rejects(
      api.refresh(HOST_TOKEN),
      (error) => error.cause?.code === 'UND_ERR_SOCKET'
    )
    await assert.rejects(
      serverStateWithDiagnostics(api, HOST_TOKEN, 'https://preview.example.test'),
      (error) => error.cause?.code === 'UND_ERR_SOCKET' && error.diagnostics === undefined
    )
    assert.equal(events.filter(({ route }) => route === LOCAL_REFRESH).length, 1)
    assert.equal(events.filter(({ route }) => route === LOCAL_ACCESS).length, 1)
    assert.equal(events.filter(({ route }) => route === LOCAL_HEALTH).length, 0)
  })
})

test('a read after a synchronous device step does not use a socket the server closed meanwhile', async (t) => {
  // The server is another process: the blocked driver below must not keep it from closing.
  const server = spawn(
    process.execPath,
    [
      '-e',
      `const server = require('node:http').createServer((request, response) =>
        response.end(JSON.stringify({ data: { premium: false, source: 'none' } })))
      server.keepAliveTimeout = 3000
      server.listen(0, '127.0.0.1', () => console.log(server.address().port))`,
    ],
    { stdio: ['ignore', 'pipe', 'inherit'] }
  )
  t.after(() => server.kill())
  const port = await new Promise((resolve) =>
    server.stdout.once('data', (chunk) => resolve(Number(chunk)))
  )
  const origin = `http://127.0.0.1:${port}`
  const api = journeyApi({ origin })
  for (let step = 0; step < 2; step += 1) {
    const state = await serverStateWithDiagnostics(api, HOST_TOKEN, origin)
    assert.deepEqual(state.access, { premium: false, source: 'none' })
    assert.equal(state.hostServerStateRecovery, undefined)
    if (step === 0) spawnSync('sleep', ['5'])
  }
})

// android-native 51569332487: every debug leg failed as "fetch failed" (UND_ERR_SOCKET) on the
// first read after a blocking Maestro flow, on a pooled connection the API had closed meanwhile.
test('every API call takes a connection of its own, so none waits in a pool to go stale', async (t) => {
  const sockets = new Set()
  const listener = http.createServer((request, response) => {
    sockets.add(request.socket)
    response.setHeader('content-type', 'application/json')
    response.end(JSON.stringify({ data: { status: 'none' } }))
  })
  await new Promise((resolve) => listener.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    listener.closeAllConnections()
    listener.close()
  })
  const api = journeyApi({ origin: `http://127.0.0.1:${listener.address().port}` })
  for (let read = 1; read <= 3; read += 1) {
    await api.subscription(HOST_TOKEN)
    assert.equal(sockets.size, read)
  }
  await api.refresh(HOST_TOKEN)
  assert.equal(sockets.size, 4)
})
