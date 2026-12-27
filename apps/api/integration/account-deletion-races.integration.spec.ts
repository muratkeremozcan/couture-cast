// Learning path Step 129: Delete my account.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-129-delete-my-account
// Story 8.17 test owner: account deletion against work that is in flight, on real Postgres. Every
// ordering is forced: one side stops at a named write until the other side has finished or is
// waiting for a lock.
import { randomUUID } from 'node:crypto'
import { PrismaClient } from '@prisma/client'
import Stripe from 'stripe'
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
import { AccountDeletionService } from '../src/modules/account-deletion/account-deletion.service.js'
import { AuthService } from '../src/modules/auth/auth.service.js'
import type { GuardianConsentStateService } from '../src/modules/auth/guardian-consent-state.service.js'
import type { UserSessionService } from '../src/modules/auth/user-session.service.js'
import { birthdateForAge } from '../src/testing/birthdate.js'
import { buildSilhouetteObjectPath } from '@couture/utils'
import { SilhouettePhotoProcessor } from '../src/modules/wardrobe/silhouette-photo.processor.js'
import { withMemberBillingLock } from '../src/modules/commerce/member-billing.js'
import { BillingReconciliationService } from '../src/modules/commerce/billing-reconciliation.service.js'
import {
  BillingWebhookService,
  buildTestOnlyStripeWebhookSecret,
} from '../src/modules/commerce/billing-webhook.service.js'
import { StripeBillingService } from '../src/modules/commerce/stripe-billing.service.js'
import { SubscriptionService } from '../src/modules/commerce/subscription.service.js'
import { GuardianService } from '../src/modules/guardian/guardian.service.js'
import {
  deletionHarness,
  HOUR_MS,
  seedWholeMember,
  sessionToken,
  type DeletionHarness,
  type SeededMember,
} from './helpers/account-deletion-seed.js'
import { useGuardianConsentPolicy } from './helpers/guardian-consent-policy.js'
import { isolatedCommunityDatabase } from './helpers/isolated-community-database.js'
import { scanForIdentity } from './helpers/moderation-history-seed.js'

vi.setConfig({ testTimeout: 120_000 })

const database = isolatedCommunityDatabase()
const prisma = new PrismaClient({ datasources: { db: { url: database.url } } })
const REQUESTED_AT = new Date('2026-12-26T12:00:00.000Z')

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
  await prisma.accountDeletionRequest.deleteMany()
})
useGuardianConsentPolicy('required_13_15')

const seed = (label: string) => seedWholeMember(prisma, h, label, REQUESTED_AT)
const requestOf = (reference: string) =>
  prisma.accountDeletionRequest.findUniqueOrThrow({ where: { reference } })
const accept = async (member: SeededMember) => {
  const reference = randomUUID()
  await h.service.requestDeletion(member.token, reference, REQUESTED_AT)
  return reference
}

const createPendingTeen = () =>
  prisma.user.create({
    data: {
      email: `teen-${randomUUID()}@synthetic.test`,
      profile: {
        create: {
          birthdate: birthdateForAge(14),
          preferences: {
            compliance: {
              accountStatus: 'pending_guardian_consent',
              guardianConsentRequired: true,
            },
          },
        },
      },
    },
  })

/** Whether any queued mail still holds the address. */
const mailNames = async (address: string) =>
  (await scanForIdentity(prisma, [address])).includes('EventEnvelope.payload')

/** A stop: `reached` resolves when the code gets there, and it goes on after `release`. */
function stop() {
  let arrive: () => void = () => undefined
  let release: () => void = () => undefined
  const reached = new Promise<void>((resolve) => (arrive = resolve))
  const released = new Promise<void>((resolve) => (release = resolve))
  return {
    reached,
    release: () => release(),
    here: async () => {
      arrive()
      await released
    },
  }
}

/** Resolves once `work` has settled or some session of this database waits for a lock. */
async function settledOrBlocked(work: Promise<unknown>) {
  let settled = false
  void work.catch(() => undefined).finally(() => (settled = true))
  await vi.waitFor(
    async () => {
      const [row] = await prisma.$queryRaw<{ waiting: number }[]>`
        SELECT count(*)::int AS waiting FROM pg_stat_activity
         WHERE datname = current_database() AND wait_event_type = 'Lock'`
      expect(settled || (row?.waiting ?? 0) > 0).toBe(true)
    },
    { timeout: 20_000, interval: 25 }
  )
}

