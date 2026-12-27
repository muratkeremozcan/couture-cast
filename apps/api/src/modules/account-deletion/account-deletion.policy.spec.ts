// Learning path Step 129: Delete my account.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-129-delete-my-account
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  DELETION_STEPS,
  deletionBackoffMs,
  hasFreshDeletionCode,
  placeholderAddress,
  REVOKED_IDENTITY_MS,
  toDeletionStatus,
} from './account-deletion.policy.js'

const NOW = new Date('2026-12-26T12:00:00.000Z')
const MINUTE = 60_000
const ago = (ms: number) => new Date(NOW.getTime() - ms)

describe('account deletion policy (Story 8.17)', () => {
  it.each([
    ['no code', null, false],
    ['a code just entered', ago(0), true],
    ['a code exactly 10 minutes old', ago(10 * MINUTE), true],
    ['a code one millisecond past 10 minutes', ago(10 * MINUTE + 1), false],
    ['a code within the clock skew', ago(-MINUTE), true],
    ['a code past the clock skew', ago(-MINUTE - 1), false],
  ])('[8.17-UNIT-10] %s', (_label, enteredAt, fresh) => {
    expect(hasFreshDeletionCode(enteredAt, NOW)).toBe(fresh)
  })

  it('[8.17-UNIT-11] doubles the wait from 15 minutes up to 12 hours', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 20].map((n) => deletionBackoffMs(n) / MINUTE)).toEqual([
      15, 30, 60, 120, 240, 480, 720, 720,
    ])
  })

  it('[8.17-UNIT-12] erases billing before the rows and the account last', () => {
    expect(DELETION_STEPS).toEqual([
      'identity',
      'billing',
      'content',
      'storage',
      'account',
      'done',
    ])
  })

  it('[8.17-UNIT-51] refuses a deleted identity for longer than an access token lives', () => {
    const config = readFileSync(
      resolve(__dirname, '../../../../../supabase/config.toml'),
      'utf8'
    )
    const seconds = Number(/^jwt_expiry = (\d+)$/m.exec(config)?.[1])
    expect(seconds).toBeGreaterThan(0)
    expect(REVOKED_IDENTITY_MS).toBeGreaterThan(2 * seconds * 1000)
  })

  it('[8.17-UNIT-13] uses an address that cannot receive mail', () => {
    expect(placeholderAddress('request-1')).toBe('deleted-request-1@deleted.invalid')
  })

  it('[8.17-UNIT-14] shows a state and dates and nothing else', () => {
    const row = {
      state: 'held' as const,
      requested_at: NOW,
      complete_by: NOW,
      completed_at: null,
      user_id: 'member-1',
      reference: 'private',
    }
    expect(toDeletionStatus(row)).toEqual({
      state: 'held',
      requestedAt: NOW.toISOString(),
      completeBy: NOW.toISOString(),
      completedAt: null,
    })
  })
})
