// Learning path Step 108: Premium state resilience.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-108-premium-state-resilience
import { listenHttpApp, httpTestUrl } from '../src/testing/loopback-http-app.js'
import 'reflect-metadata'
import { randomUUID } from 'node:crypto'
import { PrismaClient, type Prisma } from '@prisma/client'
import { UnauthorizedException, type INestApplication } from '@nestjs/common'
import { HttpAdapterHost } from '@nestjs/core'
import { Test, type TestingModule } from '@nestjs/testing'
import request from 'supertest'
import Stripe from 'stripe'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiExceptionFilter } from '../src/filters/api-exception.filter.js'
import { RequestAuthGuard } from '../src/modules/auth/security.guards.js'
import type { AuthenticatedRequest } from '../src/modules/auth/security.types.js'
import { STRIPE_WEBHOOK_ROUTE } from '../src/modules/commerce/billing-webhook.controller.js'
import { buildTestOnlyStripeWebhookSecret } from '../src/modules/commerce/billing-webhook.service.js'
import { CommerceModule } from '../src/modules/commerce/commerce.module.js'
import {
  FakeRevenueCatClient,
  RevenueCatClient,
} from '../src/modules/commerce/revenuecat-client.js'
import { FeatureFlagsWarmup } from '../src/modules/feature-flags/feature-flags.warmup.js'
import { FeatureFlagsService } from '../src/modules/feature-flags/feature-flags.service.js'
import { TelemetryService } from '../src/modules/telemetry/telemetry.service.js'
import { deleteMembers } from './helpers/privacy-guards.js'

/**
 * Story CC-8.5 AC3 over real PostgreSQL and real HTTP: a recorded Stripe
 * `customer.subscription.updated` that cancels renewal shows `willRenew: false` on the member's
 * plan before RevenueCat syncs, and no entitlement state is written for it (one-writer rule).
 *
 * Rule under test (spec Decision 3): the read answers `willRenew: false` only when the row is
 * Stripe-store, active or in grace, says `will_renew: true`, and the member's NEWEST recorded
 * Stripe `customer.subscription.created`/`.updated` event (by `occurred_at`) cancels renewal.
 * There is no `synced_at` guard on purpose: the portal return pulls the ledger and stamps
 * `synced_at` before RevenueCat learns of the cancel (8.5-INT-AC3-02 pins that flow).
 *
 * Review F4 narrows the rule: each Stripe subscription is judged by its own newest event, a
 * deleted subscription is not live, and the override applies only when exactly one live
 * subscription's newest event cancels. Anything ambiguous (a second live subscription, a
 * conflicting tie at one instant, a full 50-event window) answers the row; events that name no
 * subscription never decide. The 8.5-INT-F4 cases give every subscription its own `sub_` id.
 *
 * Every fixture is signed by the REAL stripe library and goes through the webhook route, so the
 * projection, the recorded row and the display read are exercised together.
 */

const databaseUrl =
  process.env.INTEGRATION_TEST_DATABASE_URL ??
  process.env.DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:54322/postgres'

const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } })

let schemaReady = false

async function probeSchema(): Promise<void> {
  try {
    await prisma.$queryRaw`SELECT 1 FROM "PremiumEntitlement" LIMIT 1`
    await prisma.$queryRaw`SELECT 1 FROM "BillingEvent" LIMIT 1`
    schemaReady = true
  } catch {
    schemaReady = false
    // eslint-disable-next-line no-console
    console.warn(
      '[premium-stripe-cancel-display.integration] Skipped: PostgreSQL is missing the billing schema. ' +
        'Run `npm run db:migrate` to execute this suite.'
    )
  }
}

function requireSchema(context: { skip: () => void }): boolean {
  if (!schemaReady) {
    context.skip()
    return false
  }
  return true
}

const stripeSigner = new Stripe('sk_test_signing_helper_only')

const PERIOD_END = new Date('2030-01-01T00:00:00.000Z')
const PERIOD_END_EPOCH_SECONDS = PERIOD_END.getTime() / 1000
const SYNCED_AT = new Date('2026-11-01T00:00:00.000Z')

