// Learning path Step 129: Delete my account.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-129-delete-my-account
// Story 8.17 test owner: account deletion on real Postgres (criteria 3 and 5 to 13), with the clock
// injected and doubles only for Supabase Auth, both buckets and both billing processors.
import { randomUUID } from 'node:crypto'
import { Logger } from '@nestjs/common'
import { PrismaClient } from '@prisma/client'
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { buildGarmentObjectPath } from '@couture/utils'
import { AccountDeletionProcessor } from '../src/modules/account-deletion/account-deletion.processor.js'
import type * as PinoConfig from '../src/logger/pino.config.js'
import { DELETION_STEPS } from '../src/modules/account-deletion/account-deletion.policy.js'
import {
  columnsNaming,
  deletionHarness,
  HOUR_MS,
  seedWholeMember,
  sessionToken,
  userReferences,
  type DeletionHarness,
  type SeededMember,
} from './helpers/account-deletion-seed.js'
import { isolatedCommunityDatabase } from './helpers/isolated-community-database.js'
import { scanForIdentity } from './helpers/moderation-history-seed.js'
import { withPrivacyGuards } from './helpers/privacy-guards.js'

vi.setConfig({ testTimeout: 120_000 })

/** Everything the API and the worker log, from Pino and from Nest. */
const { logged } = vi.hoisted(() => ({ logged: [] as string[] }))
vi.mock('../src/logger/pino.config.js', async (importOriginal) => {
  const original = await importOriginal<typeof PinoConfig>()
  const destination = { write: (line: string) => void logged.push(line) }
  return {
    ...original,
    createBaseLogger: () => original.createBaseLogger({ destination }),
  }
})
Logger.overrideLogger({
  log: (...parts: unknown[]) => void logged.push(JSON.stringify(parts)),
  warn: (...parts: unknown[]) => void logged.push(JSON.stringify(parts)),
  error: (...parts: unknown[]) => void logged.push(JSON.stringify(parts)),
})

const database = isolatedCommunityDatabase()
const prisma = new PrismaClient({ datasources: { db: { url: database.url } } })
const REQUESTED_AT = new Date('2026-12-26T12:00:00.000Z')
const after = (hours: number) => new Date(REQUESTED_AT.getTime() + hours * HOUR_MS)
/** Past the community sweep's 70-hour late-write window, inside the 7-day limit. */
const SETTLED = after(71)

let h: DeletionHarness

beforeAll(async () => {
  await database.migrate()
}, 120_000)
afterAll(async () => {
  await prisma.$disconnect()
  await database.drop()
})
beforeEach(() => {
  h = deletionHarness(prisma)
  vi.stubEnv('SUPABASE_URL', 'https://auth.test')
  vi.stubEnv('SUPABASE_ANON_KEY', 'anon')
  vi.stubGlobal('fetch', vi.fn(h.authServer))
})
afterEach(async () => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  // Each test owns the queue: a request it leaves open would be picked up by the next run.
  await prisma.accountDeletionRequest.deleteMany()
})

const requestOf = (reference: string) =>
  prisma.accountDeletionRequest.findUniqueOrThrow({ where: { reference } })
const seed = (label: string) => seedWholeMember(prisma, h, label, REQUESTED_AT)

async function accept(member: SeededMember) {
  const reference = randomUUID()
  await h.service.requestDeletion(member.token, reference, REQUESTED_AT)
  return reference
}

/** Runs the worker, lets the community sweep finish, and runs the worker again. */
async function finish(processor = h.processor) {
  await processor.run(REQUESTED_AT)
  await h.sweepCommunity(after(70.5))
  await h.sweepCommunity(after(70.8))
  return processor.run(SETTLED)
}

/** Everything that belongs to a member who did not ask for anything. */
async function snapshotOf(member: SeededMember) {
  const references = await userReferences(prisma)
  const rows: Record<string, unknown> = {}
  for (const { table, column } of references)
    rows[`${table}.${column}`] = await prisma.$queryRawUnsafe(
      `SELECT to_jsonb(t) AS row FROM ${table} t WHERE "${column}" = $1 ORDER BY to_jsonb(t)::text`,
      member.userId
    )
  return {
    user: await prisma.user.findUnique({ where: { id: member.userId } }),
    rows,
    objects: h.bucket.keysOf(member.userId).sort(),
    postPhoto: h.communityStorage.objects.has(member.postPhoto),
  }
}

