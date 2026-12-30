// Learning path Step 104: Email signup and database identity safety.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-104-email-signup-and-database-identity-safety
//
// Story 8.1 removed the unauthenticated `POST /api/v1/auth/signup`. An account now exists only
// after its address is proven, so a script that needs a fresh member makes it the way
// playwright/support/helpers/verified-signup.ts does, over the Supabase Auth REST API:
//
//   1. POST /auth/v1/admin/users (service role) creates a confirmed Auth user for the address.
//   2. POST /auth/v1/admin/generate_link (service role) issues a magic link token hash for it.
//   3. POST /auth/v1/verify (anon key) turns the token hash into a real session.
//   4. POST /api/v1/auth/signup/federated with that bearer stores the birthdate.
//
// The API verifies the bearer against its own SUPABASE_URL, so the caller must hand this the
// same project the API reads. Keys and tokens go only into request headers or bodies: every
// error names the step and the HTTP status, never a value.

export const FINISH_SIGNUP_PATH = '/api/v1/auth/signup/federated'

/** A refusal from one step; `step` and `status` are the only details it carries. */
export class VerifiedSignupError extends Error {
  /**
   * @param {string} step
   * @param {number | string} status
   * @param {unknown} [body] the finish step's parsed body, kept off the message
   */
  constructor(step, status, body) {
    super(`Verified signup ${step} answered ${status}`)
    this.name = 'VerifiedSignupError'
    this.step = step
    this.status = status
    Object.defineProperty(this, 'body', { value: body, enumerable: false })
  }
}

/** @param {string | undefined} value */
function trimmed(value) {
  const result = value?.trim()
  return result ? result : undefined
}

/**
 * The Supabase project to mint identities on, read by name from an env-shaped object.
 *
 * @param {Record<string, string | undefined>} [env]
 * @returns {{ url: string, serviceRoleKey: string, anonKey: string }}
 */
export function verifiedSignupAuthConfig(env = process.env) {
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
  return { url: url.replace(/\/+$/, ''), serviceRoleKey, anonKey }
}

/** @param {{ serviceRoleKey: string }} config */
const adminHeaders = (config) => ({
  apikey: config.serviceRoleKey,
  authorization: `Bearer ${config.serviceRoleKey}`,
  'content-type': 'application/json',
})

