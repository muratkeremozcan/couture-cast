import { UnauthorizedException } from '@nestjs/common'
import type { AuthenticatedRequest } from '../../src/modules/auth/security.types.js'

/**
 * Story CC-8.7 AC4 (deferred-work.md L154): the `RequestAuthGuard` double the premium
 * integration suites share.
 *
 * The suites exercise the real premium modules over real HTTP and PostgreSQL, but not the
 * Supabase JWT check, so they override `RequestAuthGuard` with this double. It accepts exactly
 * `Bearer premium-test:<id>` (case-sensitive scheme, no leading space, non-empty id; everything
 * after the prefix is the id) and authenticates that id as a guardian, which is what the five
 * suites' copies did. Anything else is a 401.
 */

const PREMIUM_TEST_BEARER = /^Bearer premium-test:(.+)$/

/** The `authorization` header value the double accepts for `userId`. */
export function premiumTestToken(userId: string): string {
  return `Bearer premium-test:${userId}`
}

interface HttpGuardContext {
  switchToHttp: () => { getRequest: () => AuthenticatedRequest }
}

/** Pass to `.overrideGuard(RequestAuthGuard).useValue(...)`. */
export function premiumTestGuardOverride() {
  return {
    canActivate(context: HttpGuardContext): boolean {
      const request = context.switchToHttp().getRequest()
      const header = request.headers.authorization ?? ''
      const userId = PREMIUM_TEST_BEARER.exec(header)?.[1]
      if (!userId) {
        throw new UnauthorizedException('Missing or invalid bearer token')
      }
      request.auth = { token: header, userId, role: 'guardian' }
      return true
    },
  }
}