describe('the seeded member', () => {
  it('[8.17-INT-01] has a row behind every foreign key to User', async () => {
    const member = await seed('complete')
    const references = await userReferences(prisma)
    const seeded = await columnsNaming(prisma, references, member.userId)
    const all = references.map(
      ({ table, column }) => `${table.replaceAll('"', '')}.${column}`
    )
    // A new table that points at User fails here until the seed, and so the scan, covers it.
    expect(all.filter((name) => !seeded.includes(name)).sort()).toEqual(
      [
        // Written by the deletion itself.
        'AccountDeletionRequest.user_id',
        'ComplimentaryAccessGrant.revoked_by_id',
        'CommunityNotificationPreference.user_id',
        'ModerationErasureRequest.member_id',
        'NotificationPreference.user_id',
      ].sort()
    )
  })
})

describe('accepting a request (criteria 3, 6 and 7)', () => {
  it('[8.17-INT-02] hides content and detaches the identity in one step', async () => {
    const member = await seed('accepted')
    const reference = randomUUID()
    const receipt = await h.service.requestDeletion(member.token, reference, REQUESTED_AT)

    expect(receipt).toEqual({
      reference,
      state: 'in_progress',
      requestedAt: REQUESTED_AT.toISOString(),
      completeBy: after(7 * 24).toISOString(),
      completedAt: null,
    })
    const user = await prisma.user.findUniqueOrThrow({
      where: { id: member.userId },
      include: { profile: true, push_tokens: true },
    })
    expect(user.email).toMatch(/^deleted-[0-9a-f-]{36}@deleted\.invalid$/)
    expect(user.auth_user_id).toBeNull()
    expect(user.profile).toMatchObject({ display_name: null, birthdate: null })
    expect(user.push_tokens).toEqual([])
    expect(
      await prisma.lookbookPost.findUniqueOrThrow({ where: { id: member.postId } })
    ).toMatchObject({ erasure_requested_at: REQUESTED_AT })
    expect(
      await prisma.communitySubject.count({ where: { member_id: member.userId } })
    ).toBe(0)
    expect(h.deletedIdentities).toEqual([member.authUserId])
  })

  it.each([
    [
      'a code entered 11 minutes ago',
      () => sessionToken(new Date(REQUESTED_AT.getTime() - 11 * 60_000)),
    ],
    [
      'a code dated in the future',
      () => sessionToken(new Date(REQUESTED_AT.getTime() + 5 * 60_000)),
    ],
    ['a Google session with no code', () => sessionToken(null)],
  ])('[8.17-INT-03] refuses %s and changes nothing', async (_label, makeToken) => {
    const member = await seed('stale')
    const token = makeToken()
    h.sessions.set(token, { id: member.authUserId, email: member.address })
    const before = await snapshotOf(member)

    await expect(
      h.service.requestDeletion(token, randomUUID(), REQUESTED_AT)
    ).rejects.toMatchObject({
      response: { statusCode: 403, code: 'deletion_code_required' },
    })
    expect(await snapshotOf(member)).toEqual(before)
    expect(await prisma.accountDeletionRequest.count()).toBe(0)
  })

  it('[8.17-INT-04] answers a repeat and a race with the first request', async () => {
    const member = await seed('repeated')
    h.authAdmin.deleteUser.mockRejectedValue(new Error('auth is down'))
    const [first, raced] = await Promise.all([
      h.service.requestDeletion(member.token, randomUUID(), REQUESTED_AT),
      h.service.requestDeletion(member.token, randomUUID(), REQUESTED_AT),
    ])
    const repeated = await h.service.requestDeletion(member.token, randomUUID(), after(1))
    expect(raced).toEqual(first)
    expect(repeated).toEqual(first)
    expect(await prisma.accountDeletionRequest.count()).toBe(1)
  })

  it('[8.17-INT-05] refuses a reference another member used, reveals nothing and changes nothing', async () => {
    const [first, second] = [await seed('first'), await seed('second')]
    const reference = await accept(first)
    const before = await snapshotOf(second)

    const refusal = await h.service
      .requestDeletion(second.token, reference, REQUESTED_AT)
      .then(
        () => null,
        (error: { getResponse(): unknown }) => error.getResponse()
      )
    expect(refusal).toEqual({
      statusCode: 409,
      error: 'Conflict',
      message: 'This reference cannot be used. Send a new one.',
    })
    expect(await snapshotOf(second)).toEqual(before)
  })

  it('[8.17-INT-06] refuses the old identity everywhere while Supabase is down, then retries it', async () => {
    const member = await seed('auth-down')
    h.authAdmin.deleteUser.mockRejectedValueOnce(new Error('auth is down'))
    const reference = await accept(member)
    expect((await requestOf(reference)).step).toBe('identity')

    const refused = { status: 401 }
    await expect(h.identities.resolveIdentity(member.token)).rejects.toMatchObject(
      refused
    )
    // A signup or guardian acceptance with the leftover session.
    await expect(
      h.identities.readVerifiedSupabaseIdentity(member.token)
    ).rejects.toMatchObject(refused)
    // The same address already has a new, still unclaimed row: the old identity must not take it.
    const next = await prisma.user.create({ data: { email: member.address } })
    await expect(h.identities.resolveIdentity(member.token)).rejects.toMatchObject(
      refused
    )
    expect(
      (await prisma.user.findUniqueOrThrow({ where: { id: next.id } })).auth_user_id
    ).toBeNull()

    await h.processor.run(REQUESTED_AT)
    expect(h.deletedIdentities).toEqual([member.authUserId])
  })

  it('[8.17-INT-07] refuses a deleted staff identity that names its account directly', async () => {
    const member = await seed('staff')
    h.sessions.set(member.token, {
      id: member.authUserId,
      email: member.address,
      staffId: member.userId,
    })
    await expect(h.identities.resolveIdentity(member.token)).resolves.toMatchObject({
      userId: member.userId,
    })
    h.authAdmin.deleteUser.mockRejectedValue(new Error('auth is down'))
    await accept(member)
    await expect(h.identities.resolveIdentity(member.token)).rejects.toMatchObject({
      status: 401,
    })
  })

  it("[8.17-INT-08] removes the address from other people's mail and invitations, and only there", async () => {
    const [member, bystander] = [await seed('invited'), await seed('bystander')]
    await accept(member)

    const mail = await prisma.eventEnvelope.findUniqueOrThrow({
      where: { id: member.invitationMailId },
    })
    expect(mail.payload).toEqual({ teenId: member.teenId, template: { kept: 'kept' } })
    const addressed = await prisma.guardianInvitation.findMany({
      where: { teen_id: member.teenId },
    })
    expect(addressed.map((row) => row.guardian_email)).toEqual([
      `earlier-${member.address}`,
    ])
    expect(
      await prisma.guardianInvitation.count({ where: { teen_id: bystander.teenId } })
    ).toBe(2)
  })
})

