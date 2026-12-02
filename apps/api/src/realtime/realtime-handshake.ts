// Story 6.5 owner, moved by CC-8.5: handshake rules every `/api/realtime` namespace shares.
import { ForbiddenException } from '@nestjs/common'

/**
 * A handshake refused before any identity is verified: a foreign Origin, no bearer, or a
 * bearer already past its own expiry. It is a transport refusal, not an affirmative denial,
 * so it carries no availability control. Clients treat it as an ordinary disconnect and keep
 * polling HTTP, which authorizes independently.
 */
export class HandshakeRefused extends Error {}

/** The longest a realtime socket stays open before the client reconnects with a fresh bearer. */
export const REALTIME_CONNECTION_CAP_MS = 295_000

/** The longest bearer a handshake accepts. Ordinary Supabase tokens run past 1 KB. */
const MAX_BEARER_LENGTH = 8192

/**
 * React Native's WebSocket always sends a default Origin built from the socket URL. An Origin
 * naming this server's own host is therefore the native client's absent Origin: it is allowed
 * only with a bearer in handshake auth, which is then verified like any other.
 */
export function sameHostOrigin(origin: string, host: string | undefined) {
  try {
    return Boolean(host) && new URL(origin).host === host
  } catch {
    return false
  }
}

/** The bearer's own `exp` in milliseconds, or 0 when it cannot be read. Never a verification. */
export function expiry(token: string): number {
  try {
    const payload: unknown = JSON.parse(
      Buffer.from(token.split('.')[1] ?? '', 'base64url').toString()
    )
    if (
      payload &&
      typeof payload === 'object' &&
      'exp' in payload &&
      typeof payload.exp === 'number'
    )
      return payload.exp * 1000
  } catch {
    /* Unverified input still requires real identity validation. */
  }
  return 0
}

/** Why a check failed, for logs: an error class or code, never an identifier. */
export function failureReason(error: unknown): string {
  if (error instanceof ForbiddenException) return 'denied'
  const cause: unknown =
    error && typeof error === 'object' && 'cause' in error ? error.cause : undefined
  for (const candidate of [error, cause])
    if (
      candidate &&
      typeof candidate === 'object' &&
      'code' in candidate &&
      typeof candidate.code === 'string'
    )
      return candidate.code
  return error instanceof Error ? error.name : 'unknown'
}

/**
 * The transport checks every namespace runs before it verifies an identity: the Origin is on
 * the allowlist or names this host, the bearer rides in handshake auth (cookies are never
 * read), and the bearer has not already expired. Returns the bearer and its expiry.
 */
export function acceptHandshake(
  handshake: {
    headers: { origin?: string; host?: string }
    auth: Record<string, unknown>
  },
  origins: readonly string[]
): { token: string; expiresAt: number } {
  const origin = handshake.headers.origin
  if (
    origin &&
    !origins.includes(origin) &&
    !sameHostOrigin(origin, handshake.headers.host)
  )
    throw new HandshakeRefused()
  const token: unknown = handshake.auth.token
  if (typeof token !== 'string' || !token || token.length > MAX_BEARER_LENGTH)
    throw new HandshakeRefused()
  const expiresAt = expiry(token)
  if (expiresAt <= Date.now()) throw new HandshakeRefused()
  return { token, expiresAt }
}

/**
 * Hands one dependency loader to several namespaces of one Socket.IO server. A namespace's
 * `acquire(name)` loader marks it as holding the dependencies before it loads them, and
 * `release(name)` drops that hold by name, so a namespace that gave up on a load (a handshake
 * deadline that won the race) still releases what it asked for. The underlying release runs only
 * once no namespace holds the dependencies, so one idle namespace never closes the database
 * client another is still using. Releasing a name that holds nothing is a no-op. Each loaded
 * context is released at most once, however many abandoned loads or idle holds reach it.
 */
export function shareRealtimeDependencies<T extends { release?: () => Promise<void> }>(
  load: () => Promise<T>
) {
  const holders = new Set<string>()
  const releases = new WeakMap<T, Promise<void>>()
  let latest: T | undefined
  const releaseOnce = (deps: T): Promise<void> => {
    if (latest === deps) latest = undefined
    let pending = releases.get(deps)
    if (!pending) {
      pending = deps.release?.() ?? Promise.resolve()
      releases.set(deps, pending)
    }
    return pending
  }
  return {
    acquire: (name: string) => async (): Promise<T> => {
      holders.add(name)
      const deps = await load()
      // Every holder gave up while the load was in flight (a handshake deadline released its
      // name): nobody owns these dependencies, so release them now instead of stranding the
      // context and its pool. A holder that arrived during the load keeps them. Two namespaces
      // abandoning the same cold load share one release.
      if (!holders.size) {
        await releaseOnce(deps).catch(() => undefined)
        return deps
      }
      latest = deps
      return deps
    },
    release: async (name: string): Promise<void> => {
      holders.delete(name)
      if (holders.size || !latest) return
      await releaseOnce(latest)
    },
  }
}
