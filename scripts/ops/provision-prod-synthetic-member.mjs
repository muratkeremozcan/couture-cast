#!/usr/bin/env node
// Provisions the one persistent synthetic member the production E2E lane signs in as, and checks
// it. Run by an operator, never by CI: it needs the Supabase admin key from the gitignored
// .env.prod, a credential no GitHub secret holds.
//
//   node scripts/ops/provision-prod-synthetic-member.mjs            check only, writes nothing
//   node scripts/ops/provision-prod-synthetic-member.mjs --apply    create or repair the member
//   node scripts/ops/provision-prod-synthetic-member.mjs --apply --push-secrets
//                                                                  and store the lane's inputs
//
// What the lane receives: one secret, the member's password, stored in the GitHub environment
// `prod-synthetic-member`, which only runs on `main` may use (a branch workflow, even a same-
// repository one, cannot read it), and three repository variables that are not secret (the
// member's address, the Supabase URL and its publishable key).
// With those the lane signs in through Supabase's password grant, which yields a session for this
// one member only. The admin key never leaves the operator's machine.
//
// The member is an ordinary adult account: a Supabase Auth user with a confirmed address and a
// password, and the app User that Story 8.1's verified signup binds to it (the member signs in
// with that password and finishes signup through `POST /api/v1/auth/signup/federated`). Nothing
// marks it in the app's own tables; its address (`synthetic-prod-member@example.com`) is how an
// operator recognizes it.
// The password lives in .env.prod (PROD_SYNTHETIC_MEMBER_PASSWORD, generated on first --apply).
import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { appendFileSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
export const SYNTHETIC_MEMBER_EMAIL = 'synthetic-prod-member@example.com'
const BIRTHDATE = '1990-06-15'

const args = new Set(process.argv.slice(2))
const apply = args.has('--apply') || args.has('--push-secrets')
const pushSecrets = args.has('--push-secrets')
const unknown = [...args].filter((a) => !['--apply', '--push-secrets'].includes(a))
if (unknown.length) {
  console.error(`unknown argument: ${unknown.join(' ')}`)
  process.exit(1)
}

// A worktree has no .env.prod of its own (it is gitignored): ENV_PROD_FILE names the checkout's.
const ENV_FILE = process.env.ENV_PROD_FILE ?? path.join(REPO, '.env.prod')

function readEnv(file) {
  const env = {}
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/)
    if (match) env[match[1]] = match[2].trim().replace(/^["']|["']$/g, '')
  }
  return env
}

const env = readEnv(ENV_FILE)
for (const name of [
  'SUPABASE_URL',
  'SUPABASE_SERVICE_ROLE_KEY',
  'NEXT_PUBLIC_SUPABASE_ANON_KEY',
  'PROD_API_BASE_URL',
]) {
  if (!env[name]) {
    console.error(`.env.prod has no ${name}`)
    process.exit(1)
  }
}
const supabaseUrl = env.SUPABASE_URL.replace(/\/$/, '')
const adminKey = env.SUPABASE_SERVICE_ROLE_KEY
const publishableKey = env.NEXT_PUBLIC_SUPABASE_ANON_KEY
const apiBase = env.PROD_API_BASE_URL.replace(/\/$/, '')

// Nothing is sent anywhere until the destinations and the key's kind are known to be right: the
// admin key goes only to the project's own origin, the password and the sign-in only to the
// production hosts, and the key published as a public variable is a publishable one.
const REPO_SLUG = 'muratkeremozcan/couture-cast'
const GITHUB_ENVIRONMENT = 'prod-synthetic-member'
const TRUSTED_API_ORIGIN = 'https://couture-cast-api.vercel.app'
function refuse(reason) {
  console.error(`refused: ${reason}`)
  process.exit(1)
}
if (!/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(supabaseUrl))
  refuse('SUPABASE_URL is not a hosted Supabase project origin')
if (apiBase !== TRUSTED_API_ORIGIN)
  refuse(`PROD_API_BASE_URL is not ${TRUSTED_API_ORIGIN}`)
/** The role claim of a legacy JWT key, or null when the value is not one. */
function legacyKeyRole(key) {
  try {
    return JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString('utf8')).role
  } catch {
    return null
  }
}
if (publishableKey === adminKey) refuse('the public key is the admin key')
if (publishableKey.startsWith('sb_secret_')) refuse('the public key is a secret key')
if (
  !(
    publishableKey.startsWith('sb_publishable_') ||
    legacyKeyRole(publishableKey) === 'anon'
  )
)
  refuse('the public key is neither a publishable key nor a legacy anon key')

