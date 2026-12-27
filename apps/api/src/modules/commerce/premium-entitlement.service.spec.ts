import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Prisma, PrismaClient } from '@prisma/client'
import {
  PremiumEntitlementService,
  resolveEntitlementEmission,
  type EntitlementTransition,
} from './premium-entitlement.service.js'
import { FakeRevenueCatClient } from './revenuecat-client.js'
import { FakeStripeBillingClient } from './stripe-client.js'

/**
 * Story 5.2: unit coverage for the entitlement core's decision logic. The
 * database-visible behaviour (real upserts, audit rows, the guard over HTTP)
 * is proven in `integration/premium-subscription.integration.spec.ts`; these
 * cases pin the pure rules the CI unit tier must keep honest, because the
 * integration tier does not run there (deferred-work #10).
 */

type StubTx = {
  premiumEntitlement: {
    findUnique: ReturnType<typeof vi.fn>
    upsert: ReturnType<typeof vi.fn>
    update: ReturnType<typeof vi.fn>
  }
  auditLog: { create: ReturnType<typeof vi.fn> }
}

function stubTx(existing: Record<string, unknown> | null): StubTx {
  return {
    premiumEntitlement: {
      findUnique: vi.fn().mockResolvedValue(existing),
      upsert: vi.fn().mockResolvedValue({}),
      update: vi.fn().mockResolvedValue({}),
    },
    auditLog: { create: vi.fn().mockResolvedValue({}) },
  }
}

const T0 = new Date('2026-08-10T10:00:00.000Z')

const existingRow = (overrides: Record<string, unknown> = {}) => ({
  user_id: 'user-1',
  status: 'active',
  store: 'stripe',
  product_id: 'premium_monthly',
  will_renew: true,
  current_period_end: new Date('2030-01-01T00:00:00.000Z'),
  last_event_occurred_at: T0,
  last_event_id: 'evt-base',
  ...overrides,
})

const activeState = {
  status: 'active' as const,
  store: 'stripe' as const,
  productId: 'premium_monthly',
  willRenew: true,
  currentPeriodEnd: new Date('2030-01-01T00:00:00.000Z'),
}

function service(): PremiumEntitlementService {
  return new PremiumEntitlementService(
    {} as unknown as PrismaClient,
    new FakeRevenueCatClient(),
    new FakeStripeBillingClient(),
    {
      isActive: () => Promise.resolve(false),
      check: () => Promise.resolve('not_granted' as const),
    }
  )
}

async function apply(
  tx: StubTx,
  occurredAt: Date,
  eventId: string
): Promise<EntitlementTransition> {
  return service().applyLedgerEvent(tx as unknown as Prisma.TransactionClient, {
    userId: 'user-1',
    state: activeState,
    occurredAt,
    eventId,
    provider: 'revenuecat',
  })
}

describe('applyLedgerEvent ordering guard (Decision 8)', () => {
  it('drops a strictly-older event without writing', async () => {
    const tx = stubTx(existingRow())

    const result = await apply(tx, new Date(T0.getTime() - 1), 'evt-older')

    expect(result.applied).toBe(false)
    expect(tx.premiumEntitlement.upsert).not.toHaveBeenCalled()
    expect(tx.auditLog.create).not.toHaveBeenCalled()
  })

  it('applies an equal-timestamp event with a DISTINCT id (the RC same-instant pair)', async () => {
    const tx = stubTx(existingRow())

    const result = await apply(tx, T0, 'evt-distinct')

    expect(result.applied).toBe(true)
    expect(tx.premiumEntitlement.upsert).toHaveBeenCalledTimes(1)
  })

  it('drops an equal-timestamp event with the SAME id', async () => {
    const tx = stubTx(existingRow())

    const result = await apply(tx, T0, 'evt-base')

    expect(result.applied).toBe(false)
    expect(tx.premiumEntitlement.upsert).not.toHaveBeenCalled()
  })

  it('applies a strictly-newer event and creates the row when none exists', async () => {
    const newer = await apply(
      stubTx(existingRow()),
      new Date(T0.getTime() + 1),
      'evt-new'
    )
    expect(newer.applied).toBe(true)

    const fresh = stubTx(null)
    const created = await apply(fresh, T0, 'evt-first')
    expect(created).toMatchObject({ applied: true, from: 'none', to: 'active' })
  })

  it('writes the audit row only when the status actually changes', async () => {
    // active -> active (a RENEWAL): applied, no audit noise.
    const renewal = stubTx(existingRow())
    await apply(renewal, new Date(T0.getTime() + 1), 'evt-renewal')
    expect(renewal.auditLog.create).not.toHaveBeenCalled()

    // expired -> active: applied with an audit row carrying from/to.
    const reactivation = stubTx(existingRow({ status: 'expired' }))
    await apply(reactivation, new Date(T0.getTime() + 1), 'evt-react')
    expect(reactivation.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        event_type: 'premium_entitlement_changed',
        event_data: expect.objectContaining({ from: 'expired', to: 'active' }) as unknown,
      }) as unknown,
    })
  })
})

