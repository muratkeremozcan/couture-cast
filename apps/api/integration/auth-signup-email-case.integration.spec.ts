// Learning path Step 43: Realtime engagement and push notifications.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-43-realtime-engagement-and-push-notifications
// Learning path Step 104: Email signup and database identity safety.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-104-email-signup-and-database-identity-safety
// Story 6.5 owner: one application account per email, whatever its case.
//
// Verified-email identity mapping treats case-variant accounts as ambiguous and denies
// both, so a second signup that differs only in case would lock both people out.
// Story 8.1 moved email signup onto the verified-identity finish step, so these cases now
// drive `signUpFederated` with verified identities whose addresses differ only in case.
import { randomUUID } from 'node:crypto'
import { PrismaClient } from '@prisma/client'
import { ConflictException, UnauthorizedException } from '@nestjs/common'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { isolatedCommunityDatabase } from './helpers/isolated-community-database.js'
import type {
  AccessTokenIdentityService,
  VerifiedSupabaseIdentity,
} from '../src/modules/auth/access-token-identity.service.js'
import { AuthService } from '../src/modules/auth/auth.service.js'
import type { SupabaseAuthAdmin } from '../src/modules/auth/supabase-auth-admin.js'
import type { AnalyticsClient } from '../src/analytics/analytics.service.js'
import type { TelemetryService } from '../src/modules/telemetry/telemetry.service.js'

const database = isolatedCommunityDatabase()
const prisma = new PrismaClient({ datasources: { db: { url: database.url } } })

/** Bearer -> the verified identity `/auth/v1/user` would answer with. */
const identities = new Map<string, VerifiedSupabaseIdentity>()
const identityService = {
  readVerifiedSupabaseIdentity: (token: string) => {
    const identity = identities.get(token)
    return identity
      ? Promise.resolve(identity)
      : Promise.reject(new UnauthorizedException('Invalid access token'))
  },
} as unknown as AccessTokenIdentityService

const service = new AuthService(
  { capture: () => undefined } as unknown as AnalyticsClient,
  prisma,
  { captureEvent: () => Promise.resolve() } as unknown as TelemetryService,
  identityService,
  {
    deleteUser: () => Promise.resolve(),
    replacePassword: () => Promise.resolve(),
    signOutOtherSessions: () => Promise.resolve(),
  } as unknown as SupabaseAuthAdmin
)
const adult = { birthdate: '1990-01-01' }

/** A verified email-code identity for this address, with its own Auth user id. */
function verified(email: string) {
  const token = `email-case-${randomUUID()}`
  identities.set(token, {
    authUserId: randomUUID(),
    email,
    appMetadata: { provider: 'email', providers: ['email'] },
  })
  return token
}

beforeAll(async () => {
  await database.migrate()
}, 60_000)
afterAll(async () => {
  await prisma.$disconnect()
  await database.drop()
})

describe('signup email uniqueness ignores case', () => {
  it('refuses a case-variant duplicate and keeps the first account', async () => {
    const first = await service.signUpFederated(
      verified('Case.Variant@Synthetic.Test'),
      adult
    )
    const duplicate = service.signUpFederated(
      verified('case.variant@synthetic.TEST'),
      adult
    )
    // The address already has a row bound to another Auth identity, so the second identity
    // cannot use it (Story 8.1 ownership invariant).
    await expect(duplicate).rejects.toBeInstanceOf(UnauthorizedException)
    const accounts = await prisma.user.findMany({
      where: { email: { equals: 'case.variant@synthetic.test', mode: 'insensitive' } },
    })
    expect(accounts.map((account) => account.id)).toEqual([first.userId])
    // The stored address is the one the verified identity carries.
    expect(accounts[0]!.email).toBe('Case.Variant@Synthetic.Test')
  })

  it('admits exactly one of three concurrent case-variant signups', async () => {
    const outcomes = await Promise.allSettled([
      service.signUpFederated(verified('Race@Synthetic.Test'), adult),
      service.signUpFederated(verified('race@synthetic.test'), adult),
      service.signUpFederated(verified('RACE@SYNTHETIC.TEST'), adult),
    ])
    expect(outcomes.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(1)
    for (const outcome of outcomes.filter((outcome) => outcome.status === 'rejected'))
      expect([UnauthorizedException, ConflictException]).toContain(
        (outcome.reason as object).constructor
      )
    expect(
      await prisma.user.count({
        where: { email: { equals: 'race@synthetic.test', mode: 'insensitive' } },
      })
    ).toBe(1)
  })

  it('still admits distinct addresses', async () => {
    await expect(
      service.signUpFederated(verified('one@synthetic.test'), adult)
    ).resolves.toBeDefined()
    await expect(
      service.signUpFederated(verified('two@synthetic.test'), adult)
    ).resolves.toBeDefined()
  })
})