/** A client that stops right before it writes a `User` row, inside the caller's transaction. */
function stoppingBeforeUserUpdate(at: ReturnType<typeof stop>) {
  return prisma.$extends({
    query: {
      user: {
        async updateMany({ args, query }) {
          await at.here()
          return query(args)
        },
      },
    },
  }) as unknown as PrismaClient
}

const guardianService = (client: PrismaClient) =>
  new GuardianService(
    { capture: vi.fn() } as never,
    client,
    {
      markTeenAccessRevoked: vi.fn(),
      markTeenAccessGranted: vi.fn(),
    } as unknown as GuardianConsentStateService,
    { invalidateUserSessions: vi.fn() } as unknown as UserSessionService,
    undefined,
    h.authAdmin as never
  )

/** A client that stops right after it has written an event, inside the caller's transaction. */
function stoppingAfterEvent(at: ReturnType<typeof stop>) {
  return prisma.$extends({
    query: {
      eventEnvelope: {
        async create({ args, query }) {
          const row = await query(args)
          await at.here()
          return row
        },
      },
    },
  }) as unknown as PrismaClient
}

describe('proof and account are the same person (criteria 3 and 6)', () => {
  it('[8.17-INT-40] never selects a row whose address only matches as a pattern', async () => {
    const run = randomUUID().slice(0, 8)
    const victim = await prisma.user.create({
      data: { email: `maryXann-${run}@synthetic.test` },
    })
    const token = sessionToken(REQUESTED_AT)
    h.sessions.set(token, { id: randomUUID(), email: `mary_ann-${run}@synthetic.test` })

    await expect(
      h.service.requestDeletion(token, randomUUID(), REQUESTED_AT)
    ).rejects.toMatchObject({ status: 401 })
    await expect(h.service.getNotice(token)).rejects.toMatchObject({ status: 401 })
    expect(await prisma.user.findUniqueOrThrow({ where: { id: victim.id } })).toEqual(
      victim
    )
    expect(await prisma.accountDeletionRequest.count()).toBe(0)
  })

  it.each([
    ['another identity takes the row', () => ({ auth_user_id: randomUUID() })],
    [
      'the row gets another address',
      () => ({ email: `moved-${randomUUID()}@synthetic.test` }),
    ],
  ])('[8.17-INT-41] refuses when %s before the acceptance', async (_label, change) => {
    const member = await seed('rebound')
    await prisma.user.update({
      where: { id: member.userId },
      data: { auth_user_id: null },
    })
    const service = new AccountDeletionService(
      prisma,
      {
        resolveDeletionIdentity: async (token) => {
          const caller = await h.identities.resolveDeletionIdentity(token)
          await prisma.user.update({ where: { id: member.userId }, data: change() })
          return caller
        },
      },
      h.community,
      h.entitlements,
      h.authAdmin
    )
    await expect(
      service.requestDeletion(member.token, randomUUID(), REQUESTED_AT)
    ).rejects.toMatchObject({ status: 401 })
    expect(await prisma.accountDeletionRequest.count()).toBe(0)
    expect(
      await prisma.lookbookPost.findUniqueOrThrow({ where: { id: member.postId } })
    ).toMatchObject({ erasure_requested_at: null })
    expect(h.deletedIdentities).toEqual([])
  })

  it('[8.17-INT-56] refuses a session whose metadata names an account that is not bound to it', async () => {
    const [member, staff] = [await seed('named'), randomUUID()]
    const token = sessionToken(REQUESTED_AT)
    const name = (email: string) =>
      h.sessions.set(token, { id: staff, email, staffId: member.userId })
    const refused = async () => {
      await expect(
        h.service.requestDeletion(token, randomUUID(), REQUESTED_AT)
      ).rejects.toMatchObject({ status: 401 })
      expect(await prisma.accountDeletionRequest.count()).toBe(0)
    }
    name(member.address)
    await refused()

    await prisma.user.update({
      where: { id: member.userId },
      data: { auth_user_id: null },
    })
    name('someone-else@synthetic.test')
    await refused()

    name(member.address)
    const { reference } = await h.service.requestDeletion(
      token,
      randomUUID(),
      REQUESTED_AT
    )
    expect(await requestOf(reference)).toMatchObject({
      user_id: member.userId,
      auth_user_id: staff,
    })
  })

  it('[8.17-INT-42] writes nothing for the notice or a refused code, then deletes an unbound account', async () => {
    const member = await seed('unbound')
    await prisma.user.update({
      where: { id: member.userId },
      data: { auth_user_id: null },
    })
    const before = await prisma.user.findUniqueOrThrow({ where: { id: member.userId } })
    const stale = sessionToken(new Date(REQUESTED_AT.getTime() - 11 * 60_000))
    h.sessions.set(stale, { id: member.authUserId, email: member.address })

    await expect(h.service.getNotice(stale)).resolves.toBeDefined()
    await expect(
      h.service.requestDeletion(stale, randomUUID(), REQUESTED_AT)
    ).rejects.toMatchObject({ status: 403 })
    expect(await prisma.user.findUniqueOrThrow({ where: { id: member.userId } })).toEqual(
      before
    )
    expect(h.authAdmin.replacePassword).not.toHaveBeenCalled()
    expect(h.authAdmin.signOutOtherSessions).not.toHaveBeenCalled()

    const reference = await accept(member)
    expect(await requestOf(reference)).toMatchObject({
      user_id: member.userId,
      auth_user_id: member.authUserId,
    })
  })
})