describe('resolveEntitlementEmission (AC 6 emission rules)', () => {
  const transition = (
    from: EntitlementTransition['from'],
    to: EntitlementTransition['to'],
    applied = true
  ): EntitlementTransition => ({
    applied,
    from,
    to,
    store: 'stripe',
    productId: 'premium_monthly',
  })

  it('fires activated on transitions into active from absent, expired, and revoked', () => {
    for (const from of ['none', 'expired', 'revoked'] as const) {
      expect(resolveEntitlementEmission(transition(from, 'active'))).toMatchObject({
        event: 'premium_entitlement_activated',
      })
    }
  })

  it('fires nothing for grace-period entry, exit, or unapplied events', () => {
    expect(resolveEntitlementEmission(transition('active', 'grace_period'))).toBeNull()
    expect(resolveEntitlementEmission(transition('grace_period', 'active'))).toBeNull()
    expect(resolveEntitlementEmission(transition('none', 'active', false))).toBeNull()
    expect(resolveEntitlementEmission(transition('active', 'active'))).toBeNull()
  })

  it('fires deactivated with the right reason for expiry, revocation, and transfer', () => {
    expect(resolveEntitlementEmission(transition('active', 'expired'))).toMatchObject({
      event: 'premium_entitlement_deactivated',
      reason: 'expired',
    })
    expect(resolveEntitlementEmission(transition('active', 'revoked'))).toMatchObject({
      reason: 'revoked',
    })
    expect(
      resolveEntitlementEmission(transition('active', 'revoked'), 'transferred')
    ).toMatchObject({ reason: 'transferred' })
  })
})

describe('eraseProcessorData (Decision 7, Open question 5)', () => {
  /**
   * The privacy path with no production caller yet: the future account-deletion
   * story is contractually told to call this, so it has to be proven now rather
   * than when someone wires it up. It is deliberately NOT fail-open — a
   * swallowed failure would leave personal data at a processor while the
   * deletion flow reported success.
   */
  function eraseFixture(stripeCustomerId: string | null) {
    const revenueCat = new FakeRevenueCatClient()
    const stripeBilling = new FakeStripeBillingClient()
    const prisma = {
      billingCustomer: {
        findUnique: vi
          .fn()
          .mockResolvedValue(
            stripeCustomerId ? { stripe_customer_id: stripeCustomerId } : null
          ),
      },
    } as unknown as PrismaClient

    return {
      prisma,
      service: new PremiumEntitlementService(prisma, revenueCat, stripeBilling, {
        isActive: () => Promise.resolve(false),
        check: () => Promise.resolve('not_granted' as const),
      }),
      revenueCat,
      stripeBilling,
    }
  }

  it('deletes the subscriber at BOTH processors when a Stripe customer is mapped', async () => {
    const { prisma, service, revenueCat, stripeBilling } = eraseFixture('cus_test_erase')
    revenueCat.setEntitlement('user-1', {
      status: 'active',
      store: 'stripe',
      productId: 'premium_monthly',
      willRenew: true,
      currentPeriodEnd: new Date('2030-01-01T00:00:00.000Z'),
    })

    await service.eraseProcessorData(prisma, 'user-1')

    await expect(revenueCat.getSubscriberEntitlement('user-1')).resolves.toBeNull()
    expect(stripeBilling.deletedCustomerIds).toEqual(['cus_test_erase'])
  })

  it('skips Stripe when the account never had a billing profile', async () => {
    // A store-only subscriber has no Stripe customer; calling Stripe with a
    // null id would be an error, and skipping RevenueCat would leave data.
    const { prisma, service, stripeBilling } = eraseFixture(null)

    await service.eraseProcessorData(prisma, 'user-1')

    expect(stripeBilling.deletedCustomerIds).toEqual([])
  })

  it('propagates a RevenueCat failure instead of reporting a clean erasure', async () => {
    const { prisma, service, revenueCat, stripeBilling } = eraseFixture('cus_test_erase')
    revenueCat.failNextCall()

    await expect(service.eraseProcessorData(prisma, 'user-1')).rejects.toThrow()
    // Stripe is never reached, so the caller cannot mistake a partial erasure
    // for a complete one.
    expect(stripeBilling.deletedCustomerIds).toEqual([])
  })

  it('propagates a Stripe failure even after RevenueCat succeeded', async () => {
    const { prisma, service, stripeBilling } = eraseFixture('cus_test_erase')
    stripeBilling.failNextCall()

    await expect(service.eraseProcessorData(prisma, 'user-1')).rejects.toThrow()
  })
})

