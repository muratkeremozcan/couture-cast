import { calculateAge } from '@couture/utils'
import { Inject, Injectable, Optional, UnauthorizedException } from '@nestjs/common'
import { Prisma, PrismaClient, type AccountDeletionRequest } from '@prisma/client'
import { z } from 'zod'
import type { Request } from 'express'
import { CommunityUnavailableException } from '../community/community-availability.js'
import { API_ROLES, type ApiRole } from './security.types.js'
import {
  PROVISIONED_BY_OPERATORS,
  retirePreRegisteredPassword,
} from './pre-registered-password.js'
import { SUPABASE_AUTH_ADMIN, SupabaseAuthAdmin } from './supabase-auth-admin.js'
import { sameAddress } from '../../common/literal-match.js'

/**
 * Marker claim that identifies the mobile Maestro harness's test token.
 *
 * Kept in sync by hand with `scripts/run-maestro.mjs`, which mints the token.
 * It deliberately does not live in a shared package: nothing in production
 * should be able to import a helper that manufactures bearer tokens.
 */
const MOBILE_E2E_TOKEN_MARKER = 'couturecast-mobile-e2e'

const mobileE2EClaimsSchema = z.object({
  sub: z.string().trim().min(1),
  role: z.unknown(),
  e2e: z.literal(MOBILE_E2E_TOKEN_MARKER),
})

const supabaseIdentitySchema = z
  .object({
    id: z.unknown().optional(),
    app_metadata: z.record(z.string(), z.unknown()).optional(),
    confirmed_at: z.unknown().optional(),
    email: z.unknown().optional(),
    email_confirmed_at: z.unknown().optional(),
    email_verified: z.unknown().optional(),
  })
  .refine(
    (identity) =>
      identity.id !== undefined ||
      identity.email !== undefined ||
      identity.app_metadata !== undefined
  )

export type AccessTokenIdentity = {
  userId: string
  role: ApiRole
}

/** Story 6.17 D3: a Supabase identity whose address Auth has verified. */
export type VerifiedSupabaseIdentity = {
  authUserId: string
  email: string
  appMetadata: Record<string, unknown>
}

/** Story 8.17: the caller of an account deletion, or the deletion their identity already has. */
export type AccountDeletionIdentity =
  | { kind: 'open'; request: AccountDeletionRequest }
  | {
      kind: 'member'
      userId: string
      authUserId: string
      /** The verified address; null when only the service role's metadata names the account. */
      address: string | null
      codeEnteredAt: Date | null
    }

const invalidAccessToken = () => new UnauthorizedException('Invalid access token')

function normalizeString(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined
  }

  const normalized = value.trim()
  return normalized.length > 0 ? normalized : undefined
}

function parseApiRole(value: unknown): ApiRole | undefined {
  const normalized = normalizeString(value)?.toLowerCase()
  return API_ROLES.find((role) => role === normalized)
}

function isConfirmedTimestamp(value: unknown): boolean {
  const timestamp = normalizeString(value)
  return timestamp !== undefined && Number.isFinite(Date.parse(timestamp))
}

function hasVerifiedEmailEvidence(
  identity: z.infer<typeof supabaseIdentitySchema>
): boolean {
  return (
    identity.email_verified === true ||
    isConfirmedTimestamp(identity.email_confirmed_at) ||
    isConfirmedTimestamp(identity.confirmed_at)
  )
}

/**
 * Story 8.1 AC8: a session whose only proof is a password never acts for a member.
 *
 * Hosted Supabase lets anyone create an unconfirmed password user for someone else's address;
 * once the owner confirms it with an email code, that password opens a session for the same Auth
 * user. Members sign in with email codes and Google only, so the API (and the RLS identity
 * function) refuses a session whose `amr` lists nothing but `password`. Identities the service
 * role provisioned (staff with `app_user_id`, operators with `provisioned_by`) are
 * exempt; nobody outside the service role can set app_metadata. GoTrue has already accepted the
 * token, so its payload is only decoded here, never trusted on its own.
 */
export function passwordOnlySession(token: string): boolean {
  return (
    sessionMethods(token)?.every(
      (entry) =>
        typeof entry === 'object' &&
        entry !== null &&
        'method' in entry &&
        entry.method === 'password'
    ) ?? false
  )
}

/** The token's claims, decoded and never verified here. */
function decodedClaims(token: string): Record<string, unknown> {
  const payload = token.split('.')[1]
  if (!payload) return {}
  try {
    const claims: unknown = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
    return claims && typeof claims === 'object' ? { ...claims } : {}
  } catch {
    return {}
  }
}