/** A client whose pool is one connection, so a read outside the open transaction cannot run. */
async function onOneConnection<T>(work: (client: PrismaClient) => Promise<T>) {
  const url = new URL(database.url)
  url.searchParams.set('connection_limit', '1')
  url.searchParams.set('pool_timeout', '3')
  const client = new PrismaClient({ datasources: { db: { url: url.toString() } } })
  try {
    return await work(client)
  } finally {
    await client.$disconnect()
  }
}

const authService = (client: PrismaClient, identities = h.identities) =>
  new AuthService(
    { capture: vi.fn() } as never,
    client,
    { captureEvent: () => Promise.resolve() } as never,
    identities,
    h.authAdmin as never
  )

describe('a signup checks the identity for a deletion (criterion 7)', () => {
  it('[8.17-INT-59] on the connection its own transaction holds', async () => {
    const token = sessionToken(REQUESTED_AT)
    const [id, email] = [randomUUID(), `new-${randomUUID()}@synthetic.test`]
    h.sessions.set(token, { id, email })
    await onOneConnection((client) =>
      authService(client, deletionHarness(client).identities).signUpFederated(token, {
        birthdate: '1990-05-05',
      })
    )
    expect(await prisma.user.count({ where: { email, auth_user_id: id } })).toBe(1)
  })
})

describe('one lock order for an address and its row (criterion 6)', () => {
  /** Two flows that hold the address lock and then write the unbound row of that address. */
  const flows = {
    'a signup': (member: SeededMember, client: PrismaClient) =>
      authService(client).signUpFederated(member.token, { birthdate: '1990-05-05' }),
    'an accepted guardian invitation': async (
      member: SeededMember,
      client: PrismaClient
    ) => {
      const teen = await createPendingTeen()
      const { invitationLink } = await guardianService(prisma).inviteGuardian(
        teen.id,
        member.address
      )
      const invitation = new URL(invitationLink).searchParams.get('token') ?? ''
      return guardianService(client).acceptInvitation(invitation, {
        identity: {
          authUserId: member.authUserId,
          email: member.address,
          appMetadata: {},
        },
        accessToken: member.token,
      })
    },
  }

  it.each(Object.keys(flows) as (keyof typeof flows)[])(
    '[8.17-INT-55] waits for %s without holding the row it is about to write',
    async (flow) => {
      const member = await seed('ordered')
      await prisma.user.update({
        where: { id: member.userId },
        data: { auth_user_id: null },
      })
      await prisma.userProfile.delete({ where: { user_id: member.userId } })
      const at = stop()
      const work = flows[flow](member, stoppingBeforeUserUpdate(at))
      await Promise.race([at.reached, work.then(() => expect.unreachable())])
      const deletion = accept(member)
      await settledOrBlocked(deletion)

      try {
        // The row is free while the deletion waits, so the other side can finish.
        await expect(
          prisma.$queryRaw`SELECT 1 FROM "User" WHERE id = ${member.userId} FOR UPDATE NOWAIT`
        ).resolves.toHaveLength(1)
      } finally {
        at.release()
      }
      await work
      expect(await requestOf(await deletion)).toMatchObject({ user_id: member.userId })
    }
  )
})

