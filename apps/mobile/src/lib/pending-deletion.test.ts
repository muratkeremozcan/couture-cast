// Learning path Step 129: Delete my account.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-129-delete-my-account
import type * as ApiClient from '@couture/api-client'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const calls = vi.hoisted(() => ({ settle: vi.fn(), end: vi.fn(), refuse: false }))
const keychain = vi.hoisted(() => new Map<string, string>())
vi.mock('expo-secure-store', () => ({
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 1,
  getItemAsync: (key: string) => Promise.resolve(keychain.get(key) ?? null),
  setItemAsync: (key: string, value: string) => {
    if (calls.refuse) return Promise.reject(new Error('locked'))
    keychain.set(key, value)
    return Promise.resolve()
  },
  deleteItemAsync: (key: string) => {
    keychain.delete(key)
    return Promise.resolve()
  },
}))
vi.mock('@couture/api-client', async (importOriginal) => ({
  ...(await importOriginal<typeof ApiClient>()),
  settlePendingDeletion: calls.settle,
}))
vi.mock('./api-client', () => ({ createMobileApiClient: () => ({}) }))
vi.mock('./native-session.js', () => ({ endDeletedNativeSession: calls.end }))
import {
  finishNativeDeletion,
  forgetNativeDeletion,
  recoverNativeDeletion,
  rememberNativeDeletion,
} from './pending-deletion'

const receipt = { reference: 'ref-1', state: 'in_progress' }
const pending = {
  reference: 'ref-1',
  owner: 'member-a',
  principal: 'auth-a',
  sentAt: 1,
}

beforeEach(async () => {
  keychain.clear()
  calls.refuse = false
  calls.settle.mockReset()
  calls.end.mockReset()
  calls.end.mockResolvedValue(true)
  await rememberNativeDeletion(pending)
})

describe('a deletion whose answer was lost with the app (Story 8.17 AC14)', () => {
  it('[8.17-NAT-22] is found at every start until its receipt has been shown', async () => {
    calls.settle.mockResolvedValue({ kind: 'accepted', receipt })
    // The root layout and the deletion screen ask during the same start.
    const [first, second] = await Promise.all([
      recoverNativeDeletion(),
      recoverNativeDeletion(),
    ])
    expect(first).toEqual({ pending, receipt })
    expect(second).toEqual(first)
    expect(calls.settle).toHaveBeenCalledTimes(1)
    await expect(recoverNativeDeletion()).resolves.toEqual(first)

    await finishNativeDeletion(pending)
    expect(calls.end).toHaveBeenCalledWith('auth-a', 'member-a')
    expect(keychain.size).toBe(0)
    await expect(recoverNativeDeletion()).resolves.toBeNull()
  })

  it('[8.17-NAT-23] tries a failed clean-up again at the next start, without the receipt', async () => {
    calls.end.mockResolvedValueOnce(false).mockRejectedValueOnce(new Error('locked'))
    await finishNativeDeletion(pending)
    await expect(recoverNativeDeletion()).resolves.toBeNull()
    expect(keychain.size).toBe(1)
    await expect(recoverNativeDeletion()).resolves.toBeNull()
    expect(calls.end).toHaveBeenCalledTimes(3)
    expect(calls.settle).not.toHaveBeenCalled()
    expect(keychain.size).toBe(0)
  })

  it.each([
    ['forgets a request the server never took', 'never_accepted', 0],
    ['keeps one nobody could answer for', 'unknown', 1],
  ])('[8.17-NAT-24] %s and signs nobody out', async (_label, kind, kept) => {
    calls.settle.mockResolvedValue({ kind })
    await expect(recoverNativeDeletion()).resolves.toBeNull()
    expect(calls.end).not.toHaveBeenCalled()
    expect(keychain.size).toBe(kept)
  })

  it('[8.17-NAT-29] keeps one record per deletion, a failed clean-up included', async () => {
    const other = {
      reference: 'ref-2',
      owner: 'member-b',
      principal: 'auth-b',
      sentAt: 2,
    }
    calls.end.mockResolvedValueOnce(false)
    // Both change the same keychain entry at the same time.
    await Promise.all([finishNativeDeletion(pending), rememberNativeDeletion(other)])
    calls.settle.mockResolvedValue({ kind: 'accepted', receipt })
    await expect(recoverNativeDeletion()).resolves.toEqual({ pending: other, receipt })
    expect(calls.end).toHaveBeenLastCalledWith('auth-a', 'member-a')
    expect(calls.settle).toHaveBeenCalledTimes(1)
    await forgetNativeDeletion('ref-1')
    await expect(recoverNativeDeletion()).resolves.toEqual({ pending: other, receipt })
    await finishNativeDeletion(other)
    expect(keychain.size).toBe(0)
  })

  it('[8.17-NAT-30] says when the phone cannot keep the record', async () => {
    calls.refuse = true
    await expect(rememberNativeDeletion(pending)).resolves.toBe(false)
    calls.refuse = false
    await expect(rememberNativeDeletion(pending)).resolves.toBe(true)
  })
})