/** The `amr` list of a token GoTrue has already accepted; null when there is none to read. */
function sessionMethods(token: string): unknown[] | null {
  const { amr } = decodedClaims(token)
  return Array.isArray(amr) ? amr : null
}

/** Story 8.17: `amr` lists a code entry as `otp` with the time in epoch seconds. */
const emailCodeEntrySchema = z.object({
  method: z.literal('otp'),
  timestamp: z.number().finite(),
})

/**
 * Story 8.17 AC3: when this session last proved its address with an emailed code, or null.
 * Auth keeps the time across token refreshes, so refreshing a session never renews it.
 */
export function emailCodeEnteredAt(token: string): Date | null {
  const times = (sessionMethods(token) ?? []).flatMap((entry) => {
    const parsed = emailCodeEntrySchema.safeParse(entry)
    return parsed.success ? [parsed.data.timestamp * 1000] : []
  })
  return times.length > 0 ? new Date(Math.max(...times)) : null
}

/**
 * The same exemption the RLS identity function applies: operators' `provisioned_by`, or an
 * `app_user_id` (which RLS resolves before the binding). A role alone does not exempt a session.
 */
export function serviceProvisionedIdentity(
  appMetadata: Record<string, unknown>
): boolean {
  if (appMetadata.provisioned_by === PROVISIONED_BY_OPERATORS) return true
  const appUserId = appMetadata.app_user_id
  return typeof appUserId === 'string' && appUserId.trim().length > 0
}

const refusesPasswordSession = (token: string, appMetadata: Record<string, unknown>) =>
  passwordOnlySession(token) && !serviceProvisionedIdentity(appMetadata)

/**
 * Story 8.1: binds an unbound row to an Auth identity. False when another request bound the
 * row first to a different identity, or when the identity already owns a different row (the
 * unique index refuses it); a concurrent claim by the same identity counts as bound.
 */
export async function claimUnboundRow(
  prisma: Pick<PrismaClient, 'user'> | Prisma.TransactionClient,
  userId: string,
  authUserId: string
): Promise<boolean> {
  try {
    const claimed = await prisma.user.updateMany({
      where: { id: userId, auth_user_id: null },
      data: { auth_user_id: authUserId },
    })
    if (claimed.count === 1) return true
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
      return false
    throw error
  }
  const bound = await prisma.user.findUnique({
    where: { id: userId },
    select: { auth_user_id: true },
  })
  return bound?.auth_user_id === authUserId
}

/** Runs one database read; a realtime handshake passes its connection gate here. */
export type DatabaseRead = <T>(read: () => Promise<T>) => Promise<T>

const directRead: DatabaseRead = (read) => read()

type DeletionReader = Pick<Prisma.TransactionClient, 'accountDeletionRequest'>

@Injectable()
export class AccessTokenIdentityService {
  constructor(
    @Inject(PrismaClient) private readonly prisma: PrismaClient,
    // Story 8.1 AC8: a sign-in that claims an unbound row retires a pre-registered password.
    // A module or caller that does not provide one gets the real client, which fails closed
    // without a service role key; it is never skipped.
    @Optional()
    @Inject(SUPABASE_AUTH_ADMIN)
    private readonly authAdmin: Pick<
      SupabaseAuthAdmin,
      'replacePassword' | 'signOutOtherSessions'
    > = new SupabaseAuthAdmin()
  ) {}

  private matchK6Bypass(token: string): AccessTokenIdentity | null {
    // The role must be anchored to the known set rather than a generic
    // character class. A greedy `[a-zA-Z0-9_-]+` role swallows the leading
    // segments of any hyphenated user id, so `k6-admin-teen-1` parsed as role
    // "admin-teen" and user "1", which failed every seeded fixture owner.
    const k6Match = /^k6-(guardian|teen|moderator|admin)-(.+)$/.exec(token)
    if (k6Match && k6Match[1] && k6Match[2]) {
      const role = parseApiRole(k6Match[1])
      if (role) {
        return { userId: k6Match[2], role }
      }
    }
    return null
  }

  private matchIntegrationBypass(token: string): AccessTokenIdentity | null {
    const integrationMatch = /^test-token:(guardian|teen|moderator|admin):(.+)$/.exec(
      token
    )
    if (integrationMatch && integrationMatch[1] && integrationMatch[2]) {
      const role = parseApiRole(integrationMatch[1])
      if (role) {
        return { userId: integrationMatch[2], role }
      }
    }
    return null
  }