/** Event clock: each fixture gets a distinct whole second so `occurred_at` order is explicit. */
const BASE_EPOCH_SECONDS = Math.floor(Date.now() / 1000) - 3600

describe('8.5 AC3 Stripe cancel shows willRenew false before RevenueCat syncs', () => {
  const namespace = `stripe85-${randomUUID().slice(0, 8)}`
  let eventSequence = 0
  const nextEventId = () => `${namespace}_evt_${(eventSequence += 1)}`

  let app: INestApplication | undefined
  let memberId: string
  let otherMemberId: string
  let fakeLedger: FakeRevenueCatClient

  const featureFlags = { getFeatureFlag: vi.fn() }
  const telemetry = { captureEvent: vi.fn() }
  const tokenFor = (userId: string) => `Bearer premium-test:${userId}`

  function httpServer() {
    if (!app) throw new Error('App is not initialized')
    return httpTestUrl(app)
  }

  type SubscriptionObject = Record<string, unknown>

  /** A signed `customer.subscription.*` event for a member, `secondsAfterBase` on the event clock. */
  async function postSubscriptionEvent(
    userId: string,
    secondsAfterBase: number,
    object: SubscriptionObject,
    type:
      | 'customer.subscription.updated'
      | 'customer.subscription.created'
      | 'customer.subscription.deleted' = 'customer.subscription.updated'
  ): Promise<string> {
    const id = nextEventId()
    const payload = JSON.stringify({
      id,
      object: 'event',
      type,
      created: BASE_EPOCH_SECONDS + secondsAfterBase,
      livemode: false,
      api_version: '2026-07-29.dahlia',
      data: {
        object: {
          id: `sub_${namespace}_${userId.slice(0, 6)}`,
          object: 'subscription',
          customer: `cus_${namespace}_${userId.slice(0, 6)}`,
          current_period_end: PERIOD_END_EPOCH_SECONDS,
          items: { data: [{ price: { lookup_key: 'premium_monthly' } }] },
          metadata: { userId },
          ...object,
        },
      },
    })
    const response = await request(httpServer())
      .post(STRIPE_WEBHOOK_ROUTE)
      .set('content-type', 'application/json')
      .set(
        'stripe-signature',
        stripeSigner.webhooks.generateTestHeaderString({
          payload,
          secret: buildTestOnlyStripeWebhookSecret(),
        })
      )
      .send(payload)
    expect(response.status).toBe(200)
    return id
  }

  const cancelsAtPeriodEnd = { cancel_at_period_end: true, cancel_at: null }
  const cancelsAtDate = {
    cancel_at_period_end: false,
    cancel_at: PERIOD_END_EPOCH_SECONDS,
  }
  const renews = { cancel_at_period_end: false, cancel_at: null }

  async function seedEntitlement(
    userId: string,
    overrides: Partial<{
      status: 'active' | 'grace_period' | 'expired' | 'revoked'
      store: 'stripe' | 'app_store' | 'play_store'
      willRenew: boolean
    }> = {}
  ) {
    await prisma.premiumEntitlement.create({
      data: {
        user_id: userId,
        status: overrides.status ?? 'active',
        store: overrides.store ?? 'stripe',
        product_id: 'premium_monthly',
        will_renew: overrides.willRenew ?? true,
        current_period_end: PERIOD_END,
        synced_at: SYNCED_AT,
        last_event_occurred_at: SYNCED_AT,
        last_event_id: `${namespace}-seed-${userId}`,
      },
    })
  }

  async function entitlementRow(userId: string) {
    return prisma.premiumEntitlement.findUnique({ where: { user_id: userId } })
  }

  async function readPlan(userId: string) {
    const response = await request(httpServer())
      .get('/api/v1/commerce/subscription')
      .set('authorization', tokenFor(userId))
    expect(response.status).toBe(200)
    return (response.body as { data: { willRenew: boolean | null; status: string } }).data
  }

  /** The display read answers, and the entitlement row is byte-identical before and after it. */
  async function readPlanWithoutWrites(userId: string) {
    const before = await entitlementRow(userId)
    const plan = await readPlan(userId)
    expect(await entitlementRow(userId)).toEqual(before)
    return plan
  }

  beforeAll(async () => {
    await probeSchema()
    if (!schemaReady) return

    memberId = (
      await prisma.user.create({ data: { email: `${namespace}-member@synthetic.test` } })
    ).id
    otherMemberId = (
      await prisma.user.create({ data: { email: `${namespace}-other@synthetic.test` } })
    ).id

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [CommerceModule],
    })
      .overrideProvider(PrismaClient)
      .useValue(prisma)
      .overrideProvider(FeatureFlagsService)
      .useValue(featureFlags)
      .overrideProvider(FeatureFlagsWarmup)
      .useValue({ onModuleInit: () => Promise.resolve() })
      .overrideProvider(TelemetryService)
      .useValue(telemetry)
      .overrideGuard(RequestAuthGuard)
      .useValue({
        canActivate: (context: {
          switchToHttp: () => { getRequest: () => AuthenticatedRequest }
        }) => {
          const req = context.switchToHttp().getRequest()
          const header = req.headers.authorization ?? ''
          const match = /^Bearer premium-test:(.+)$/.exec(header)
          if (!match || !match[1]) {
            throw new UnauthorizedException('Missing or invalid bearer token')
          }
          req.auth = { token: header, userId: match[1], role: 'guardian' }
          return true
        },
      })
      .compile()

    app = moduleFixture.createNestApplication({ rawBody: true })
    app.useGlobalFilters(
      new ApiExceptionFilter(
        app.get(HttpAdapterHost),
        telemetry as unknown as TelemetryService
      )
    )
    await listenHttpApp(app)

    const ledger = app.get(RevenueCatClient)
    if (!(ledger instanceof FakeRevenueCatClient)) {
      throw new Error(
        'Expected the fake RevenueCat client under allowsTestOnlySecrets; check NODE_ENV/TEST_ENV.'
      )
    }
    fakeLedger = ledger
  })

  beforeEach(async () => {
    featureFlags.getFeatureFlag.mockReset().mockResolvedValue(true)
    telemetry.captureEvent.mockReset().mockResolvedValue(undefined)
    fakeLedger?.reset()
    if (schemaReady) {
      const members = [memberId, otherMemberId]
      await prisma.premiumEntitlement.deleteMany({ where: { user_id: { in: members } } })
      await prisma.billingEvent.deleteMany({ where: { user_id: { in: members } } })
    }
  })

  afterAll(async () => {
    if (app) await app.close()
    if (schemaReady) {
      await prisma.billingEvent.deleteMany({
        where: { external_event_id: { startsWith: namespace } },
      })
      await prisma.premiumEntitlement.deleteMany({
        where: { user_id: { in: [memberId, otherMemberId] } },
      })
      await deleteMembers(prisma, { id: memberId })
      await deleteMembers(prisma, { id: otherMemberId })
    }
    await prisma.$disconnect()
  })

  it('8.5-INT-AC3-01 a recorded cancel at period end shows willRenew false and writes no entitlement state', async (context) => {
    if (!requireSchema(context)) return
    await seedEntitlement(memberId)

    const eventId = await postSubscriptionEvent(memberId, 10, cancelsAtPeriodEnd)

    const recorded = await prisma.billingEvent.findUnique({
      where: {
        provider_external_event_id: { provider: 'stripe', external_event_id: eventId },
      },
    })
    expect(recorded?.user_id).toBe(memberId)
    expect(recorded?.payload).toMatchObject({ cancelAtPeriodEnd: true })

    const plan = await readPlanWithoutWrites(memberId)
    expect(plan).toMatchObject({ status: 'active', willRenew: false })
    // The ledger row still says what RevenueCat last said: the override is display only.
    expect((await entitlementRow(memberId))?.will_renew).toBe(true)
  })

  it('8.5-INT-AC3-02 the portal-return refresh that stamps syncedAt before RevenueCat learns of the cancel still shows willRenew false', async (context) => {
    if (!requireSchema(context)) return
    await seedEntitlement(memberId)
    await postSubscriptionEvent(memberId, 10, cancelsAtPeriodEnd)
    // RevenueCat has not synced the cancel yet: the ledger still answers "renews".
    fakeLedger.setEntitlement(memberId, {
      status: 'active',
      store: 'stripe',
      productId: 'premium_monthly',
      willRenew: true,
      currentPeriodEnd: PERIOD_END,
    })

    const refreshed = await request(httpServer())
      .post('/api/v1/commerce/subscription/refresh')
      .set('authorization', tokenFor(memberId))

    expect(refreshed.status).toBeLessThan(300)
    expect((refreshed.body as { data: { willRenew: boolean } }).data.willRenew).toBe(
      false
    )
    const row = await entitlementRow(memberId)
    expect(row?.synced_at.getTime()).toBeGreaterThan(SYNCED_AT.getTime())
    expect(row?.will_renew).toBe(true)
    expect((await readPlanWithoutWrites(memberId)).willRenew).toBe(false)
  })

  it('8.5-INT-AC3-03 cancel_at set to a date also counts as cancelling renewal', async (context) => {
    if (!requireSchema(context)) return
    await seedEntitlement(memberId)
    await postSubscriptionEvent(memberId, 10, cancelsAtDate)

    expect((await readPlanWithoutWrites(memberId)).willRenew).toBe(false)
  })

  it('8.5-INT-AC3-04 a newer reactivation returns the row value', async (context) => {
    if (!requireSchema(context)) return
    await seedEntitlement(memberId)
    await postSubscriptionEvent(memberId, 10, cancelsAtPeriodEnd)
    expect((await readPlanWithoutWrites(memberId)).willRenew).toBe(false)

    await postSubscriptionEvent(memberId, 20, renews)

    expect((await readPlanWithoutWrites(memberId)).willRenew).toBe(true)
  })

  it('8.5-INT-AC3-05 ordering is by occurred_at, so a late-delivered older cancel does not override a newer reactivation', async (context) => {
    if (!requireSchema(context)) return
    await seedEntitlement(memberId)
    // Delivered in reverse: the reactivation (t=20) arrives before the cancel (t=10).
    await postSubscriptionEvent(memberId, 20, renews)
    await postSubscriptionEvent(memberId, 10, cancelsAtPeriodEnd)

    expect((await readPlanWithoutWrites(memberId)).willRenew).toBe(true)
  })

  it('8.5-INT-AC3-06 a newer subscription.created (a new subscription) returns the row value', async (context) => {
    if (!requireSchema(context)) return
    await seedEntitlement(memberId)
    await postSubscriptionEvent(memberId, 10, cancelsAtPeriodEnd)
    await postSubscriptionEvent(memberId, 20, renews, 'customer.subscription.created')

    expect((await readPlanWithoutWrites(memberId)).willRenew).toBe(true)
  })

  it.for([
    ['an app_store row', { store: 'app_store' as const }, true],
    ['an expired stripe row', { status: 'expired' as const }, true],
    ['a stripe row already not renewing', { willRenew: false }, false],
  ] as const)(
    '8.5-INT-AC3-07 %s is answered from the row, untouched by a Stripe cancel',
    async ([, row, expectedWillRenew], context) => {
      if (!requireSchema(context)) return
      await seedEntitlement(memberId, row)
      await postSubscriptionEvent(memberId, 10, cancelsAtPeriodEnd)

      expect((await readPlanWithoutWrites(memberId)).willRenew).toBe(expectedWillRenew)
    }
  )

  it('8.5-INT-AC3-08 a grace_period stripe row shows the cancel too', async (context) => {
    if (!requireSchema(context)) return
    await seedEntitlement(memberId, { status: 'grace_period' })
    await postSubscriptionEvent(memberId, 10, cancelsAtPeriodEnd)

    expect((await readPlanWithoutWrites(memberId)).willRenew).toBe(false)
  })

  it("8.5-INT-AC3-09 another member's cancel never changes this member's plan", async (context) => {
    if (!requireSchema(context)) return
    await seedEntitlement(memberId)
    await seedEntitlement(otherMemberId)
    await postSubscriptionEvent(otherMemberId, 10, cancelsAtPeriodEnd)

    expect((await readPlanWithoutWrites(memberId)).willRenew).toBe(true)
    expect((await readPlanWithoutWrites(otherMemberId)).willRenew).toBe(false)
  })

  it('8.5-INT-AC3-10 a recorded event from before the field existed never overrides', async (context) => {
    if (!requireSchema(context)) return
    await seedEntitlement(memberId)
    // A row recorded before 8.5: its projection has no cancelAtPeriodEnd at all.
    await prisma.billingEvent.create({
      data: {
        provider: 'stripe',
        external_event_id: `${namespace}_legacy`,
        event_type: 'customer.subscription.updated',
        user_id: memberId,
        store: 'stripe',
        product_id: 'premium_monthly',
        payload: {
          eventType: 'customer.subscription.updated',
          store: 'stripe',
          productId: 'premium_monthly',
          periodType: null,
          purchasedAtMs: null,
          expirationAtMs: PERIOD_END.getTime(),
          cancelReason: 'cancellation_requested',
          environment: 'false',
          fetchToken: null,
        },
        occurred_at: new Date((BASE_EPOCH_SECONDS + 30) * 1000),
      },
    })

    expect((await readPlanWithoutWrites(memberId)).willRenew).toBe(true)
  })

  it('8.5-INT-AC3-11 a member with no entitlement row still reads none, with no row created', async (context) => {
    if (!requireSchema(context)) return
    await postSubscriptionEvent(memberId, 10, cancelsAtPeriodEnd)

    const plan = await readPlan(memberId)
    expect(plan).toMatchObject({ status: 'none', willRenew: null })
    expect(await entitlementRow(memberId)).toBeNull()
  })

  describe('review F4: the cancel must belong to the one live subscription', () => {
    const subA = () => ({ id: `sub_${namespace}_A` })
    const subB = () => ({ id: `sub_${namespace}_B` })

    /**
     * A recorded Stripe subscription event written straight to the ledger table in the exact
     * projection shape the webhook persists, for windows too large to sign one by one.
     */
    function recordedEvent(
      userId: string,
      secondsAfterBase: number,
      payload: { cancelAtPeriodEnd: boolean | null; stripeSubscriptionId: string | null },
      type = 'customer.subscription.updated'
    ): Prisma.BillingEventCreateManyInput {
      return {
        provider: 'stripe',
        external_event_id: nextEventId(),
        event_type: type,
        user_id: userId,
        store: 'stripe',
        product_id: 'premium_monthly',
        payload: {
          eventType: type,
          store: 'stripe',
          productId: 'premium_monthly',
          periodType: null,
          purchasedAtMs: null,
          expirationAtMs: PERIOD_END.getTime(),
          cancelReason: null,
          environment: 'false',
          fetchToken: null,
          ...payload,
        },
        occurred_at: new Date((BASE_EPOCH_SECONDS + secondsAfterBase) * 1000),
      }
    }

    it('8.5-INT-F4-01 a newer cancel of a parallel subscription leaves the live one renewing: the row answers', async (context) => {
      if (!requireSchema(context)) return
      await seedEntitlement(memberId)
      await postSubscriptionEvent(memberId, 10, { ...subB(), ...renews })
      // The newest event overall cancels a different subscription than the one still renewing.
      await postSubscriptionEvent(memberId, 20, { ...subA(), ...cancelsAtPeriodEnd })

      expect((await readPlanWithoutWrites(memberId)).willRenew).toBe(true)
    })

    it('8.5-INT-F4-02 a cancel followed by that subscription being deleted leaves nothing live: the row answers', async (context) => {
      if (!requireSchema(context)) return
      await seedEntitlement(memberId)
      await postSubscriptionEvent(memberId, 10, { ...subA(), ...cancelsAtPeriodEnd })
      expect((await readPlanWithoutWrites(memberId)).willRenew).toBe(false)

      await postSubscriptionEvent(
        memberId,
        20,
        { ...subA(), ...cancelsAtPeriodEnd },
        'customer.subscription.deleted'
      )

      expect((await readPlanWithoutWrites(memberId)).willRenew).toBe(true)
    })

    it('8.5-INT-F4-03 a deleted subscription is not live, so the one remaining subscription that cancels still shows willRenew false', async (context) => {
      if (!requireSchema(context)) return
      await seedEntitlement(memberId)
      await postSubscriptionEvent(memberId, 10, { ...subA(), ...renews })
      await postSubscriptionEvent(
        memberId,
        20,
        { ...subA(), ...renews },
        'customer.subscription.deleted'
      )
      await postSubscriptionEvent(memberId, 30, { ...subB(), ...cancelsAtPeriodEnd })

      expect((await readPlanWithoutWrites(memberId)).willRenew).toBe(false)
    })

    it.for([
      ['the cancel delivered last', [renews, cancelsAtPeriodEnd]],
      ['the cancel delivered first', [cancelsAtPeriodEnd, renews]],
    ] as const)(
      '8.5-INT-F4-04 one subscription with a cancel and a renew at the same instant is ambiguous, %s: the row answers',
      async ([, [first, second]], context) => {
        if (!requireSchema(context)) return
        await seedEntitlement(memberId)
        await postSubscriptionEvent(memberId, 10, { ...subA(), ...first })
        await postSubscriptionEvent(memberId, 10, { ...subA(), ...second })

        expect((await readPlanWithoutWrites(memberId)).willRenew).toBe(true)
      }
    )

    it('8.5-INT-F4-05 two events at the same instant that agree on the cancel are not ambiguous: willRenew false', async (context) => {
      if (!requireSchema(context)) return
      await seedEntitlement(memberId)
      await postSubscriptionEvent(memberId, 10, { ...subA(), ...cancelsAtPeriodEnd })
      await postSubscriptionEvent(memberId, 10, { ...subA(), ...cancelsAtDate })

      expect((await readPlanWithoutWrites(memberId)).willRenew).toBe(false)
    })

    it('8.5-INT-F4-06 the single live subscription cancelling still shows willRenew false when it is not the only id ever seen', async (context) => {
      if (!requireSchema(context)) return
      await seedEntitlement(memberId)
      await postSubscriptionEvent(
        memberId,
        10,
        { ...subA(), ...renews },
        'customer.subscription.created'
      )
      await postSubscriptionEvent(memberId, 20, { ...subA(), ...cancelsAtPeriodEnd })

      expect((await readPlanWithoutWrites(memberId)).willRenew).toBe(false)
    })

    it.for([
      [
        'a newer legacy cancel cannot override a renewing subscription',
        { stripe: renews, legacyCancel: true },
        true,
      ],
      [
        'a newer legacy renew cannot hide the live subscription cancel',
        { stripe: cancelsAtPeriodEnd, legacyCancel: false },
        false,
      ],
    ] as const)(
      '8.5-INT-F4-07 an event naming no subscription never decides: %s',
      async ([, { stripe, legacyCancel }, expectedWillRenew], context) => {
        if (!requireSchema(context)) return
        await seedEntitlement(memberId)
        await postSubscriptionEvent(memberId, 10, { ...subA(), ...stripe })
        await prisma.billingEvent.createMany({
          data: [
            recordedEvent(memberId, 30, {
              cancelAtPeriodEnd: legacyCancel,
              stripeSubscriptionId: null,
            }),
          ],
        })

        expect((await readPlanWithoutWrites(memberId)).willRenew).toBe(expectedWillRenew)
      }
    )

    it.for([
      [49, false],
      [50, true],
      [51, true],
    ] as const)(
      '8.5-INT-F4-08 with %i recorded subscription events, the newest a cancel of the one subscription, willRenew is %s (a full 50-event window answers the row)',
      async ([count, expectedWillRenew], context) => {
        if (!requireSchema(context)) return
        await seedEntitlement(memberId)
        const subscription = subA().id
        await prisma.billingEvent.createMany({
          data: Array.from({ length: count }, (_, index) =>
            recordedEvent(memberId, index + 1, {
              // Only the newest event cancels: every older one renews the same subscription.
              cancelAtPeriodEnd: index === count - 1,
              stripeSubscriptionId: subscription,
            })
          ),
        })

        expect((await readPlanWithoutWrites(memberId)).willRenew).toBe(expectedWillRenew)
      }
    )
  })
})