let password = env.PROD_SYNTHETIC_MEMBER_PASSWORD
if (!password) {
  if (!apply) {
    console.log('no password yet: --apply generates one into .env.prod')
  } else {
    password = randomBytes(24).toString('base64url')
    appendFileSync(ENV_FILE, `\nPROD_SYNTHETIC_MEMBER_PASSWORD=${password}\n`)
    console.log('generated PROD_SYNTHETIC_MEMBER_PASSWORD into .env.prod')
  }
}

const adminHeaders = {
  apikey: adminKey,
  authorization: `Bearer ${adminKey}`,
  'content-type': 'application/json',
}

async function findAuthUser() {
  for (let page = 1; page <= 20; page += 1) {
    const response = await fetch(
      `${supabaseUrl}/auth/v1/admin/users?page=${page}&per_page=200`,
      {
        headers: adminHeaders,
      }
    )
    if (!response.ok) throw new Error(`Auth admin list answered ${response.status}`)
    const { users } = await response.json()
    const found = users.find((u) => u.email?.toLowerCase() === SYNTHETIC_MEMBER_EMAIL)
    if (found) return found
    if (users.length < 200) return undefined
  }
  return undefined
}

/** A password-grant session for the member, as the lane opens one. */
async function passwordSession() {
  const grant = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: publishableKey, 'content-type': 'application/json' },
    body: JSON.stringify({ email: SYNTHETIC_MEMBER_EMAIL, password }),
    redirect: 'error',
  })
  if (!grant.ok) return { error: `password sign-in answered ${grant.status}` }
  const session = await grant.json()
  return { accessToken: session.access_token }
}

/** Always called after a session this script opened, so no session outlives the run. */
async function revokeSession(accessToken) {
  await fetch(`${supabaseUrl}/auth/v1/logout?scope=local`, {
    method: 'POST',
    headers: {
      apikey: publishableKey,
      authorization: `Bearer ${accessToken}`,
    },
    redirect: 'error',
  }).catch(() => undefined)
}

/**
 * Story 8.1: the app account exists only after the verified identity finishes signup. The member
 * signs in with its password, asks the API whether its signup is finished, and finishes it with
 * the birthdate when it is not. Runs after ensureAuthUser, so the identity and password exist.
 */
async function ensureAppAccount() {
  const session = await passwordSession()
  if (session.error) throw new Error(`App signup could not sign in: ${session.error}`)
  const headers = {
    authorization: `Bearer ${session.accessToken}`,
    'content-type': 'application/json',
    'x-couture-platform': 'web',
  }
  try {
    const status = await fetch(`${apiBase}/api/v1/auth/signup/federated`, {
      headers,
      redirect: 'error',
    })
    if (!status.ok) throw new Error(`App signup status answered ${status.status}`)
    const body = await status.json()
    const state = body?.status ?? body?.data?.status
    if (state === 'complete') return 'exists'
    // Only the documented unfinished answer is finished here; any other state stops the run.
    if (state !== 'needs_birthdate')
      throw new Error(
        `App signup status is ${JSON.stringify(state)}, not needs_birthdate`
      )
    const finish = await fetch(`${apiBase}/api/v1/auth/signup/federated`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ birthdate: BIRTHDATE }),
      redirect: 'error',
    })
    if (finish.status === 201) return 'created'
    throw new Error(`App signup finish answered ${finish.status}`)
  } finally {
    await revokeSession(session.accessToken)
  }
}

/**
 * Story 8.1 AC8: the API and RLS refuse a session whose only proof is a password, unless the
 * service role marked the identity as operator-provisioned. Must match PROVISIONED_BY_OPERATORS
 * in apps/api/src/modules/auth/pre-registered-password.ts and the RLS identity function.
 */
const OPERATOR_PROVISIONED = { provisioned_by: 'couturecast-ops' }

async function ensureAuthUser() {
  const existing = await findAuthUser()
  if (!existing) {
    const response = await fetch(`${supabaseUrl}/auth/v1/admin/users`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        email: SYNTHETIC_MEMBER_EMAIL,
        password,
        email_confirm: true,
        app_metadata: OPERATOR_PROVISIONED,
      }),
    })
    if (!response.ok) throw new Error(`Auth admin create answered ${response.status}`)
    return 'created'
  }
  const response = await fetch(`${supabaseUrl}/auth/v1/admin/users/${existing.id}`, {
    method: 'PUT',
    headers: adminHeaders,
    body: JSON.stringify({
      password,
      email_confirm: true,
      app_metadata: OPERATOR_PROVISIONED,
    }),
  })
  if (!response.ok) throw new Error(`Auth admin update answered ${response.status}`)
  return 'repaired'
}

