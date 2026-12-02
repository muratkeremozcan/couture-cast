/**
 * Story 8.3 review: a Redis-backed integration suite fails when its Redis probe fails, unless the
 * run opts out on purpose.
 *
 * A probe that catches its own error and skips turns "CI lost Redis" into a green run with cases
 * marked skipped in a log nobody reads. So a failed probe throws, naming the host and port it
 * tried and keeping the original error as its cause (never the URL or password). A developer
 * with no local Redis sets `INTEGRATION_SKIP_REDIS=1`, and every Redis-backed case then skips
 * with that reason in its skip note.
 */
import type { RedisOptions } from 'ioredis'

export const INTEGRATION_SKIP_REDIS_ENV = 'INTEGRATION_SKIP_REDIS'

/** The skip note when the run opted out of Redis, or null when Redis is required. */
export function redisOptOutReason(env: NodeJS.ProcessEnv = process.env): string | null {
  return env[INTEGRATION_SKIP_REDIS_ENV] === '1'
    ? `${INTEGRATION_SKIP_REDIS_ENV}=1: Redis-backed case skipped on request`
    : null
}

/** The error a failed Redis probe throws: where it looked, why, and how to opt out. */
export function redisProbeFailure(
  connection: Pick<RedisOptions, 'host' | 'port'>,
  cause: unknown
): Error {
  const where = `${connection.host ?? '127.0.0.1'}:${connection.port ?? 6379}`
  const reason =
    cause instanceof Error ? `${cause.name}: ${cause.message}` : String(cause)
  return new Error(
    `Redis probe at ${where} failed (${reason}). Start Redis, or set ${INTEGRATION_SKIP_REDIS_ENV}=1 to skip the Redis-backed cases.`,
    { cause }
  )
}
