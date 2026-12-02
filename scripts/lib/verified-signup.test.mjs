// Learning path Step 104: Email signup and database identity safety.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-104-email-signup-and-database-identity-safety
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  FINISH_SIGNUP_PATH,
  VerifiedSignupError,
  createVerifiedIdentity,
  deleteAuthUser,
  finishSignup,
  signUpVerifiedMember,
  verifiedSignupAuthConfig,
} from './verified-signup.mjs'

const CONFIG = {
  url: 'https://auth.example.test',
  serviceRoleKey: 'fixture-service-role',
  anonKey: 'fixture-anon',
}
const API = 'https://api.example.test'
const AUTH_ID = '00000000-0000-4000-8000-000000000001'

const json = (status, body) =>
  new Response(body === undefined ? '' : JSON.stringify(body), { status })

/**
 * A stand-in for Supabase Auth and the API. `answers` overrides one route's response; every
 * request is recorded with its parsed body.
 */
function fakeFetch(answers = {}) {
  const calls = []
  const routes = {
    'POST /auth/v1/admin/users': () => json(200, { id: AUTH_ID }),
    'POST /auth/v1/admin/generate_link': () =>
      json(200, { id: AUTH_ID, hashed_token: 'fixture-hash' }),
    'POST /auth/v1/verify': () =>
      json(200, { access_token: 'fixture-session', user: { id: AUTH_ID } }),
    [`POST ${FINISH_SIGNUP_PATH}`]: () =>
      json(201, {
        userId: 'app-user-1',
        age: 36,
        accountStatus: 'active',
        guardianConsentRequired: false,
      }),
    [`DELETE /auth/v1/admin/users/${AUTH_ID}`]: () => json(200, {}),
    ...answers,
  }
  const fetchImpl = async (url, init = {}) => {
    const parsed = new URL(String(url))
    const key = `${init.method ?? 'GET'} ${parsed.pathname}`
    calls.push({
      key,
      origin: parsed.origin,
      headers: init.headers ?? {},
      body: init.body ? JSON.parse(init.body) : undefined,
    })
    const route = routes[key]
    if (!route) throw new Error(`unexpected request ${key}`)
    return route()
  }
  return { fetchImpl, calls }
}

test('config reads the server names first, falls back to the public ones, and names what is missing', () => {
  assert.deepEqual(
    verifiedSignupAuthConfig({
      SUPABASE_URL: ' http://127.0.0.1:54321/ ',
      SUPABASE_SERVICE_ROLE_KEY: 'svc',
      SUPABASE_ANON_KEY: 'anon',
      NEXT_PUBLIC_SUPABASE_ANON_KEY: 'public-anon',
    }),
    { url: 'http://127.0.0.1:54321', serviceRoleKey: 'svc', anonKey: 'anon' }
  )
  assert.deepEqual(
    verifiedSignupAuthConfig({
      NEXT_PUBLIC_SUPABASE_URL: 'https://p.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: 'svc',
      NEXT_PUBLIC_SUPABASE_ANON_KEY: 'public-anon',
    }),
    { url: 'https://p.supabase.co', serviceRoleKey: 'svc', anonKey: 'public-anon' }
  )
  assert.throws(
    () => verifiedSignupAuthConfig({ SUPABASE_URL: 'x', SUPABASE_ANON_KEY: ' ' }),
    /needs SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY for/
  )
})

test('a verified identity is minted in order: admin create, magic link, verify with the anon key', async () => {
  const { fetchImpl, calls } = fakeFetch()
  const identity = await createVerifiedIdentity('member@example.com', CONFIG, {
    fetchImpl,
  })
  assert.deepEqual(identity, {
    email: 'member@example.com',
    authUserId: AUTH_ID,
    accessToken: 'fixture-session',
  })
  assert.deepEqual(
    calls.map((call) => call.key),
    [
      'POST /auth/v1/admin/users',
      'POST /auth/v1/admin/generate_link',
      'POST /auth/v1/verify',
    ]
  )
  assert.ok(calls.every((call) => call.origin === CONFIG.url))
  assert.deepEqual(calls[0].body, { email: 'member@example.com', email_confirm: true })
  assert.deepEqual(calls[1].body, { type: 'magiclink', email: 'member@example.com' })
  assert.deepEqual(calls[2].body, { type: 'magiclink', token_hash: 'fixture-hash' })
  for (const admin of calls.slice(0, 2)) {
    assert.equal(admin.headers.apikey, CONFIG.serviceRoleKey)
    assert.equal(admin.headers.authorization, `Bearer ${CONFIG.serviceRoleKey}`)
  }
  // The service role key never reaches the public verify endpoint.
  assert.equal(calls[2].headers.apikey, CONFIG.anonKey)
  assert.doesNotMatch(JSON.stringify(calls[2]), /fixture-service-role/)
})

test('the token hash is also read from the supabase-js shaped properties block', async () => {
  const { fetchImpl } = fakeFetch({
    'POST /auth/v1/admin/generate_link': () =>
      json(200, { properties: { hashed_token: 'fixture-hash' } }),
  })
  const identity = await createVerifiedIdentity('m@example.com', CONFIG, { fetchImpl })
  assert.equal(identity.accessToken, 'fixture-session')
})

test('a refused admin create throws with the step and status and deletes nothing', async () => {
  const { fetchImpl, calls } = fakeFetch({
    'POST /auth/v1/admin/users': () => json(422, { msg: 'email_exists' }),
  })
  await assert.rejects(
    createVerifiedIdentity('m@example.com', CONFIG, { fetchImpl }),
    (error) =>
      error instanceof VerifiedSignupError &&
      error.step === 'Auth Admin create' &&
      error.status === 422
  )
  assert.deepEqual(
    calls.map((call) => call.key),
    ['POST /auth/v1/admin/users']
  )
})