/** @param {Response} response */
async function readJson(response) {
  const text = await response.text()
  if (!text) return undefined
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

/**
 * Removes one Auth user; an already absent user is not an error.
 *
 * @param {{ url: string, serviceRoleKey: string }} config
 * @param {string} authUserId
 * @param {{ fetchImpl?: typeof fetch }} [options]
 */
export async function deleteAuthUser(config, authUserId, { fetchImpl = fetch } = {}) {
  const response = await fetchImpl(
    `${config.url}/auth/v1/admin/users/${encodeURIComponent(authUserId)}`,
    { method: 'DELETE', headers: adminHeaders(config) }
  )
  if (!response.ok && response.status !== 404)
    throw new VerifiedSignupError('Auth Admin delete', response.status)
}

/**
 * The id of the Auth user with exactly this address, or undefined.
 *
 * @param {{ url: string, serviceRoleKey: string }} config
 * @param {string} email
 * @param {{ fetchImpl?: typeof fetch }} [options]
 * @returns {Promise<string | undefined>}
 */
export async function findAuthUserId(config, email, { fetchImpl = fetch } = {}) {
  const response = await fetchImpl(
    `${config.url}/auth/v1/admin/users?filter=${encodeURIComponent(email)}`,
    { headers: adminHeaders(config) }
  )
  const body = await readJson(response)
  if (!response.ok || !Array.isArray(body?.users))
    throw new VerifiedSignupError('Auth Admin find', response.status)
  return body.users.find((user) => user.email === email)?.id
}

/**
 * Steps 1 to 3: a confirmed Auth user for `email` and a real session for it. A step that fails
 * after the user exists deletes that user before it throws, so no orphan is left behind.
 *
 * @param {string} email
 * @param {{ url: string, serviceRoleKey: string, anonKey: string }} config
 * @param {{ fetchImpl?: typeof fetch }} [options]
 * @returns {Promise<{ email: string, authUserId: string, accessToken: string }>}
 */
export async function createVerifiedIdentity(email, config, { fetchImpl = fetch } = {}) {
  const created = await fetchImpl(`${config.url}/auth/v1/admin/users`, {
    method: 'POST',
    headers: adminHeaders(config),
    body: JSON.stringify({ email, email_confirm: true }),
  })
  const user = await readJson(created)
  const authUserId = typeof user?.id === 'string' ? user.id : undefined
  if (!created.ok || !authUserId)
    throw new VerifiedSignupError('Auth Admin create', created.status)

  try {
    const link = await fetchImpl(`${config.url}/auth/v1/admin/generate_link`, {
      method: 'POST',
      headers: adminHeaders(config),
      body: JSON.stringify({ type: 'magiclink', email }),
    })
    const linkBody = await readJson(link)
    const tokenHash = linkBody?.hashed_token ?? linkBody?.properties?.hashed_token
    if (!link.ok || typeof tokenHash !== 'string' || !tokenHash)
      throw new VerifiedSignupError('Auth Admin generate_link', link.status)

    const verified = await fetchImpl(`${config.url}/auth/v1/verify`, {
      method: 'POST',
      headers: {
        apikey: config.anonKey,
        authorization: `Bearer ${config.anonKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ type: 'magiclink', token_hash: tokenHash }),
    })
    const session = await readJson(verified)
    const accessToken = session?.access_token
    if (!verified.ok || typeof accessToken !== 'string' || !accessToken)
      throw new VerifiedSignupError('verify', verified.status)
    if (session.user?.id !== authUserId)
      throw new VerifiedSignupError('verify', 'a session for another Auth user')
    return { email, authUserId, accessToken }
  } catch (error) {
    await deleteAuthUser(config, authUserId, { fetchImpl }).catch(() => undefined)
    throw error
  }
}

/**
 * Step 4, raw: the finish step's status and parsed body.
 *
 * @param {{
 *   apiBaseUrl: string
 *   accessToken: string
 *   body: unknown
 *   headers?: Record<string, string>
 *   fetchImpl?: typeof fetch
 * }} options
 * @returns {Promise<{ status: number, body: unknown }>}
 */
export async function finishSignup({
  apiBaseUrl,
  accessToken,
  body,
  headers = {},
  fetchImpl = fetch,
}) {
  const response = await fetchImpl(
    `${apiBaseUrl.replace(/\/+$/, '')}${FINISH_SIGNUP_PATH}`,
    {
      method: 'POST',
      headers: {
        ...headers,
        authorization: `Bearer ${accessToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
    }
  )
  return { status: response.status, body: await readJson(response) }
}

/**
 * The whole flow for a script that needs an account: a verified identity, then the birthdate.
 * The session's access token is not returned; callers that act as the member use their own
 * bearer. A refused finish deletes the Auth user it minted before it throws.
 *
 * @param {{
 *   apiBaseUrl: string
 *   email: string
 *   birthdate: string
 *   config: { url: string, serviceRoleKey: string, anonKey: string }
 *   headers?: Record<string, string>   extra headers for the finish POST only
 *   fetchImpl?: typeof fetch
 * }} options
 * @returns {Promise<{
 *   email: string
 *   authUserId: string
 *   userId: string
 *   signup: { userId: string, age?: number, accountStatus?: string, guardianConsentRequired?: boolean }
 * }>}
 */
export async function signUpVerifiedMember({
  apiBaseUrl,
  email,
  birthdate,
  config,
  headers,
  fetchImpl = fetch,
}) {
  const identity = await createVerifiedIdentity(email, config, { fetchImpl })
  const finish = await finishSignup({
    apiBaseUrl,
    accessToken: identity.accessToken,
    body: { birthdate },
    headers,
    fetchImpl,
  })
  const signup = /** @type {any} */ (finish.body)
  if (finish.status !== 201 || typeof signup?.userId !== 'string' || !signup.userId) {
    await deleteAuthUser(config, identity.authUserId, { fetchImpl }).catch(
      () => undefined
    )
    throw new VerifiedSignupError('finish', finish.status, finish.body)
  }
  return { email, authUserId: identity.authUserId, userId: signup.userId, signup }
}
