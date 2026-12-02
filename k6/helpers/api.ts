// Learning path Step 104: Email signup and database identity safety.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-104-email-signup-and-database-identity-safety
// Couture Cast API flow helpers: response types and reusable request wrappers.
// Mirrors the pattern from k6/helpers/mcp-client.ts in the seon-mcp-server reference.
// Only API mechanics live here — assertions stay in the test file.

import { fail } from 'k6'
import type { ApiResponse } from '@couture/k6-utils'
import { apiUrl } from './config'
import { postJson } from './http'

export type SignupResponse = {
  userId: string
  age: number
  accountStatus: 'active' | 'pending_guardian_consent'
  guardianConsentRequired: boolean
}

export type GuardianInvitationResponse = {
  invitationLink: string
  teenId: string
  deliveryQueued: boolean
}

export type GuardianInvitationAcceptResponse = {
  teenId: string
  guardianId: string
  consentLevel: 'read_only' | 'full_access'
}

type QueueJobCounts = {
  waiting: number
  active: number
  completed: number
  failed: number
  delayed: number
  paused: number
}

/** Mirrors `queueHealthResponseSchema` in `@couture/api-client` (Story 8.3 added the counts). */
export type QueueHealthResponse =
  | {
      status: string
      queues: string[]
      countsStatus: 'available'
      queueCounts: Record<string, QueueJobCounts>
      metrics: Partial<QueueJobCounts>
    }
  | {
      status: string
      queues: string[]
      countsStatus: 'unavailable'
      metrics: Record<string, never>
    }

// Story 8.1 removed the unauthenticated `POST /api/v1/auth/signup`: an account exists only after
// its address is proven. k6 cannot run supabase-js, so it mints the verified session over the
// Supabase Auth REST API the way playwright/support/helpers/verified-signup.ts does through
// supabase-js:
//
//   1. POST /auth/v1/admin/users (service role) creates a confirmed Auth user for the address.
//   2. POST /auth/v1/admin/generate_link (service role) issues a magic link token hash for it.
//   3. POST /auth/v1/verify (anon key) turns the token hash into a real session.
//
// Only the finish step, `POST /api/v1/auth/signup/federated` with that bearer, carries the
// `auth/signup-finish` tag the signup SLO reads. The three minting requests carry their own
// `supabase/*` names so Auth latency never counts toward that threshold.
//
// The run must point k6 and the API at one Supabase project: SUPABASE_URL,
// SUPABASE_SERVICE_ROLE_KEY and SUPABASE_ANON_KEY come from the environment (CI's
// start-local-supabase export, or the env file k6/scripts/run-k6-env.sh loads). Their values go
// only into request headers; nothing here logs a key, a token hash or a session.

type SupabaseAuthConfig = { url: string; serviceRoleKey: string; anonKey: string }

const MINT_TAGS = {
  createUser: { name: 'supabase/admin-create-user', phase: 'identity-mint' },
  generateLink: { name: 'supabase/admin-generate-link', phase: 'identity-mint' },
  verify: { name: 'supabase/verify', phase: 'identity-mint' },
} as const

function envValue(...names: string[]) {
  for (const name of names) {
    const value = __ENV[name]?.trim()
    if (value) return value
  }
  return undefined
}

let cachedAuthConfig: SupabaseAuthConfig | undefined

/** The Supabase project the API verifies bearers against; fails the VU naming what is missing. */
export function supabaseAuthConfig(): SupabaseAuthConfig {
  if (cachedAuthConfig) return cachedAuthConfig
  const url = envValue('SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_URL')
  const serviceRoleKey = envValue('SUPABASE_SERVICE_ROLE_KEY')
  const anonKey = envValue('SUPABASE_ANON_KEY', 'NEXT_PUBLIC_SUPABASE_ANON_KEY')
  const missing = [
    url ? undefined : 'SUPABASE_URL',
    serviceRoleKey ? undefined : 'SUPABASE_SERVICE_ROLE_KEY',
    anonKey ? undefined : 'SUPABASE_ANON_KEY',
  ].filter(Boolean)
  if (!url || !serviceRoleKey || !anonKey)
    return fail(
      `Verified signup needs ${missing.join(', ')} for the Supabase project the API verifies against.`
    )
  cachedAuthConfig = { url: url.replace(/\/+$/, ''), serviceRoleKey, anonKey }
  return cachedAuthConfig
}

