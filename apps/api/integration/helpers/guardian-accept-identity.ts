// Learning path Step 104: Email signup and database identity safety.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-104-email-signup-and-database-identity-safety
// Story 8.1 AC7: accepting an invitation takes the verified identity that proved the guardian
// address, and AC8 retires any pre-registered password on that first binding through the Auth
// Admin API. Specs that accept at the service level use these doubles.
import { randomUUID } from 'node:crypto'
import { vi } from 'vitest'
import type { SupabaseAuthAdmin } from '../../src/modules/auth/supabase-auth-admin.js'

/** The verified identity of the invited address, as Auth reports it after an email code. */
export function guardianAcceptIdentity(guardianEmail: string) {
  return {
    identity: { authUserId: randomUUID(), email: guardianEmail, appMetadata: {} },
    accessToken: `guardian-bearer-${randomUUID()}`,
  }
}

/** An Auth Admin that accepts every AC8 call; specs that assert on it read the mocks. */
export function acceptingAuthAdmin() {
  return {
    deleteUser: vi.fn().mockResolvedValue(undefined),
    listUsers: vi.fn(),
    replacePassword: vi.fn().mockResolvedValue(undefined),
    signOutOtherSessions: vi.fn().mockResolvedValue(undefined),
  } as unknown as SupabaseAuthAdmin
}