  /**
   * The mobile Maestro harness uses a JWT-shaped token with an explicit fixture marker.
   * Earlier native clients decoded its sub claim for ownership. Current clients resolve the
   * canonical app user through authenticated GET /user/profile, and this fixture identity
   * reaches that same endpoint. The shape remains for existing isolated native runners.
   *
   * Nothing here verifies a signature or treats the value as a real JWT. It is
   * matched only inside the same `TEST_ENV` gate as every other bypass, only
   * when the third segment is the literal marker, and only when the payload
   * carries the explicit `e2e` marker claim -- so a genuine Supabase JWT, which
   * carries neither, can never take this path and always falls through to real
   * verification.
   */
  private matchMobileE2EBypass(token: string): AccessTokenIdentity | null {
    const segments = token.split('.')
    if (segments.length !== 3) {
      return null
    }

    const payloadSegment = segments[1]
    if (segments[2] !== MOBILE_E2E_TOKEN_MARKER || !payloadSegment) {
      return null
    }

    let claims: unknown
    try {
      claims = JSON.parse(Buffer.from(payloadSegment, 'base64url').toString('utf8'))
    } catch {
      return null
    }

    const parsed = mobileE2EClaimsSchema.safeParse(claims)
    if (!parsed.success) {
      return null
    }

    const role = parseApiRole(parsed.data.role)
    return role ? { userId: parsed.data.sub, role } : null
  }

  private matchPlaywrightBypass(
    token: string,
    request?: Request
  ): AccessTokenIdentity | null {
    const pwMatch = /^test-token-([a-zA-Z0-9_-]+)$/.exec(token)
    if (pwMatch && pwMatch[1]) {
      const role = parseApiRole(pwMatch[1])
      const userIdHeader = request?.headers ? request.headers['x-user-id'] : undefined
      const userId = typeof userIdHeader === 'string' ? userIdHeader.trim() : undefined
      if (role && userId) {
        return { userId, role }
      }
    }
    return null
  }

  private matchFallbackBypass(
    token: string,
    request?: Request
  ): AccessTokenIdentity | null {
    if (token === 'test-token') {
      const roleHeader = request?.headers ? request.headers['x-user-role'] : undefined
      const userIdHeader = request?.headers ? request.headers['x-user-id'] : undefined
      const role = parseApiRole(roleHeader)
      const userId = typeof userIdHeader === 'string' ? userIdHeader.trim() : undefined
      if (role && userId) {
        return { userId, role }
      }
    }
    return null
  }

  private resolveLocalBypass(
    token: string,
    request?: Request
  ): AccessTokenIdentity | null {
    return (
      this.matchK6Bypass(token) ??
      this.matchIntegrationBypass(token) ??
      this.matchMobileE2EBypass(token) ??
      this.matchPlaywrightBypass(token, request) ??
      this.matchFallbackBypass(token, request)
    )
  }

  private async fetchSupabaseIdentity(
    token: string,
    supabaseUrl: string,
    anonKey: string
  ): Promise<unknown> {
    let response: Response
    try {
      const endpoint = new URL(
        '/auth/v1/user',
        `${supabaseUrl.replace(/\/$/, '')}/`
      ).toString()
      response = await fetch(endpoint, {
        method: 'GET',
        headers: {
          apikey: anonKey,
          authorization: `Bearer ${token}`,
        },
        cache: 'no-store',
        signal: AbortSignal.timeout(5_000),
      })
    } catch {
      throw new CommunityUnavailableException()
    }

    if (!response.ok) {
      if (response.status === 401 || response.status === 403) throw invalidAccessToken()
      throw new CommunityUnavailableException()
    }

    try {
      return await response.json()
    } catch {
      throw new CommunityUnavailableException()
    }
  }

  /**
   * The identity Supabase Auth reports for this token. Story 8.17 AC7: while Auth cannot answer, a
   * token whose subject has an accepted deletion is refused all the same. The subject is not
   * verified then, which is safe because it can only refuse; it never grants anything.
   */
  private async readAuthIdentity(
    token: string,
    supabaseUrl: string,
    anonKey: string,
    database: DatabaseRead = directRead,
    db: DeletionReader = this.prisma
  ): Promise<z.infer<typeof supabaseIdentitySchema>> {
    try {
      const body = await this.fetchSupabaseIdentity(token, supabaseUrl, anonKey)
      const identity = supabaseIdentitySchema.safeParse(body)
      if (!identity.success) throw new CommunityUnavailableException()
      return identity.data
    } catch (error) {
      if (error instanceof CommunityUnavailableException)
        await database(() =>
          this.refuseDeletedIdentity(normalizeString(decodedClaims(token).sub), db)
        ).catch((refusal: unknown) => {
          throw refusal instanceof UnauthorizedException ? refusal : error
        })
      throw error
    }
  }