/**
 * Steps 1 to 3: a confirmed Auth user for `email` and a real session for it. Returns the
 * session's access token. Any refusal fails the VU with the step and status only.
 */
export function mintVerifiedSession(email: string): string {
  const config = supabaseAuthConfig()
  const admin = {
    apikey: config.serviceRoleKey,
    Authorization: `Bearer ${config.serviceRoleKey}`,
  }

  const created = postJson<{ id?: string }>(
    `${config.url}/auth/v1/admin/users`,
    { email, email_confirm: true },
    { headers: admin, tags: MINT_TAGS.createUser }
  )
  const authUserId = created.body?.id
  if (created.status !== 200 || !authUserId)
    return fail(`Auth Admin could not create a verified user: ${created.status}`)

  const link = postJson<{
    hashed_token?: string
    properties?: { hashed_token?: string }
  }>(
    `${config.url}/auth/v1/admin/generate_link`,
    { type: 'magiclink', email },
    { headers: admin, tags: MINT_TAGS.generateLink }
  )
  const tokenHash = link.body?.hashed_token ?? link.body?.properties?.hashed_token
  if (link.status !== 200 || !tokenHash)
    return fail(`Auth Admin could not issue a sign-in token: ${link.status}`)

  const verified = postJson<{ access_token?: string; user?: { id?: string } }>(
    `${config.url}/auth/v1/verify`,
    { type: 'magiclink', token_hash: tokenHash },
    {
      headers: { apikey: config.anonKey, Authorization: `Bearer ${config.anonKey}` },
      tags: MINT_TAGS.verify,
    }
  )
  // Auth caps token verifications per client IP (auth.rate_limit.token_verifications, 30 per
  // 5 minutes in supabase/config.toml). A smoke run verifies three; an arrival-rate profile
  // verifies one per signup iteration and needs that limit raised on the target project.
  if (verified.status === 429)
    return fail(
      'Supabase Auth rate-limited the token verification (429): raise auth.rate_limit.token_verifications on the target project for this load profile.'
    )
  const accessToken = verified.body?.access_token
  if (verified.status !== 200 || !accessToken)
    return fail(`verify rejected the issued token: ${verified.status}`)
  if (verified.body?.user?.id !== authUserId)
    return fail('The verified session belongs to a different Auth user.')
  return accessToken
}

/** Step 4, the finish POST alone: its latency is the `auth/signup-finish` SLO sample. */
export function finishSignup(
  accessToken: string,
  birthdate: string
): ApiResponse<SignupResponse> {
  return postJson<SignupResponse>(
    apiUrl('/api/v1/auth/signup/federated'),
    { birthdate },
    {
      headers: { Authorization: `Bearer ${accessToken}` },
      tags: { name: 'auth/signup-finish' },
    }
  )
}

/**
 * Signs up a new user the only way Story 8.1 allows: a verified Supabase session for `email`,
 * then `POST /api/v1/auth/signup/federated` with the birthdate.
 * Caller owns all assertions on the finish response; this just wraps the requests.
 */
export function signUp(email: string, birthdate: string): ApiResponse<SignupResponse> {
  return finishSignup(mintVerifiedSession(email), birthdate)
}

/**
 * Extracts the `?token=` query param from a guardian invitation link.
 * Calls k6's `fail()` (which halts the VU) if the token is absent.
 */
export function extractInvitationToken(invitationLink: string): string {
  const match = /[?&]token=([^&]+)/.exec(invitationLink)
  const encodedToken = match?.[1]

  if (!encodedToken) {
    fail('guardian invitation link did not include a token query parameter')
  }

  return decodeURIComponent(encodedToken)
}
