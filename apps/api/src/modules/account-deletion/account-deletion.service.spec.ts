// Learning path Step 129: Delete my account.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-129-delete-my-account
import type { PrismaClient } from '@prisma/client'
import { describe, expect, it, vi } from 'vitest'
import type { EntitlementView } from '../commerce/premium-entitlement.service.js'
import { AccountDeletionService } from './account-deletion.service.js'

const plan = (over: Partial<EntitlementView>): EntitlementView => ({
  status: 'active',
  store: 'app_store',
  productId: 'premium_monthly',
  willRenew: true,
  currentPeriodEnd: new Date('2027-01-01T00:00:00.000Z'),
  syncedAt: new Date('2026-12-01T00:00:00.000Z'),
  ...over,
})

function noticeFor(entitlement: EntitlementView | null) {
  const service = new AccountDeletionService(
    {} as PrismaClient,
    {
      resolveDeletionIdentity: () =>
        Promise.resolve({
          kind: 'member' as const,
          userId: 'member-1',
          authUserId: 'auth-1',
          address: 'member@example.com',
          codeEnteredAt: null,
        }),
    },
    { requestAccountContentErasure: vi.fn() },
    { getEntitlement: () => Promise.resolve(entitlement) },
    { deleteUser: vi.fn() }
  )
  return service.getNotice('token')
}

describe('the billing notice (Story 8.17 AC4, AC5)', () => {
  it.each([
    ['no plan', null, { kind: 'none' }],
    ['a renewing App Store plan', plan({}), { kind: 'store', store: 'app_store' }],
    [
      'a renewing Google Play plan in its grace period',
      plan({ store: 'play_store', status: 'grace_period' }),
      { kind: 'store', store: 'play_store' },
    ],
    ['a store plan already cancelled', plan({ willRenew: false }), { kind: 'none' }],
    ['an expired store plan', plan({ status: 'expired' }), { kind: 'none' }],
    ['a website plan', plan({ store: 'stripe' }), { kind: 'web' }],
    [
      'a website plan set to stop, with time left',
      plan({ store: 'stripe', willRenew: false }),
      { kind: 'web' },
    ],
    ['a promotional plan', plan({ store: 'promotional' }), { kind: 'none' }],
  ])('[8.17-UNIT-35] for %s', async (_label, entitlement, subscription) => {
    await expect(noticeFor(entitlement)).resolves.toEqual({ subscription })
  })
})