  /**
   * Story 8.1 ownership invariant: a verified address maps to its one row only when that row
   * is bound to this Auth identity, or is still unbound and this identity claims it now.
   * A row bound to a different identity is refused, whatever the address says.
   */
  private async resolveUserIdFromDb(
    authUserIdValue: unknown,
    emailValue: unknown,
    verified: boolean,
    accessToken: string,
    appMetadata: Record<string, unknown>
  ): Promise<string> {
    const authUserId = normalizeString(authUserIdValue)
    const parsedEmail = z.string().trim().email().safeParse(emailValue)
    if (!authUserId || !parsedEmail.success || !verified) {
      throw invalidAccessToken()
    }

    const users = await this.prisma.user.findMany({
      where: {
        email: sameAddress(parsedEmail.data.toLowerCase()),
      },
      select: { id: true, auth_user_id: true },
      take: 2,
    })

    const row = users.length === 1 ? users[0] : undefined
    if (!row) throw invalidAccessToken()
    if (row.auth_user_id === authUserId) return row.id
    if (row.auth_user_id !== null) throw invalidAccessToken()
    await this.refuseDeletedIdentity(authUserId)
    await retirePreRegisteredPassword(
      this.authAdmin,
      { authUserId, appMetadata },
      accessToken
    )
    if (!(await claimUnboundRow(this.prisma, row.id, authUserId)))
      throw invalidAccessToken()
    return row.id
  }

  /**
   * `database` wraps each database read the resolution makes (the app user lookup and the
   * profile read), so a realtime handshake can hold one of its pool's gate slots only for those
   * reads and never across the Supabase HTTP call. Without it the reads run directly.
   */
  async resolveIdentity(
    rawToken: string,
    request?: Request,
    database: DatabaseRead = directRead
  ): Promise<AccessTokenIdentity> {
    const token = rawToken.trim()

    const isTestEnv =
      process.env.TEST_ENV === 'local' ||
      process.env.TEST_ENV === 'preview' ||
      process.env.VERCEL_ENV === 'preview'
    if (isTestEnv) {
      const bypass = this.resolveLocalBypass(token, request)
      if (bypass) {
        return bypass
      }
    }

    const supabaseUrl = process.env.SUPABASE_URL?.trim()
    const anonKey = process.env.SUPABASE_ANON_KEY?.trim()

    if (!token) throw invalidAccessToken()
    if (!supabaseUrl || !anonKey) throw new CommunityUnavailableException()

    const identity = await this.readAuthIdentity(token, supabaseUrl, anonKey, database)
    if (refusesPasswordSession(token, identity.app_metadata ?? {}))
      throw invalidAccessToken()

    try {
      return await this.resolveVerifiedIdentity(identity, token, database)
    } catch (error) {
      if (error instanceof UnauthorizedException) throw error
      throw new CommunityUnavailableException()
    }
  }

  /**
   * Story 6.17 D3: reads the bearer's Supabase identity for the federated signup endpoints,
   * which act on the Auth user itself before any app account exists. No test-token bypass
   * applies: only a real Auth identity with a verified address passes. A caller inside a
   * transaction passes it as `db`: a second connection may never come while it holds the first.
   */
  async readVerifiedSupabaseIdentity(
    rawToken: string,
    db: DeletionReader = this.prisma
  ): Promise<VerifiedSupabaseIdentity> {
    const token = rawToken.trim()
    if (!token) throw invalidAccessToken()
    const supabaseUrl = process.env.SUPABASE_URL?.trim()
    const anonKey = process.env.SUPABASE_ANON_KEY?.trim()
    if (!supabaseUrl || !anonKey) throw new CommunityUnavailableException()

    const identity = await this.readAuthIdentity(
      token,
      supabaseUrl,
      anonKey,
      directRead,
      db
    )

    const authUserId = normalizeString(identity.id)
    const email = z.string().trim().email().safeParse(identity.email)
    if (!authUserId || !email.success || !hasVerifiedEmailEvidence(identity))
      throw invalidAccessToken()
    if (refusesPasswordSession(token, identity.app_metadata ?? {}))
      throw invalidAccessToken()
    await this.refuseDeletedIdentity(authUserId, db)
    return {
      authUserId,
      email: email.data,
      appMetadata: identity.app_metadata ?? {},
    }
  }