describe('finishing a deletion (criteria 5, 8, 10 and 12)', () => {
  it('[8.17-INT-10] leaves the member only where criterion 8 allows, and a second member untouched', async () => {
    const [member, bystander] = [await seed('leaving'), await seed('staying')]
    const before = await snapshotOf(bystander)
    logged.length = 0
    const reference = await accept(member)
    expect(await finish()).toMatchObject({ completed: 1, failed: 0 })

    const journal = logged.join('')
    expect(journal).toContain('account_deletion_billing_erased')
    for (const name of [member.userId, member.authUserId, member.address, reference])
      expect(journal).not.toContain(name)

    expect(await prisma.user.findUnique({ where: { id: member.userId } })).toBeNull()
    expect(await requestOf(reference)).toMatchObject({
      state: 'complete',
      step: 'done',
      user_id: null,
      auth_user_id: null,
      completed_at: SETTLED,
    })
    const hits = await scanForIdentity(prisma, [
      member.userId,
      member.address,
      member.displayName,
      member.alias,
      member.planted,
      member.authUserId,
      member.stripeSubscriptionId,
      member.cooldownKey,
    ])
    // The identity is refused for a day more (INT-30). That row holds nothing else.
    expect(hits).toEqual([
      'AuditLog.event_data',
      'AuditLog.user_id',
      'RevokedAuthIdentity.auth_user_id',
    ])
    expect(
      await prisma.auditLog.count({
        where: { user_id: member.userId, ip_address: '203.0.113.7' },
      })
    ).toBe(1)

    // Records about other people that this member had touched stay, without the member.
    expect(
      await prisma.moderationDecision.findUniqueOrThrow({
        where: { id: member.decisionId },
      })
    ).toMatchObject({ moderator_id: null, subject_user_id: member.otherId })
    expect(
      await prisma.communityPostSponsorship.findUniqueOrThrow({
        where: { id: member.sponsorshipId },
      })
    ).toMatchObject({
      created_by_id: null,
      ended_by_id: null,
      end_reason: 'campaign_ended',
    })
    expect(
      await prisma.billingEvent.findUniqueOrThrow({ where: { id: member.receiptId } })
    ).toMatchObject({ user_id: null, forward_due: false })
    expect(await prisma.lookbookPost.count({ where: { id: member.otherPostId } })).toBe(1)

    expect(h.bucket.keysOf(member.userId)).toEqual([])
    expect(h.communityStorage.objects.has(member.postPhoto)).toBe(false)
    expect(await snapshotOf(bystander)).toEqual(before)
  })

  it('[8.17-INT-11] keeps a shared row for the second member it names', async () => {
    const member = await seed('batched')
    await accept(member)
    await finish()
    const shared = await prisma.eventEnvelope.findUniqueOrThrow({
      where: { id: member.sharedEventId },
    })
    expect(shared.payload).toEqual({ members: [member.otherId], second: member.otherId })
    expect(await prisma.eventEnvelope.count({ where: { id: member.ownEventId } })).toBe(0)

    // The member's own rows about two people: without their owner and what is about them, and
    // with everything that is about the other person.
    const own = async (id: string) => {
      const { user_id, payload } = await prisma.eventEnvelope.findUniqueOrThrow({
        where: { id },
      })
      return { user_id, payload }
    }
    const consent = { consentLevel: 'full', grantedAt: REQUESTED_AT.toISOString() }
    const emailOf = async (id: string) =>
      (await prisma.user.findUniqueOrThrow({ where: { id } })).email
    expect(await own(member.ownAsGuardianId)).toEqual({
      user_id: null,
      payload: {
        ...consent,
        teenId: member.teenId,
        teenEmail: await emailOf(member.teenId),
        recipientRole: 'guardian',
      },
    })
    expect(await own(member.ownAsTeenId)).toEqual({
      user_id: null,
      payload: {
        ...consent,
        guardianId: member.guardianId,
        guardianEmail: await emailOf(member.guardianId),
        recipientRole: 'teen',
      },
    })
    // An event without a known shape keeps the other id and the numbers, and no text.
    const telemetry = await prisma.telemetryEvent.findUniqueOrThrow({
      where: { id: member.ownSharedTelemetryId },
    })
    expect(telemetry.user_id).toBeNull()
    expect(telemetry.properties).toEqual({ second: member.otherId, count: 2 })
  })

  it('[8.17-INT-12] keeps the teen of a deleted guardian and the guardian of a deleted teen', async () => {
    const member = await seed('linked')
    await accept(member)
    await finish()
    expect(
      await prisma.user.count({
        where: { id: { in: [member.teenId, member.guardianId] } },
      })
    ).toBe(2)
    expect(
      await prisma.guardianConsent.count({
        where: { OR: [{ teen_id: member.teenId }, { guardian_id: member.guardianId }] },
      })
    ).toBe(0)
    expect(
      await prisma.guardianInvitation.count({ where: { teen_id: member.teenId } })
    ).toBe(0)
  })

  it('[8.17-INT-13] erases both billing processors and repeats after a partial failure', async () => {
    const member = await seed('paying')
    await accept(member)
    h.stripe.failNextCall()
    expect(await h.processor.run(REQUESTED_AT)).toMatchObject({ failed: 1 })
    expect(
      await prisma.billingCustomer.count({ where: { user_id: member.userId } })
    ).toBe(1)

    await h.processor.run(after(1))
    expect(h.stripe.deletedCustomerIds).toEqual([member.stripeCustomerId])
    expect(
      await prisma.billingCustomer.count({ where: { user_id: member.userId } })
    ).toBe(0)
    expect(
      await prisma.premiumEntitlement.count({ where: { user_id: member.userId } })
    ).toBe(0)
  })

  it('[8.17-INT-14] waits for late uploads and removes one that lands after the rows are gone', async () => {
    const member = await seed('uploading')
    const reference = await accept(member)
    await h.processor.run(REQUESTED_AT)
    await h.sweepCommunity(after(70.5))
    await h.sweepCommunity(after(70.8))

    // The community sweep is done, but a signed upload URL is still good for two hours.
    expect(await h.processor.run(after(2))).toMatchObject({ waiting: 1 })
    expect((await requestOf(reference)).step).toBe('storage')

    h.bucket.objects.add(member.keys.unfinished)
    expect(await h.processor.run(SETTLED)).toMatchObject({ waiting: 1 })
    expect(h.bucket.keysOf(member.userId)).toEqual([])
    expect(await h.processor.run(after(72))).toMatchObject({ completed: 1 })
  })

  it('[8.17-INT-15] never deletes the User row before the community sweep completes', async () => {
    const member = await seed('unswept')
    const reference = await accept(member)
    await h.processor.run(REQUESTED_AT)
    expect(await h.processor.run(after(100))).toMatchObject({ waiting: 1, completed: 0 })
    expect((await requestOf(reference)).step).toBe('storage')
    expect(await prisma.user.count({ where: { id: member.userId } })).toBe(1)
  })
})