for (const [route, step, status, body] of [
  ['POST /auth/v1/admin/generate_link', 'Auth Admin generate_link', 500, {}],
  ['POST /auth/v1/admin/generate_link', 'Auth Admin generate_link', 200, { id: AUTH_ID }],
  ['POST /auth/v1/verify', 'verify', 429, { msg: 'rate limited' }],
  ['POST /auth/v1/verify', 'verify', 200, { user: { id: AUTH_ID } }],
]) {
  test(`a ${status} from ${route} without a usable answer deletes the minted Auth user`, async () => {
    const { fetchImpl, calls } = fakeFetch({ [route]: () => json(status, body) })
    await assert.rejects(
      createVerifiedIdentity('m@example.com', CONFIG, { fetchImpl }),
      (error) =>
        error instanceof VerifiedSignupError &&
        error.step === step &&
        error.status === status &&
        !/fixture-/.test(error.message)
    )
    assert.equal(calls.at(-1).key, `DELETE /auth/v1/admin/users/${AUTH_ID}`)
  })
}

test('a session for another Auth user is refused and the minted user deleted', async () => {
  const { fetchImpl, calls } = fakeFetch({
    'POST /auth/v1/verify': () =>
      json(200, { access_token: 'fixture-session', user: { id: 'someone-else' } }),
  })
  await assert.rejects(
    createVerifiedIdentity('m@example.com', CONFIG, { fetchImpl }),
    (error) =>
      error.step === 'verify' && error.status === 'a session for another Auth user'
  )
  assert.equal(calls.at(-1).key, `DELETE /auth/v1/admin/users/${AUTH_ID}`)
})

test('finishSignup posts only the given body with the session bearer and extra headers', async () => {
  const { fetchImpl, calls } = fakeFetch()
  const result = await finishSignup({
    apiBaseUrl: `${API}/`,
    accessToken: 'fixture-session',
    body: { birthdate: '1990-06-15' },
    headers: { 'x-vercel-protection-bypass': 'fixture-bypass' },
    fetchImpl,
  })
  assert.equal(result.status, 201)
  assert.equal(result.body.userId, 'app-user-1')
  assert.equal(calls[0].origin, API)
  assert.deepEqual(calls[0].body, { birthdate: '1990-06-15' })
  assert.equal(calls[0].headers.authorization, 'Bearer fixture-session')
  assert.equal(calls[0].headers['x-vercel-protection-bypass'], 'fixture-bypass')
})

test('signUpVerifiedMember returns the app and Auth ids and never the session token', async () => {
  const { fetchImpl, calls } = fakeFetch()
  const member = await signUpVerifiedMember({
    apiBaseUrl: API,
    email: 'member@example.com',
    birthdate: '1990-06-15',
    config: CONFIG,
    headers: { 'x-vercel-protection-bypass': 'fixture-bypass' },
    fetchImpl,
  })
  assert.equal(member.userId, 'app-user-1')
  assert.equal(member.authUserId, AUTH_ID)
  assert.equal(member.signup.accountStatus, 'active')
  assert.doesNotMatch(JSON.stringify(member), /fixture-session/)
  assert.deepEqual(
    calls.map((call) => call.key),
    [
      'POST /auth/v1/admin/users',
      'POST /auth/v1/admin/generate_link',
      'POST /auth/v1/verify',
      `POST ${FINISH_SIGNUP_PATH}`,
    ]
  )
  // The preview bypass goes to the API only, never to Supabase.
  assert.ok(
    calls
      .filter((call) => call.origin === CONFIG.url)
      .every((call) => !('x-vercel-protection-bypass' in call.headers))
  )
})

for (const [status, body] of [
  [403, { code: 'underage' }],
  [409, { message: 'already has an account' }],
  [201, { accountStatus: 'active' }],
]) {
  test(`a finish answering ${status} without a userId throws and deletes the minted Auth user`, async () => {
    const { fetchImpl, calls } = fakeFetch({
      [`POST ${FINISH_SIGNUP_PATH}`]: () => json(status, body),
      // The API already deleted the identity of an under-13 refusal.
      [`DELETE /auth/v1/admin/users/${AUTH_ID}`]: () =>
        json(status === 403 ? 404 : 200, {}),
    })
    await assert.rejects(
      signUpVerifiedMember({
        apiBaseUrl: API,
        email: 'm@example.com',
        birthdate: '2020-01-01',
        config: CONFIG,
        fetchImpl,
      }),
      (error) =>
        error instanceof VerifiedSignupError &&
        error.step === 'finish' &&
        error.status === status &&
        JSON.stringify(error.body) === JSON.stringify(body) &&
        !Object.keys(error).includes('body')
    )
    assert.equal(calls.at(-1).key, `DELETE /auth/v1/admin/users/${AUTH_ID}`)
  })
}

test('deleteAuthUser treats an absent user as deleted and any other refusal as an error', async () => {
  await deleteAuthUser(CONFIG, AUTH_ID, {
    fetchImpl: fakeFetch({
      [`DELETE /auth/v1/admin/users/${AUTH_ID}`]: () => json(404, {}),
    }).fetchImpl,
  })
  await assert.rejects(
    deleteAuthUser(CONFIG, AUTH_ID, {
      fetchImpl: fakeFetch({
        [`DELETE /auth/v1/admin/users/${AUTH_ID}`]: () => json(500, {}),
      }).fetchImpl,
    }),
    (error) => error.step === 'Auth Admin delete' && error.status === 500
  )
})
