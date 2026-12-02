import { Injectable, ServiceUnavailableException } from '@nestjs/common'
import { randomBytes } from 'node:crypto'
import { z } from 'zod'

/**
 * Story 6.17 D3: the one place the API deletes Supabase Auth users.
 *
 * Supabase creates an Auth user the moment a Google sign-in completes, before CoutureCast
 * knows the person's age. An under-13 refusal, a cancelled finish step and the orphan sweep
 * delete that user (and with it the Google name and avatar Supabase keeps in
 * `raw_user_meta_data`) through the Auth Admin API.
 *
 * The service role key is read per call and never logged. A missing key fails the call
 * (503) instead of the process, so environments that never reach this path still boot.
 */
export const SUPABASE_AUTH_ADMIN = 'SUPABASE_AUTH_ADMIN'

export type AuthAdminUser = {
  id: string
  email: string | null
  createdAt: string
  appMetadata: Record<string, unknown>
}

export type AuthAdminUserPage = {
  users: AuthAdminUser[]
  nextPage: number | null
}

const notFoundBodySchema = z.object({ error_code: z.literal('user_not_found') })

const ADMIN_TIMEOUT_MS = 5_000

const adminUserSchema = z.object({
  id: z.string().min(1),
  email: z.string().nullish(),
  created_at: z.string(),
  app_metadata: z.record(z.string(), z.unknown()).nullish(),
})

const adminUserPageSchema = z.object({
  users: z.array(adminUserSchema),
})

// 64 random base64url characters plus one character of each class, 68 in all: under the 72
// byte bcrypt limit Auth hashes with.
const randomUnheldPassword = () => `${randomBytes(48).toString('base64url')}aA1!`

const adminUnavailable = () =>
  new ServiceUnavailableException('Account cleanup is unavailable.')

@Injectable()
export class SupabaseAuthAdmin {
  private config() {
    const url = process.env.SUPABASE_URL?.trim()
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
    if (!url || !key) throw adminUnavailable()
    return { base: url.replace(/\/$/, ''), key }
  }

  private async request(
    path: string,
    init: RequestInit,
    bearer?: string
  ): Promise<Response> {
    const { base, key } = this.config()
    try {
      return await fetch(`${base}/auth/v1${path}`, {
        ...init,
        headers: {
          apikey: key,
          authorization: `Bearer ${bearer ?? key}`,
          ...(init.body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        cache: 'no-store',
        signal: AbortSignal.timeout(ADMIN_TIMEOUT_MS),
      })
    } catch {
      throw adminUnavailable()
    }
  }

  /**
   * Deletes the Auth user and its identities. An already-deleted user counts as done, but only
   * when Auth itself says so (`user_not_found`): a 404 from a wrong `SUPABASE_URL` is a failure.
   */
  async deleteUser(authUserId: string): Promise<void> {
    const response = await this.request(
      `/admin/users/${encodeURIComponent(authUserId)}`,
      {
        method: 'DELETE',
      }
    )
    if (response.ok) return
    if (response.status === 404) {
      const body: unknown = await response.json().catch(() => null)
      if (notFoundBodySchema.safeParse(body).success) return
    }
    throw adminUnavailable()
  }

  async listUsers({
    page,
    perPage,
  }: {
    page: number
    perPage: number
  }): Promise<AuthAdminUserPage> {
    const query = new URLSearchParams({ page: String(page), per_page: String(perPage) })
    const response = await this.request(`/admin/users?${query.toString()}`, {
      method: 'GET',
    })
    if (!response.ok) throw adminUnavailable()
    let body: unknown
    try {
      body = await response.json()
    } catch {
      throw adminUnavailable()
    }
    const parsed = adminUserPageSchema.safeParse(body)
    if (!parsed.success) throw adminUnavailable()
    // Auth reports the total in X-Total-Count; a page shorter than asked is the last one too.
    // Only a plain count is trusted: an empty or malformed header falls back to the page length.
    const totalHeader = response.headers.get('x-total-count')?.trim() ?? ''
    const morePages = /^\d+$/.test(totalHeader)
      ? page * perPage < Number(totalHeader)
      : parsed.data.users.length >= perPage
    return {
      users: parsed.data.users.map((user) => ({
        id: user.id,
        email: user.email ?? null,
        createdAt: user.created_at,
        appMetadata: user.app_metadata ?? {},
      })),
      nextPage: morePages && parsed.data.users.length > 0 ? page + 1 : null,
    }
  }

  /**
   * Story 8.1 AC8: replaces the bearer identity's password with a random one nobody holds, so a
   * password someone set before the owner confirmed the address never opens the account.
   *
   * This is the user-scoped `PUT /user` with the owner's own bearer. Auth then ends every other
   * session and refresh token of the identity and keeps the bearer's. The Admin
   * `PUT /admin/users/{id}` form has no session to keep and ends the owner's session too (GoTrue
   * v2.183.0), which would sign the owner out of the account they just verified.
   *
   * The value carries a lower case letter, an upper case letter, a digit and a symbol, so a
   * project `password_requirements` setting cannot refuse it. With `secure_password_change` on,
   * Auth asks for reauthentication only for a session older than 24 hours; that refusal fails
   * the binding (503) like any other non-2xx answer.
   */
  async replacePassword(accessToken: string): Promise<void> {
    const response = await this.request(
      '/user',
      {
        method: 'PUT',
        body: JSON.stringify({ password: randomUnheldPassword() }),
      },
      accessToken
    )
    if (!response.ok) throw adminUnavailable()
  }

  /** Story 8.1 AC8: ends every session of the bearer's identity except the bearer's own. */
  async signOutOtherSessions(accessToken: string): Promise<void> {
    const response = await this.request(
      '/logout?scope=others',
      { method: 'POST' },
      accessToken
    )
    if (!response.ok) throw adminUnavailable()
  }
}
