// Learning path Step 104: Email signup and database identity safety.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-104-email-signup-and-database-identity-safety
//
// Story 8.1 removed the unauthenticated `POST /api/v1/auth/signup`. An account now exists only
// after its address is proven, so every spec that needs a fresh member goes through a real
// verified Supabase identity and the finish step the clients use:
//
//   1. Auth Admin creates a confirmed Auth user for the address (service role).
//   2. Auth Admin issues a magic link token hash, and `verifyOtp` turns it into a real session.
//   3. `POST /api/v1/auth/signup/federated` with that bearer stores the birthdate.
//
// The API verifies the bearer against the same Supabase project, so the lane must point the
// helper and the API at one project: local Supabase on localhost lanes, the hosted project on
// deployed lanes (SUPABASE_URL plus SUPABASE_SERVICE_ROLE_KEY from CI secrets).
//
// playwright-utils deviation: Auth Admin calls go through supabase-js and the finish POST uses
// plain fetch so the minted bearer and service-role key never reach request or response logs.
// A plain fetch gets nothing from `use.storageState`, so it adds the preview's protection cookie.
import { createClient } from '@supabase/supabase-js'
import {
  signupResponseSchema,
  type SignupResponse,
} from '@couture/api-client/contracts/http'
import { deploymentCookie } from '../../global-setup-vercel-bypass'

export type VerifiedIdentity = {
  email: string
  authUserId: string
  accessToken: string
}

export type FinishResult = {
  status: number
  body: unknown
}

export type VerifiedMember = VerifiedIdentity & {
  userId: string
  signup: SignupResponse
}

type AuthConfig = { url: string; serviceRoleKey: string; anonKey: string }

function trimmed(value: string | undefined) {
  const result = value?.trim()
  return result ? result : undefined
}

export function verifiedSignupAuthConfig(
  env: NodeJS.ProcessEnv = process.env
): AuthConfig {
  const url = trimmed(env.SUPABASE_URL) ?? trimmed(env.NEXT_PUBLIC_SUPABASE_URL)
  const serviceRoleKey = trimmed(env.SUPABASE_SERVICE_ROLE_KEY)
  const anonKey =
    trimmed(env.SUPABASE_ANON_KEY) ?? trimmed(env.NEXT_PUBLIC_SUPABASE_ANON_KEY)
  const missing = [
    url ? undefined : 'SUPABASE_URL',
    serviceRoleKey ? undefined : 'SUPABASE_SERVICE_ROLE_KEY',
    anonKey ? undefined : 'SUPABASE_ANON_KEY',
  ].filter(Boolean)
  if (missing.length > 0)
    throw new Error(
      `Verified signup needs ${missing.join(', ')} for the Supabase project the API verifies against.`
    )
  return { url: url!, serviceRoleKey: serviceRoleKey!, anonKey: anonKey! }
}

const clientOptions = { auth: { persistSession: false, autoRefreshToken: false } }

function adminClient(config: AuthConfig) {
  return createClient(config.url, config.serviceRoleKey, clientOptions)
}

/**
 * Deletes an Auth user this helper created when a later step fails, so a failed setup leaves
 * nothing behind (the scripts/lib/verified-signup.mjs twin does the same). The original
 * failure is what the caller sees; a cleanup failure is appended to it.
 */
async function withCleanup<T>(
  config: AuthConfig,
  authUserId: string,
  step: () => Promise<T>
): Promise<T> {
  try {
    return await step()
  } catch (failure) {
    const { error } = await adminClient(config).auth.admin.deleteUser(authUserId)
    if (error && error.status !== 404 && failure instanceof Error)
      failure.message += ` (the Auth user it created could not be deleted: ${error.status})`
    throw failure
  }
}

/** Steps 1 and 2: a confirmed Auth user for `email` and a real signed session for it. */
export async function createVerifiedIdentity(
  email: string,
  config: AuthConfig = verifiedSignupAuthConfig()
): Promise<VerifiedIdentity> {
  const admin = adminClient(config).auth.admin
  const created = await admin.createUser({ email, email_confirm: true })
  if (created.error || !created.data.user)
    throw new Error(
      `Auth Admin could not create a verified user: ${created.error?.status}`
    )
  const authUserId = created.data.user.id

  return withCleanup(config, authUserId, async () => {
    const link = await admin.generateLink({ type: 'magiclink', email })
    const tokenHash = link.data?.properties?.hashed_token
    if (link.error || !tokenHash)
      throw new Error(`Auth Admin could not issue a sign-in token: ${link.error?.status}`)

    const anon = createClient(config.url, config.anonKey, clientOptions)
    const verified = await anon.auth.verifyOtp({
      token_hash: tokenHash,
      type: 'magiclink',
    })
    if (verified.error || !verified.data.session)
      throw new Error(`verifyOtp rejected the issued token: ${verified.error?.status}`)
    if (verified.data.session.user.id !== authUserId)
      throw new Error('The verified session belongs to a different Auth user.')

    return { email, authUserId, accessToken: verified.data.session.access_token }
  })
}

/** Step 3, raw: the finish step's status and body, for specs that assert refusals. */
export async function finishSignup(
  apiBaseUrl: string,
  accessToken: string,
  body: unknown
): Promise<FinishResult> {
  const response = await fetch(
    `${apiBaseUrl.replace(/\/$/, '')}/api/v1/auth/signup/federated`,
    {
      method: 'POST',
      headers: {
        ...deploymentCookie(apiBaseUrl),
        authorization: `Bearer ${accessToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
    }
  )
  const text = await response.text()
  let parsed: unknown = text
  try {
    parsed = text ? JSON.parse(text) : undefined
  } catch {
    // Non-JSON bodies are returned as text.
  }
  return { status: response.status, body: parsed }
}

/** The whole flow for specs that need an account: verified identity, then birthdate. */
export async function signUpVerifiedMember(options: {
  apiBaseUrl: string
  email: string
  birthdate: string
  config?: AuthConfig
}): Promise<VerifiedMember> {
  const config = options.config ?? verifiedSignupAuthConfig()
  const identity = await createVerifiedIdentity(options.email, config)
  // A finish that creates no account leaves no Auth user behind either.
  return withCleanup(config, identity.authUserId, async () => {
    const finish = await finishSignup(options.apiBaseUrl, identity.accessToken, {
      birthdate: options.birthdate,
    })
    if (finish.status !== 201)
      throw new Error(
        `Verified signup finish answered ${finish.status}: ${JSON.stringify(finish.body)}`
      )
    const signup = signupResponseSchema.parse(finish.body)
    return { ...identity, userId: signup.userId, signup }
  })
}

/** Removes the Auth users a spec created; app rows are the caller's own cleanup. */
export async function deleteVerifiedIdentities(
  authUserIds: readonly string[],
  config: AuthConfig = verifiedSignupAuthConfig()
): Promise<void> {
  const admin = adminClient(config).auth.admin
  for (const id of authUserIds) {
    const { error } = await admin.deleteUser(id)
    if (error && error.status !== 404)
      throw new Error(`Auth Admin could not delete a test user: ${error.status}`)
  }
}