describe('a crash between steps', () => {
  /** Stops the worker once, right after `step` did its work and before the advance is saved. */
  function crashingAfter(step: string) {
    let crashed = false
    const crashing = prisma.$extends({
      query: {
        accountDeletionRequest: {
          updateMany({ args, query }) {
            if (!crashed && args.where?.step === step) {
              crashed = true
              return Promise.reject(new Error('process stopped'))
            }
            return query(args)
          },
        },
      },
    }) as unknown as PrismaClient
    return new AccountDeletionProcessor({ ...h.deps, prisma: crashing })
  }

  // The account step advances inside its own transaction; INT-17 covers it.
  it.each(DELETION_STEPS.slice(0, 4))(
    '[8.17-INT-16] after %s: the next run finishes and touches nobody else',
    async (step) => {
      const [member, bystander] = [await seed('crash'), await seed('safe')]
      const before = await snapshotOf(bystander)
      if (step === 'identity')
        h.authAdmin.deleteUser.mockRejectedValueOnce(new Error('auth is down'))
      const reference = await accept(member)

      const crashing = crashingAfter(step)
      if (step === 'storage') {
        await h.processor.run(REQUESTED_AT)
        await h.sweepCommunity(after(70.5))
        await h.sweepCommunity(after(70.8))
        await crashing.run(after(71))
      } else await crashing.run(REQUESTED_AT)
      expect((await requestOf(reference)).step).toBe(step)

      await h.processor.run(after(72))
      await h.sweepCommunity(after(72.1))
      await h.sweepCommunity(after(72.4))
      await h.processor.run(after(73))
      expect((await requestOf(reference)).state).toBe('complete')
      expect(await prisma.user.count({ where: { id: member.userId } })).toBe(0)
      expect(h.bucket.keysOf(member.userId)).toEqual([])
      expect(await snapshotOf(bystander)).toEqual(before)
    }
  )

  it('[8.17-INT-17] rolls the whole last transaction back when the User delete fails', async () => {
    const member = await seed('blocked')
    const reference = await accept(member)
    await h.processor.run(REQUESTED_AT)
    await h.sweepCommunity(after(70.5))
    await h.sweepCommunity(after(70.8))
    await prisma.$executeRawUnsafe(
      "CREATE FUNCTION test_refuse_user() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'stopped'; END $$"
    )
    await prisma.$executeRawUnsafe(
      'CREATE TRIGGER test_refuse_user BEFORE DELETE ON "User" FOR EACH ROW EXECUTE FUNCTION test_refuse_user()'
    )
    try {
      expect(await h.processor.run(SETTLED)).toMatchObject({ failed: 1 })
    } finally {
      await prisma.$executeRawUnsafe('DROP TRIGGER test_refuse_user ON "User"')
      await prisma.$executeRawUnsafe('DROP FUNCTION test_refuse_user()')
    }
    expect(await requestOf(reference)).toMatchObject({
      step: 'account',
      state: 'in_progress',
      user_id: member.userId,
      completed_at: null,
    })
    expect(await h.processor.run(after(72))).toMatchObject({ completed: 1 })
  })
})