// Learning path Step 55: Expo SDK 58 upgrade for live font-scale layout.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-55-expo-sdk-58-upgrade-for-live-font-scale-layout
describe('a test_store row is honored only under local and preview (story 6.15 D15)', () => {
  const testStoreRow = existingRow({ store: 'test_store', synced_at: T0 })

  function reader(
    row: Record<string, unknown> | null,
    complimentary = false
  ): PremiumEntitlementService {
    return new PremiumEntitlementService(
      {
        premiumEntitlement: { findUnique: vi.fn().mockResolvedValue(row) },
      } as unknown as PrismaClient,
      new FakeRevenueCatClient(),
      new FakeStripeBillingClient(),
      {
        isActive: () => Promise.resolve(complimentary),
        check: () => Promise.resolve('not_granted' as const),
      }
    )
  }

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  describe.each(['local', 'preview'])('with TEST_ENV %s', (testEnv) => {
    beforeEach(() => {
      vi.stubEnv('TEST_ENV', testEnv)
    })

    it('serves the row and grants paid access', async () => {
      const entitlements = reader(testStoreRow)
      await expect(entitlements.getEntitlement('user-1')).resolves.toMatchObject({
        status: 'active',
        store: 'test_store',
      })
      await expect(entitlements.hasPremiumAccess('user-1')).resolves.toBe(true)
      await expect(entitlements.premiumAccessSource('user-1')).resolves.toBe(
        'subscription'
      )
    })
  })

  // NODE_ENV is `test` here, which must not open the Test Store either; `qa` is any other value.
  describe.each([undefined, 'staging', 'production', 'qa'])(
    'with TEST_ENV %s',
    (testEnv) => {
      beforeEach(() => {
        vi.stubEnv('TEST_ENV', testEnv as string)
      })

      it.each(['active', 'grace_period'])(
        'reads a %s row as absent and grants no paid access',
        async (status) => {
          const entitlements = reader({ ...testStoreRow, status })
          await expect(entitlements.getEntitlement('user-1')).resolves.toBeNull()
          await expect(entitlements.hasPremiumAccess('user-1')).resolves.toBe(false)
          await expect(entitlements.premiumAccessSource('user-1')).resolves.toBe('none')
        }
      )

      it('still answers a complimentary grant as complimentary access', async () => {
        const entitlements = reader(testStoreRow, true)
        await expect(entitlements.hasPremiumAccess('user-1')).resolves.toBe(true)
        await expect(entitlements.premiumAccessSource('user-1')).resolves.toBe(
          'complimentary'
        )
      })

      it('keeps honoring the stores we sell', async () => {
        const entitlements = reader(existingRow({ store: 'app_store', synced_at: T0 }))
        await expect(entitlements.getEntitlement('user-1')).resolves.toMatchObject({
          store: 'app_store',
        })
        await expect(entitlements.hasPremiumAccess('user-1')).resolves.toBe(true)
      })
    }
  )
})