describe('while Supabase Auth is down (criterion 7)', () => {
  it('[8.17-INT-43] answers 401 to an accepted deletion and 503 to everyone else', async () => {
    const [member, other] = [await seed('outage'), await seed('unaffected')]
    h.authAdmin.deleteUser.mockRejectedValue(new Error('auth is down'))
    await accept(member)
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response(null, { status: 503 })))
    )

    const reads = [
      (token: string) => h.identities.resolveIdentity(token),
      (token: string) => h.identities.readVerifiedSupabaseIdentity(token),
      (token: string) => h.identities.resolveDeletionIdentity(token),
    ]
    const withSubject = (id: string) => sessionToken(REQUESTED_AT, 'otp', id)
    for (const read of reads) {
      await expect(read(withSubject(member.authUserId))).rejects.toMatchObject({
        status: 401,
      })
      await expect(read(withSubject(other.authUserId))).rejects.toMatchObject({
        status: 503,
      })
    }
  })
})

describe("other people's mail (criterion 12)", () => {
  it('[8.17-INT-44] sweeps an invitation that was being written while the deletion was accepted', async () => {
    const member = await seed('late-invite')
    const teen = await createPendingTeen()
    const at = stop()
    const invite = guardianService(stoppingAfterEvent(at)).inviteGuardian(
      teen.id,
      member.address
    )
    await at.reached
    const deletion = accept(member)
    await settledOrBlocked(deletion)
    at.release()
    await Promise.all([invite, deletion])

    expect(await mailNames(member.address)).toBe(false)
    // A later invitation is a new one, to an address no account holds.
    await guardianService(prisma).inviteGuardian(teen.id, member.address)
    expect(await prisma.guardianInvitation.count({ where: { teen_id: teen.id } })).toBe(1)
  })

  it('[8.17-INT-45] sweeps the notice of a consent that was being revoked meanwhile', async () => {
    const member = await seed('late-revoke')
    const at = stop()
    const revoke = guardianService(stoppingAfterEvent(at)).revokeConsent(
      member.userId,
      member.teenId
    )
    await at.reached
    const deletion = accept(member)
    await settledOrBlocked(deletion)
    at.release()
    await Promise.all([revoke, deletion])
    expect(await mailNames(member.address)).toBe(false)
  })

  it('[8.17-INT-48] writes no photo notice to a guardian who left while the photo was checked', async () => {
    const member = await seed('late-photo')
    const sessionId = randomUUID()
    const profile = await prisma.silhouetteProfile.create({
      data: {
        user_id: member.teenId,
        my_form_object_path: buildSilhouetteObjectPath(member.teenId, sessionId, 'jpg'),
        my_form_upload_session_id: sessionId,
        my_form_mime_type: 'image/jpeg',
        my_form_status: 'processing',
      },
    })
    const at = stop()
    const client = prisma.$extends({
      query: {
        silhouetteProfile: {
          async updateMany({ args, query }) {
            await at.here()
            return query(args)
          },
        },
      },
    }) as unknown as PrismaClient
    const check = new SilhouettePhotoProcessor(
      client,
      { download: () => Promise.resolve(Buffer.from('photo')) } as never,
      { moderate: () => Promise.resolve({ outcome: 'privacy_violation' }) } as never
    ).process(profile.id, sessionId)
    await at.reached
    await accept(member)
    at.release()
    await check
    expect(
      await prisma.silhouetteProfile.findUniqueOrThrow({ where: { id: profile.id } })
    ).toMatchObject({ my_form_failure_reason: 'privacy_violation' })
    expect(await mailNames(member.address)).toBe(false)
  })

  it('[8.17-INT-46] keeps the search through all mail out of the accepting transaction', async () => {
    const member = await seed('grown')
    const client = new PrismaClient({
      datasources: { db: { url: database.url } },
      log: [{ emit: 'event', level: 'query' }],
    })
    const statements: string[] = []
    client.$on('query', ({ query }) => statements.push(query))
    try {
      const harness = deletionHarness(client)
      harness.sessions.set(member.token, { id: member.authUserId, email: member.address })
      vi.stubGlobal('fetch', vi.fn(harness.authServer))
      await harness.service.requestDeletion(member.token, randomUUID(), REQUESTED_AT)
    } finally {
      await client.$disconnect()
    }
    const accepted = statements.findIndex((sql) =>
      sql.includes('INSERT INTO "public"."AccountDeletionRequest"')
    )
    const inside = statements.slice(
      statements.findLastIndex((sql, at) => at < accepted && sql.startsWith('BEGIN')),
      statements.indexOf('COMMIT', accepted)
    )
    const mailReads = inside.filter(
      (sql) => sql.includes('"EventEnvelope"') && sql.trimStart().startsWith('SELECT')
    )
    expect(mailReads).toHaveLength(1)
    expect(mailReads[0]).toMatch(/created_at >=/)
    expect(await mailNames(member.address)).toBe(false)
  })

  it('[8.17-INT-47] still removes mail that was queued after that search', async () => {
    const member = await seed('late-mail')
    const service = new AccountDeletionService(
      prisma,
      h.identities,
      {
        requestAccountContentErasure: async (...args) => {
          await prisma.eventEnvelope.create({
            data: {
              channel: 'email.guardian-silhouette-flag',
              user_id: member.teenId,
              payload: { to: member.address, kept: 'kept' },
            },
          })
          return h.community.requestAccountContentErasure(...args)
        },
      },
      h.entitlements,
      h.authAdmin
    )
    await service.requestDeletion(member.token, randomUUID(), REQUESTED_AT)
    expect(await mailNames(member.address)).toBe(false)
  })
})