describe('a garment under legal hold (criterion 11)', () => {
  it('[8.17-INT-20] keeps the garment, its photo and the bare User row, then finishes on release', async () => {
    const member = await seed('held')
    await prisma.garmentItem.update({
      where: { id: member.garmentId },
      data: { retention_status: 'legal_hold' },
    })
    const reference = await accept(member)
    expect(await finish()).toMatchObject({ held: 1, completed: 0 })

    expect(await requestOf(reference)).toMatchObject({
      state: 'held',
      completed_at: null,
    })
    const naming = await columnsNaming(
      prisma,
      await userReferences(prisma),
      member.userId
    )
    expect(naming).toEqual([
      'AccountDeletionRequest.user_id',
      'GarmentItem.user_id',
      'ModerationErasureRequest.member_id',
    ])
    expect(
      await prisma.garmentItem.findMany({ where: { user_id: member.userId } })
    ).toEqual([
      expect.objectContaining({ id: member.garmentId, object_path: member.keys.garment }),
    ])
    expect(h.bucket.keysOf(member.userId)).toEqual([member.keys.garment])

    // A held request is not overdue, however long the hold lasts.
    expect(await h.processor.run(after(10 * 24))).toMatchObject({ held: 1, overdue: 0 })

    await prisma.garmentItem.update({
      where: { id: member.garmentId },
      data: { retention_status: 'active' },
    })
    await h.retention.purgeExpiredAndDeletedGarments()
    expect(await h.processor.run(after(10 * 24 + 1))).toMatchObject({ completed: 1 })
    expect(await prisma.user.count({ where: { id: member.userId } })).toBe(0)
    expect(h.bucket.keysOf(member.userId)).toEqual([])
  })
})