  /**
   * Story 8.17 AC7: an identity whose account was deleted gets nothing until Supabase deletes it,
   * even when Supabase is down and its tokens still verify. Without this, a leftover identity
   * could claim or create the member's next account and take it along when the worker deletes it.
   */
  private async refuseDeletedIdentity(
    authUserId: string | undefined,
    db: DeletionReader = this.prisma
  ): Promise<void> {
    if (authUserId && (await this.openDeletion(authUserId, db)))
      throw invalidAccessToken()
  }

  private openDeletion(authUserId: string, db: DeletionReader = this.prisma) {
    return db.accountDeletionRequest.findUnique({
      where: { auth_user_id: authUserId },
    })
  }

  /**
   * Story 8.17: who is asking to delete an account. An identity with an open deletion gets that
   * request back, so a repeat answers like the first call. No teen consent check runs: every
   * account may be deleted by its owner. No test-token bypass applies.
   *
   * It only reads: opening the deletion screen, or a refused code, changes nothing. An unbound row
   * is not claimed here. The accepting transaction checks the binding and the address again.
   */
  async resolveDeletionIdentity(rawToken: string): Promise<AccountDeletionIdentity> {
    const token = rawToken.trim()
    if (!token) throw invalidAccessToken()
    const supabaseUrl = process.env.SUPABASE_URL?.trim()
    const anonKey = process.env.SUPABASE_ANON_KEY?.trim()
    if (!supabaseUrl || !anonKey) throw new CommunityUnavailableException()

    const identity = await this.readAuthIdentity(token, supabaseUrl, anonKey)
    const authUserId = normalizeString(identity.id)
    if (!authUserId) throw invalidAccessToken()
    const appMetadata = identity.app_metadata ?? {}
    if (refusesPasswordSession(token, appMetadata)) throw invalidAccessToken()

    const open = await this.openDeletion(authUserId)
    if (open) return { kind: 'open', request: open }

    const codeEnteredAt = emailCodeEnteredAt(token)
    const email = z.string().trim().email().safeParse(identity.email)
    const address =
      email.success && hasVerifiedEmailEvidence(identity)
        ? email.data.toLowerCase()
        : null
    const named = normalizeString(appMetadata.app_user_id)
    if (named)
      return { kind: 'member', userId: named, authUserId, address, codeEnteredAt }
    if (!address) throw invalidAccessToken()
    const userId = await this.findDeletableAccount(authUserId, address)
    return { kind: 'member', userId, authUserId, address, codeEnteredAt }
  }

  /** The one account with exactly this address, bound to this identity or to none. */
  private async findDeletableAccount(authUserId: string, address: string) {
    const rows = await this.prisma.$queryRaw<
      { id: string; auth_user_id: string | null }[]
    >`SELECT id, auth_user_id FROM "User" WHERE lower(email) = ${address} LIMIT 2`
    const row = rows.length === 1 ? rows[0] : undefined
    if (!row || (row.auth_user_id !== null && row.auth_user_id !== authUserId))
      throw invalidAccessToken()
    return row.id
  }

  private async resolveVerifiedIdentity(
    identity: z.infer<typeof supabaseIdentitySchema>,
    accessToken: string,
    database: DatabaseRead
  ): Promise<AccessTokenIdentity> {
    const appMetadata = identity.app_metadata ?? {}
    const roleValue =
      normalizeString(appMetadata.app_role) ?? normalizeString(appMetadata.role)
    const role = parseApiRole(roleValue)
    if (roleValue && !role) throw invalidAccessToken()

    const trustedAppUserId = normalizeString(appMetadata.app_user_id)
    // This path never reads the `User` row, so a deleted staff account is refused by name.
    if (trustedAppUserId)
      await database(() => this.refuseDeletedIdentity(normalizeString(identity.id)))
    if (trustedAppUserId && role) {
      return { userId: trustedAppUserId, role }
    }

    const verified = hasVerifiedEmailEvidence(identity)
    const userId =
      trustedAppUserId ??
      (await database(() =>
        this.resolveUserIdFromDb(
          identity.id,
          identity.email,
          verified,
          accessToken,
          appMetadata
        )
      ))
    if (role) return { userId, role }
    // Plain email OTP identities obtain their non-privileged role from the existing
    // server-validated profile. Client user_metadata never establishes app identity.
    const profile = await database(() =>
      this.prisma.userProfile.findUnique({
        where: { user_id: userId },
      })
    )
    if (!profile?.birthdate || calculateAge(profile.birthdate) < 13)
      throw invalidAccessToken()
    return { userId, role: calculateAge(profile.birthdate) >= 18 ? 'guardian' : 'teen' }
  }

  async resolveUserId(rawToken: string): Promise<string> {
    return (await this.resolveIdentity(rawToken)).userId
  }
}