describe('billing work in flight (criterion 5)', () => {
  /** Each way the API and the workers reach a processor for one member. */
  function billing(member: SeededMember, client = prisma) {
    const { entitlements } = h
    const flags = { getFeatureFlag: () => Promise.resolve(true) } as never
    const telemetry = { captureEvent: () => Promise.resolve() } as never
    const subscriptions = new SubscriptionService(
      entitlements,
      flags,
      telemetry,
      h.revenueCat,
      client
    )
    return {
      'a webhook forward': () =>
        new BillingWebhookService(
          client,
          entitlements,
          subscriptions,
          h.revenueCat
        ).attemptForward(member.receiptId, member.userId, 'sub_late'),
      'the billing sweep': () =>
        new BillingReconciliationService(
          client,
          h.revenueCat,
          entitlements,
          telemetry
        ).sweep(),
      'a refresh': () => subscriptions.refreshSubscription(member.userId),
      'a checkout': () =>
        new StripeBillingService(
          client,
          flags,
          entitlements,
          telemetry,
          h.stripe
        ).createCheckoutSession(member.userId, 'premium_monthly'),
    }
  }
  type Operation = keyof ReturnType<typeof billing>
  const OPERATIONS = [
    'a webhook forward',
    'the billing sweep',
    'a refresh',
    'a checkout',
  ] as const satisfies readonly Operation[]

  async function seedBilling(operation: Operation) {
    const member = await seed('billing')
    const old = new Date(Date.now() - 48 * HOUR_MS)
    // The table is append-only, so the receipt is written again with the age the sweep looks for.
    const receipt = await prisma.billingEvent.delete({ where: { id: member.receiptId } })
    await prisma.billingEvent.create({
      data: { ...receipt, payload: receipt.payload ?? {}, received_at: old },
    })
    await prisma.premiumEntitlement.updateMany({
      where: { user_id: member.userId },
      data: { synced_at: old, status: operation === 'a checkout' ? 'expired' : 'active' },
    })
    if (operation === 'a checkout')
      await prisma.billingCustomer.deleteMany({ where: { user_id: member.userId } })
    return member
  }
  const processorsKnow = (member: SeededMember) =>
    h.revenueCat.subscribers.has(member.userId) ||
    [...h.stripe.customers.values()].includes(member.userId)

  it.each(OPERATIONS)(
    '[8.17-INT-50] erases what %s creates when it reached the processor first',
    async (operation) => {
      const member = await seedBilling(operation)
      const at = stop()
      h.revenueCat.beforeCreate = at.here
      h.stripe.beforeCreate = at.here
      const work = billing(member)[operation]()
      await at.reached
      await accept(member)
      const run = h.processor.run(REQUESTED_AT)
      await settledOrBlocked(run)
      at.release()
      await Promise.allSettled([work, run])
      expect(processorsKnow(member)).toBe(false)
      expect(
        await prisma.billingCustomer.count({ where: { user_id: member.userId } })
      ).toBe(0)
    }
  )

  it.each(OPERATIONS)(
    '[8.17-INT-51] keeps %s away from the processors once they are erased',
    async (operation) => {
      const member = await seedBilling(operation)
      const at = stop()
      // The sweep chose its rows before the deletion; the others already know their member.
      const read = async <A, R>({ args, query }: { args: A; query: (a: A) => R }) => {
        const rows = await query(args)
        await at.here()
        return rows
      }
      const client = prisma.$extends({
        query: {
          billingEvent: { findMany: read },
          premiumEntitlement: { findMany: read },
        },
      }) as unknown as PrismaClient
      const start = billing(member, client)[operation]
      const early = operation === 'the billing sweep' ? start() : undefined
      if (early) await at.reached
      await accept(member)
      await h.processor.run(REQUESTED_AT)
      at.release()
      await Promise.allSettled([early ?? start()])

      expect(processorsKnow(member)).toBe(false)
      expect(
        await prisma.billingCustomer.count({ where: { user_id: member.userId } })
      ).toBe(0)
      expect(
        await prisma.billingEvent.count({
          where: { user_id: member.userId, forward_due: true },
        })
      ).toBe(0)
    }
  )

  it('[8.17-INT-52] still serves another member while one is being erased', async () => {
    const [member, other] = [
      await seedBilling('a refresh'),
      await seedBilling('a refresh'),
    ]
    await accept(member)
    await h.processor.run(REQUESTED_AT)
    await billing(other)['a refresh']()
    expect(processorsKnow(other)).toBe(true)
  })

  it('[8.17-INT-58] stores no subscription id from an event that names the member by customer alone', async () => {
    const [member, other] = [await seed('mapped'), await seed('mapped-other')]
    const secret = buildTestOnlyStripeWebhookSecret()
    vi.stubEnv('STRIPE_WEBHOOK_SECRET', secret)
    const deliver = async (customer: string) => {
      const id = `evt_${randomUUID()}`
      const body = JSON.stringify({
        id,
        object: 'event',
        type: 'customer.subscription.updated',
        created: Math.floor(Date.now() / 1000),
        livemode: false,
        data: { object: { id: `sub_of_${customer}`, object: 'subscription', customer } },
      })
      const signature = new Stripe('sk_test_unused').webhooks.generateTestHeaderString({
        payload: body,
        secret,
      })
      const { entitlements } = h
      const unused = {} as never
      await new BillingWebhookService(
        prisma,
        entitlements,
        new SubscriptionService(entitlements, unused, unused, h.revenueCat, prisma),
        h.revenueCat
      ).handleStripeWebhook({ rawBody: Buffer.from(body), signature })
      const { user_id, payload } = await prisma.billingEvent.findFirstOrThrow({
        where: { external_event_id: id },
      })
      return { user_id, id: (payload as Record<string, unknown>).stripeSubscriptionId }
    }

    await accept(member)
    expect(await deliver(member.stripeCustomerId)).toEqual({ user_id: null, id: null })
    await h.processor.run(REQUESTED_AT)
    expect(await deliver(member.stripeCustomerId)).toEqual({ user_id: null, id: null })
    expect(await deliver(other.stripeCustomerId)).toEqual({
      user_id: other.userId,
      id: `sub_of_${other.stripeCustomerId}`,
    })
  })

  it('[8.17-INT-53] erases both processors on a pool of one connection', async () => {
    const member = await seed('narrow')
    await accept(member)
    await onOneConnection(async (client) => {
      const narrow = deletionHarness(client)
      expect(await narrow.processor.run(REQUESTED_AT)).toMatchObject({ failed: 0 })
      expect(narrow.stripe.deletedCustomerIds).toEqual([member.stripeCustomerId])
    })
  })

  it('[8.17-INT-54] gives up on the lock before it has too little time left for its own call', async () => {
    const member = await seedBilling('a refresh')
    const at = stop()
    h.revenueCat.beforeCreate = at.here
    const first = billing(member)['a refresh']()
    await at.reached
    await expect(
      withMemberBillingLock(prisma, member.userId, () => Promise.resolve(), 50)
    ).rejects.toThrow(/lock timeout/)
    at.release()
    await first
  })

  it.each(['before the erasure', 'after the erasure'] as const)(
    '[8.17-INT-57] deletes a Stripe customer whose mapping was never saved: created %s',
    async (moment) => {
      const [member, other] = [await seed('unmapped'), await seed('unmapped-other')]
      const createLate = () => {
        // Stripe finished the call after the checkout's transaction was gone.
        h.stripe.customers.set('cus_late', member.userId)
        h.stripe.customers.set('cus_other', other.userId)
      }
      await accept(member)
      if (moment === 'before the erasure') createLate()
      await h.processor.run(REQUESTED_AT)
      if (moment === 'after the erasure') createLate()
      await h.sweepCommunity(new Date(REQUESTED_AT.getTime() + 70.5 * HOUR_MS))
      await h.sweepCommunity(new Date(REQUESTED_AT.getTime() + 70.8 * HOUR_MS))
      expect(
        await h.processor.run(new Date(REQUESTED_AT.getTime() + 71 * HOUR_MS))
      ).toMatchObject({ completed: 1 })
      expect([...h.stripe.customers]).toEqual([['cus_other', other.userId]])
    }
  )
})