describe('a hold released once storage was settled (criteria 10 and 11)', () => {
  it.each(['before the worker starts again', 'while the worker finishes'] as const)(
    '[8.17-INT-24] keeps the account while the photo is still owed: %s',
    async (moment) => {
      const member = await seed('released')
      await prisma.garmentItem.update({
        where: { id: member.garmentId },
        data: { retention_status: 'legal_hold' },
      })
      const reference = await accept(member)
      await h.processor.run(REQUESTED_AT)
      await h.sweepCommunity(after(70.5))
      await h.sweepCommunity(after(70.8))
      const release = async () => {
        await prisma.garmentItem.update({
          where: { id: member.garmentId },
          data: { retention_status: 'active' },
        })
        h.bucket.brokenFor = member.userId
        await h.retention.purgeExpiredAndDeletedGarments()
      }
      // The account step is saved, and then the worker stops or the release overtakes it.
      const client = prisma.$extends({
        query: {
          accountDeletionRequest: {
            async updateMany({ args, query }) {
              const saved = await query(args)
              if (args.data.step !== 'account') return saved
              await release()
              if (moment === 'before the worker starts again')
                throw new Error('process stopped')
              return saved
            },
          },
        },
      }) as unknown as PrismaClient
      await new AccountDeletionProcessor({ ...h.deps, prisma: client }).run(SETTLED)
      await h.processor.run(after(72))

      expect(h.bucket.keysOf(member.userId)).toEqual([member.keys.garment])
      expect(await requestOf(reference)).toMatchObject({
        user_id: member.userId,
        completed_at: null,
      })
      expect(
        await prisma.wardrobeObjectDeletion.count({
          where: { object_path: member.keys.garment },
        })
      ).toBe(1)

      h.bucket.brokenFor = undefined
      await h.retention.drainDeletions(new Date(Date.now() + 30 * 24 * HOUR_MS))
      await h.processor.run(after(100))
      expect(await requestOf(reference)).toMatchObject({ state: 'complete' })
      expect(h.bucket.keysOf(member.userId)).toEqual([])
    }
  )

  it('[8.17-INT-25] gives the last transaction a minute, like the one that deletes the rows', async () => {
    const member = await seed('large')
    await accept(member)
    const timeouts: (number | undefined)[] = []
    const client = new Proxy(prisma, {
      get(target, name) {
        const value: unknown = Reflect.get(target, name, target)
        if (name !== '$transaction') return value
        return (work: never, options?: { timeout?: number }) => {
          timeouts.push(options?.timeout)
          return target.$transaction(work, options)
        }
      },
    })
    await finish(new AccountDeletionProcessor({ ...h.deps, prisma: client }))
    expect(await prisma.user.count({ where: { id: member.userId } })).toBe(0)
    expect(timeouts.at(-1)).toBe(60_000)
  })
})