// Learning path Step 55: story 6.15 D15 r6. The ledger writers read an unhonored test_store row as
// absent, so a real activation over it audits and emits from `none`, its cursor cannot discard
// the real event, and a null snapshot over it writes nothing.
describe('the ledger writers over a test_store row (story 6.15 D15 r6)', () => {
  // The stray row's cursor is newer than the real purchase that lands on it.
  const strayRow = existingRow({
    store: 'test_store',
    last_event_occurred_at: new Date(T0.getTime() + 60_000),
    last_event_id: 'evt-test-store',
  })
  const realPurchase = { ...activeState, store: 'app_store' as const }

  function writer(tx: StubTx): PremiumEntitlementService {
    return new PremiumEntitlementService(
      {
        $transaction: (work: (client: unknown) => unknown) => work(tx),
      } as unknown as PrismaClient,
      new FakeRevenueCatClient(),
      new FakeStripeBillingClient(),
      {
        isActive: () => Promise.resolve(false),
        check: () => Promise.resolve('not_granted' as const),
      }
    )
  }

  function applyRealPurchase(tx: StubTx): Promise<EntitlementTransition> {
    return writer(tx).applyLedgerEvent(tx as unknown as Prisma.TransactionClient, {
      userId: 'user-1',
      state: realPurchase,
      occurredAt: T0,
      eventId: 'evt-real',
      provider: 'revenuecat',
    })
  }

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  describe.each([undefined, 'staging', 'production'])('with TEST_ENV %s', (testEnv) => {
    beforeEach(() => {
      vi.stubEnv('TEST_ENV', testEnv as string)
    })

    it('applies a real purchase from none, with its audit row, despite the newer cursor', async () => {
      const tx = stubTx(strayRow)
      await expect(applyRealPurchase(tx)).resolves.toEqual({
        applied: true,
        from: 'none',
        to: 'active',
        store: 'app_store',
        productId: 'premium_monthly',
      })
      expect(tx.premiumEntitlement.upsert).toHaveBeenCalledTimes(1)
      expect(tx.auditLog.create).toHaveBeenCalledTimes(1)
    })

    it('a pulled real entitlement over it also starts from none', async () => {
      const tx = stubTx(strayRow)
      await expect(
        writer(tx).applyLedgerSnapshot('user-1', realPurchase, 'pull-1')
      ).resolves.toMatchObject({ applied: true, from: 'none', to: 'active' })
      expect(tx.auditLog.create).toHaveBeenCalledTimes(1)
    })

    it('a null snapshot over it writes nothing', async () => {
      const tx = stubTx(strayRow)
      await expect(
        writer(tx).applyLedgerSnapshot('user-1', null, 'pull-1')
      ).resolves.toBeNull()
      expect(tx.premiumEntitlement.upsert).not.toHaveBeenCalled()
      expect(tx.premiumEntitlement.update).not.toHaveBeenCalled()
      expect(tx.auditLog.create).not.toHaveBeenCalled()
    })
  })

  describe.each(['local', 'preview'])('with TEST_ENV %s', (testEnv) => {
    beforeEach(() => {
      vi.stubEnv('TEST_ENV', testEnv)
    })

    it('the newer test_store cursor drops the older event, as for any honored row', async () => {
      const tx = stubTx(strayRow)
      await expect(applyRealPurchase(tx)).resolves.toMatchObject({
        applied: false,
        from: 'active',
        store: 'test_store',
      })
      expect(tx.premiumEntitlement.upsert).not.toHaveBeenCalled()
    })

    it('a pulled entitlement over it moves from active', async () => {
      const tx = stubTx(strayRow)
      await expect(
        writer(tx).applyLedgerSnapshot('user-1', realPurchase, 'pull-1')
      ).resolves.toMatchObject({ applied: true, from: 'active', to: 'active' })
      expect(tx.auditLog.create).not.toHaveBeenCalled()
    })

    it('a null snapshot over it expires the row', async () => {
      const tx = stubTx(existingRow({ store: 'test_store' }))
      await expect(
        writer(tx).applyLedgerSnapshot('user-1', null, 'pull-1')
      ).resolves.toMatchObject({
        applied: true,
        from: 'active',
        to: 'expired',
        store: 'test_store',
      })
    })
  })
})

// Story 6.15 r38: drift_settled_at marks a row whose ledger entitlement is currently
// unrepresentable. Every confirmed sync that moves synced_at clears it in the same write, or a
// row settled once keeps a stale settle and sorts behind every never-settled row forever.
describe('a confirmed sync clears the drift settle', () => {
  const settledRow = existingRow({ drift_settled_at: new Date(T0.getTime() - 60_000) })

  function writer(tx: StubTx): PremiumEntitlementService {
    return new PremiumEntitlementService(
      {
        $transaction: (work: (client: unknown) => unknown) => work(tx),
      } as unknown as PrismaClient,
      new FakeRevenueCatClient(),
      new FakeStripeBillingClient(),
      {
        isActive: () => Promise.resolve(false),
        check: () => Promise.resolve('not_granted' as const),
      }
    )
  }

  function upsertUpdate(tx: StubTx): Record<string, unknown> {
    const [args] = tx.premiumEntitlement.upsert.mock.calls[0] as [
      { update: Record<string, unknown> },
    ]
    return args.update
  }

  it('a webhook apply', async () => {
    const tx = stubTx(settledRow)
    await apply(tx, new Date(T0.getTime() + 1_000), 'evt-newer')
    expect(upsertUpdate(tx)).toMatchObject({
      synced_at: expect.any(Date) as Date,
      drift_settled_at: null,
    })
  })

  it('a refresh or drift pull with an entitlement', async () => {
    const tx = stubTx(settledRow)
    await writer(tx).applyLedgerSnapshot('user-1', activeState, 'pull-1')
    expect(upsertUpdate(tx)).toMatchObject({
      synced_at: expect.any(Date) as Date,
      drift_settled_at: null,
    })
  })

  it('a pull with no entitlement that downgrades an active row', async () => {
    const tx = stubTx(settledRow)
    await writer(tx).applyLedgerSnapshot('user-1', null, 'pull-1')
    expect(upsertUpdate(tx)).toMatchObject({ status: 'expired', drift_settled_at: null })
  })

  it('a pull with no entitlement over an already expired row', async () => {
    const tx = stubTx({ ...settledRow, status: 'expired' })
    await writer(tx).applyLedgerSnapshot('user-1', null, 'pull-1')
    const [args] = tx.premiumEntitlement.update.mock.calls[0] as [
      { data: Record<string, unknown> },
    ]
    expect(args.data).toMatchObject({
      synced_at: expect.any(Date) as Date,
      drift_settled_at: null,
    })
  })
})