/**
 * Signs in as the member the way the lane does, reads its profile through the API, and always
 * revokes the session it opened.
 */
async function verifyLaneSignIn() {
  const session = await passwordSession()
  if (session.error) return session.error
  try {
    const profile = await fetch(`${apiBase}/api/v1/user/profile`, {
      headers: {
        authorization: `Bearer ${session.accessToken}`,
        'x-couture-platform': 'web',
      },
      redirect: 'error',
    })
    if (!profile.ok) return `profile check answered ${profile.status}`
    const body = await profile.json()
    const address = body?.data?.user?.email ?? body?.user?.email
    return address?.toLowerCase() === SYNTHETIC_MEMBER_EMAIL
      ? 'ok'
      : 'profile names another member'
  } finally {
    await revokeSession(session.accessToken)
  }
}

function gh(args, input) {
  const result = spawnSync('gh', args, { input, encoding: 'utf8' })
  return { ok: result.status === 0, out: `${result.stdout}${result.stderr}` }
}

function ghRequired(args, input) {
  const result = gh(args, input)
  if (!result.ok) throw new Error(`gh ${args.slice(0, 3).join(' ')} failed`)
}

/** The environment only runs on `main` may use; the password lives in it, not in the repository. */
function ensureGitHubEnvironment() {
  ghRequired([
    'api',
    '-X',
    'PUT',
    `repos/${REPO_SLUG}/environments/${GITHUB_ENVIRONMENT}`,
    '-F',
    'deployment_branch_policy[protected_branches]=false',
    '-F',
    'deployment_branch_policy[custom_branch_policies]=true',
  ])
  const policies = gh(
    [
      'api',
      `repos/${REPO_SLUG}/environments/${GITHUB_ENVIRONMENT}/deployment-branch-policies`,
    ],
    undefined
  )
  if (!policies.ok) throw new Error('reading the environment branch policies failed')
  const names = JSON.parse(policies.out).branch_policies?.map((p) => p.name) ?? []
  for (const name of names)
    if (name !== 'main')
      throw new Error(`the environment allows ${name}; remove it first`)
  if (!names.includes('main'))
    ghRequired([
      'api',
      '-X',
      'POST',
      `repos/${REPO_SLUG}/environments/${GITHUB_ENVIRONMENT}/deployment-branch-policies`,
      '-f',
      'name=main',
      '-f',
      'type=branch',
    ])
  console.log(`environment ${GITHUB_ENVIRONMENT}: main only`)
}

function pushSecretsToGitHub() {
  ensureGitHubEnvironment()
  ghRequired(
    [
      'secret',
      'set',
      'PROD_SYNTHETIC_MEMBER_PASSWORD',
      '--env',
      GITHUB_ENVIRONMENT,
      '-R',
      REPO_SLUG,
    ],
    password
  )
  console.log('set environment secret PROD_SYNTHETIC_MEMBER_PASSWORD')
  // A repository-level copy would reach every workflow that inherits secrets.
  const removed = gh(
    ['secret', 'delete', 'PROD_SYNTHETIC_MEMBER_PASSWORD', '-R', REPO_SLUG],
    undefined
  )
  console.log(`repository-level secret: ${removed.ok ? 'removed' : 'absent'}`)
  for (const [name, value] of [
    ['PROD_SYNTHETIC_MEMBER_EMAIL', SYNTHETIC_MEMBER_EMAIL],
    ['PROD_SUPABASE_URL', supabaseUrl],
    ['PROD_SUPABASE_PUBLISHABLE_KEY', publishableKey],
  ]) {
    ghRequired(['variable', 'set', name, '-R', REPO_SLUG], value)
    console.log(`set variable ${name}`)
  }
}

const authUser = await findAuthUser()
console.log(`auth user: ${authUser ? 'present' : 'missing'}`)
if (apply) {
  // The verified identity first: Story 8.1 signup is finished by a session for it.
  console.log(`auth user: ${await ensureAuthUser()}`)
  console.log(`app account: ${await ensureAppAccount()}`)
}
if (password) {
  const verdict = await verifyLaneSignIn()
  console.log(`lane sign-in: ${verdict}`)
  if (verdict !== 'ok') process.exit(1)
}
if (pushSecrets) pushSecretsToGitHub()