describe('retries (criterion 13)', () => {
  it('[8.17-INT-26] counts a photo that cannot be removed as a failure, and reports it as stuck', async () => {
    const [stuck, fine] = [await seed('unremovable'), await seed('removable')]
    const [stuckReference, fineReference] = [await accept(stuck), await accept(fine)]
    h.bucket.brokenFor = stuck.userId
    logged.length = 0
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      const { next_attempt_at } = await requestOf(stuckReference)
      expect(await h.processor.run(next_attempt_at)).toMatchObject({ failed: 1 })
      expect(await requestOf(stuckReference)).toMatchObject({
        step: 'storage',
        attempts: attempt,
        last_error_class: 'ObjectRemovalFailedError',
      })
    }
    expect(logged.filter((line) => line.includes('account_deletion_stuck'))).toHaveLength(
      1
    )
    expect(await requestOf(fineReference)).toMatchObject({
      attempts: 0,
      last_error_class: null,
    })

    h.bucket.brokenFor = undefined
    await h.retention.drainDeletions(new Date(Date.now() + 30 * 24 * HOUR_MS))
    await h.processor.run(after(48))
    expect(await requestOf(stuckReference)).toMatchObject({
      attempts: 0,
      last_error_class: null,
    })
  })

  it('[8.17-INT-27] stops taking requests when its time is up and starts with the rest next time', async () => {
    const references = [await accept(await seed('one')), await accept(await seed('two'))]
    let clock = 0
    const processor = new AccountDeletionProcessor({
      ...h.deps,
      clock: () => clock,
      billing: {
        eraseProcessorData: () => {
          clock += 60 * 60_000
          return Promise.resolve()
        },
      },
    })
    const steps = async () =>
      Promise.all(references.map(async (reference) => (await requestOf(reference)).step))
    // The first one keeps the step it reached; the other has not started.
    await processor.run(after(0.5))
    expect((await steps()).sort()).toEqual(['billing', 'content'])
    // The one that was left goes ahead of the first, although both are due.
    await processor.run(after(1))
    expect(await steps()).toEqual(['content', 'content'])
    await processor.run(after(2))
    expect(await steps()).toEqual(['storage', 'storage'])
  })

  it('[8.17-INT-28] removes what a cut-short listing found and settles only after a whole one', async () => {
    const member = await seed('many-photos')
    const extra = Array.from({ length: 5 }, () =>
      buildGarmentObjectPath(member.userId, randomUUID(), 'png')
    )
    const reference = await accept(member)
    await h.processor.run(REQUESTED_AT)
    await h.sweepCommunity(after(70.5))
    await h.sweepCommunity(after(70.8))
    for (const key of extra) h.bucket.objects.add(key)
    h.bucket.listLimit = 2
    const left: number[] = []
    for (let run = 0; run < 4; run += 1) {
      await h.processor.run(after(71 + run))
      left.push(h.bucket.keysOf(member.userId).length)
      expect((await requestOf(reference)).completed_at === null).toBe(run < 3)
    }
    expect(left).toEqual([3, 1, 0, 0])
  })

  it('[8.17-INT-29] reads the shared rows a page at a time and goes on from the saved page', async () => {
    const [member, other] = [await seed('grown'), await seed('grown-other')]
    const old = (minutes: number) => new Date(Date.UTC(2026, 0, 1, 0, minutes))
    await prisma.eventEnvelope.createMany({
      data: Array.from({ length: 25 }, (_, index) => ({
        id: `${member.userId}-row-${String(index).padStart(2, '0')}`,
        channel: 'batch',
        // Several rows share a time, so the id has to break the tie.
        created_at: old(Math.floor(index / 4)),
        payload: { members: index % 6 === 0 ? [member.userId, other.userId] : ['none'] },
      })),
    })
    const naming = async () =>
      (
        await prisma.$queryRaw<{ id: string }[]>`
          SELECT id FROM "EventEnvelope"
           WHERE id LIKE ${`${member.userId}-row-%`}
             AND payload::text LIKE ${`%${member.userId}%`} ORDER BY id`
      ).length
    const reference = await accept(member)

    // The worker stops right after the second page has been saved.
    let pages = 0
    const stopping = prisma.$extends({
      query: {
        accountDeletionRequest: {
          async update({ args, query }) {
            if (args.data.mention_scan && ++pages === 3)
              throw new Error('process stopped')
            return query(args)
          },
        },
      },
    }) as unknown as PrismaClient
    const scanning = { ...h.deps, scanPageSize: 10 }
    await new AccountDeletionProcessor({ ...scanning, prisma: stopping }).run(
      REQUESTED_AT
    )
    // Rows 0, 6, 12 and 18 are on the two saved pages; the third page was rolled back.
    expect(await naming()).toBe(1)
    const saved = (await requestOf(reference)).mention_scan
    expect(saved).toEqual({
      EventEnvelope: { at: old(4).toISOString(), id: `${member.userId}-row-19` },
    })

    const reads: string[] = []
    const reader = new PrismaClient({
      datasources: { db: { url: database.url } },
      log: [{ emit: 'event', level: 'query' }],
    })
    reader.$on('query', ({ query, params }) => {
      if (
        query.includes('ORDER BY "created_at", id LIMIT') &&
        query.includes('EventEnvelope')
      )
        reads.push(params)
    })
    try {
      await new AccountDeletionProcessor({ ...scanning, prisma: reader }).run(after(1))
    } finally {
      await reader.$disconnect()
    }
    expect(reads[0]).toContain(`${member.userId}-row-19`)
    expect(await naming()).toBe(0)
    expect(
      await prisma.eventEnvelope.findUniqueOrThrow({
        where: { id: `${member.userId}-row-00` },
      })
    ).toMatchObject({ payload: { members: [other.userId] } })
    expect(
      await prisma.eventEnvelope.count({
        where: { id: { startsWith: `${member.userId}-row-` } },
      })
    ).toBe(25)
    await h.sweepCommunity(after(70.5))
    await h.sweepCommunity(after(70.8))
    // A row written after the scan is read by the last transaction.
    const late = await prisma.eventEnvelope.create({
      data: { channel: 'batch', payload: { members: [member.userId, other.userId] } },
    })
    expect(await h.processor.run(SETTLED)).toMatchObject({ completed: 1 })
    expect(
      await prisma.eventEnvelope.findUniqueOrThrow({ where: { id: late.id } })
    ).toMatchObject({ payload: { members: [other.userId] } })
  })

  it('[8.17-INT-21] backs off a failing request, records why, and still finishes another', async () => {
    const [stuck, fine] = [await seed('stuck'), await seed('fine')]
    const stuckReference = await accept(stuck)
    const fineReference = await accept(fine)
    const { billing } = h.deps
    const processor = new AccountDeletionProcessor({
      ...h.deps,
      billing: {
        eraseProcessorData: (db, userId) =>
          userId === stuck.userId
            ? Promise.reject(new TypeError('no answer'))
            : billing.eraseProcessorData(db, userId),
      },
    })

    expect(await processor.run(REQUESTED_AT)).toMatchObject({ failed: 1, waiting: 1 })
    expect(await requestOf(stuckReference)).toMatchObject({
      step: 'billing',
      attempts: 1,
      last_error_class: 'TypeError',
      next_attempt_at: after(0.25),
    })
    expect((await requestOf(fineReference)).step).toBe('storage')

    // Not due yet, so the next run leaves it alone.
    expect(await processor.run(after(0.1))).toMatchObject({ failed: 0 })
    await processor.run(after(0.25))
    expect(await requestOf(stuckReference)).toMatchObject({
      attempts: 2,
      next_attempt_at: after(0.75),
    })
    expect(await processor.run(after(8 * 24))).toMatchObject({ overdue: 2 })
  })

  it('[8.17-INT-22] keeps the outbox obligation when storage is down and finishes later', async () => {
    const member = await seed('storage-down')
    await accept(member)
    h.bucket.failures = 100
    await h.processor.run(REQUESTED_AT)
    expect(
      await prisma.silhouetteProfile.count({ where: { user_id: member.userId } })
    ).toBe(0)
    expect(
      (
        await prisma.wardrobeObjectDeletion.findMany({
          where: { object_path: { startsWith: `wardrobe/${member.userId}/` } },
        })
      ).map((row) => row.object_path)
    ).toEqual(
      expect.arrayContaining([
        member.keys.myForm,
        member.keys.selfie,
        member.keys.garment,
      ])
    )

    h.bucket.failures = 0
    await h.sweepCommunity(after(70.5))
    await h.sweepCommunity(after(70.8))
    await h.retention.drainDeletions(new Date(Date.now() + 30 * 24 * HOUR_MS))
    expect(await h.processor.run(SETTLED)).toMatchObject({ failed: 0 })
    expect(await h.processor.run(after(72))).toMatchObject({ failed: 0 })
    expect(await prisma.user.count({ where: { id: member.userId } })).toBe(0)
  })
})

