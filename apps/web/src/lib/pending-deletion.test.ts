// Learning path Step 129: Delete my account.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-129-delete-my-account
import type * as ApiClient from '@couture/api-client'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const calls = vi.hoisted(() => ({ settle: vi.fn(), end: vi.fn() }))
vi.mock('@couture/api-client', async (importOriginal) => ({
  ...(await importOriginal<typeof ApiClient>()),
  settlePendingDeletion: calls.settle,
}))
vi.mock('./web-session', () => ({ endDeletedWebSession: calls.end }))
import {
  forgetPendingDeletion,
  hasPendingDeletion,
  recoverWebDeletion,
  rememberPendingDeletion,
} from './pending-deletion'

const RECEIPT = { reference: 'ref-1', state: 'in_progress' }
const pending = {
  reference: 'ref-1',
  owner: 'member-a',
  principal: 'auth-a',
  sentAt: 1,
}

beforeEach(() => {
  window.localStorage.clear()
  for (const mock of Object.values(calls)) mock.mockReset()
  calls.end.mockResolvedValue(undefined)
})

describe('a deletion whose answer was lost with the page (Story 8.17 AC14)', () => {
  it('[8.17-WEB-33] clears the account and returns the receipt until it has been shown', async () => {
    rememberPendingDeletion(pending)
    calls.settle.mockResolvedValue({ kind: 'accepted', receipt: RECEIPT })
    // The bridge and the deletion screen both ask on the same load.
    const [first, second] = await Promise.all([
      recoverWebDeletion(),
      recoverWebDeletion(),
    ])
    expect([first, second]).toEqual([RECEIPT, RECEIPT])
    expect(calls.settle).toHaveBeenCalledTimes(1)
    expect(calls.end).toHaveBeenCalledWith('auth-a', 'member-a')
    expect(hasPendingDeletion()).toBe(true)
    forgetPendingDeletion('ref-1')
    expect(hasPendingDeletion()).toBe(false)
    await expect(recoverWebDeletion()).resolves.toBeNull()
  })

  it.each([
    ['forgets a request the server never took', 'never_accepted', false],
    ['keeps one nobody could answer for', 'unknown', true],
  ])('[8.17-WEB-34] %s and signs nobody out', async (_label, kind, kept) => {
    rememberPendingDeletion(pending)
    calls.settle.mockResolvedValue({ kind })
    await expect(recoverWebDeletion()).resolves.toBeNull()
    expect(calls.end).not.toHaveBeenCalled()
    expect(hasPendingDeletion()).toBe(kept)
  })

  it('[8.17-WEB-43] keeps one record per deletion, so another member’s never replaces it', async () => {
    const other = {
      reference: 'ref-2',
      owner: 'member-b',
      principal: 'auth-b',
      sentAt: 2,
    }
    rememberPendingDeletion(other)
    rememberPendingDeletion(pending)
    calls.settle.mockImplementation((_api, { reference }: typeof pending) =>
      Promise.resolve({ kind: 'accepted', receipt: { ...RECEIPT, reference } })
    )
    const first = recoverWebDeletion()
    // The second member's receipt arrives while the first one is still being looked up.
    forgetPendingDeletion('ref-2')
    rememberPendingDeletion(other)
    await expect(first).resolves.toMatchObject({ reference: 'ref-1' })
    expect(calls.end).toHaveBeenCalledExactlyOnceWith('auth-a', 'member-a')
    forgetPendingDeletion('ref-1')
    await expect(recoverWebDeletion()).resolves.toMatchObject({ reference: 'ref-2' })
    expect(calls.end).toHaveBeenLastCalledWith('auth-b', 'member-b')
  })

  it('[8.17-WEB-44] goes past a record nobody can answer for', async () => {
    rememberPendingDeletion(pending)
    rememberPendingDeletion({ ...pending, reference: 'ref-2', sentAt: 2 })
    calls.settle
      .mockResolvedValueOnce({ kind: 'unknown' })
      .mockResolvedValueOnce({ kind: 'accepted', receipt: RECEIPT })
    await expect(recoverWebDeletion()).resolves.toEqual(RECEIPT)
  })

  it('[8.17-WEB-41] says when the browser cannot keep the record', () => {
    const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    expect(rememberPendingDeletion(pending)).toBe(false)
    write.mockRestore()
    expect(rememberPendingDeletion(pending)).toBe(true)
  })
})