describe('a token that outlives its account (criterion 7)', () => {
  it('[8.17-INT-30] refuses the identity for a day after completion and then forgets it', async () => {
    const member = await seed('outlived')
    await accept(member)
    expect(await finish()).toMatchObject({ completed: 1 })
    const revoked = () =>
      prisma.revokedAuthIdentity.findUnique({
        where: { auth_user_id: member.authUserId },
      })
    expect(await revoked()).toEqual({
      auth_user_id: member.authUserId,
      expires_at: after(71 + 24),
    })
    await h.processor.run(after(71 + 23.9))
    expect(await revoked()).not.toBeNull()
    await h.processor.run(after(71 + 24))
    expect(await revoked()).toBeNull()
  })
})

describe('signing up again (criterion 14)', () => {
  it('[8.17-INT-23] gives the same address a new account the deletion never touches', async () => {
    const member = await seed('returning')
    await accept(member)
    const next = await prisma.user.create({
      data: { email: member.address, auth_user_id: randomUUID() },
    })
    await finish()
    expect(await prisma.user.findUnique({ where: { id: next.id } })).toMatchObject({
      email: member.address,
      auth_user_id: next.auth_user_id,
    })
    await withPrivacyGuards(prisma, { members: [next.id] }, (tx) =>
      tx.user.delete({ where: { id: next.id } })
    )
  })
})
