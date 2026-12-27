// Learning path Step 129: Delete my account.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-129-delete-my-account
import { beforeEach, describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({
  getSession: vi.fn(),
  signInWithOtp: vi.fn(),
  verifyOtp: vi.fn(),
  signOut: vi.fn(),
}))
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ auth }) }))

import { GUEST_PREVIEW_STORAGE_KEY } from './guest-preview'
import {
  endDeletedWebSession,
  sendWebDeletionCode,
  verifyWebDeletionCode,
} from './web-session'

const AUTH_KEY = 'couturecast.auth-session'
const stored = (id: string) =>
  window.localStorage.setItem(AUTH_KEY, JSON.stringify({ user: { id } }))

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://auth.test')
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon')
  window.localStorage.clear()
  window.sessionStorage.clear()
  for (const mock of Object.values(auth)) mock.mockReset()
  auth.signOut.mockResolvedValue({ error: null })
})

describe('deletion code (Story 8.17 AC3)', () => {
  it('[8.17-WEB-26] goes to the session’s own address and never creates an identity', async () => {
    auth.getSession.mockResolvedValue({
      data: { session: { user: { email: 'member@synthetic.test' } } },
      error: null,
    })
    auth.signInWithOtp.mockResolvedValue({ error: null })
    await expect(sendWebDeletionCode()).resolves.toBe('member@synthetic.test')
    expect(auth.signInWithOtp).toHaveBeenCalledWith({
      email: 'member@synthetic.test',
      options: { shouldCreateUser: false },
    })
  })

  it('[8.17-WEB-27] sends nothing without a session', async () => {
    auth.getSession.mockResolvedValue({ data: { session: null }, error: null })
    await expect(sendWebDeletionCode()).rejects.toMatchObject({ reason: 'unavailable' })
    expect(auth.signInWithOtp).not.toHaveBeenCalled()
  })

  it.each([
    [403, 'code_invalid'],
    [429, 'unavailable'],
    [500, 'unavailable'],
  ])(
    '[8.17-WEB-28] a %s on the code reads as %s and keeps the session',
    async (status, reason) => {
      stored('auth-a')
      auth.verifyOtp.mockResolvedValue({ data: { session: null }, error: { status } })
      await expect(verifyWebDeletionCode('a@b.test', '1')).rejects.toMatchObject({
        reason,
      })
      expect(window.localStorage.getItem(AUTH_KEY)).not.toBeNull()
      expect(auth.signOut).not.toHaveBeenCalled()
    }
  )
})

describe('endDeletedWebSession (Story 8.17 AC14)', () => {
  it('[8.17-WEB-29] forgets the deleted account, even when sign-out fails', async () => {
    stored('auth-a')
    window.localStorage.setItem('couturecast.planner-time-slots.v2.member-a', '[]')
    window.localStorage.setItem(GUEST_PREVIEW_STORAGE_KEY, '{}')
    window.sessionStorage.setItem('couturecast.after-sign-in', 'account-deletion')
    auth.signOut.mockRejectedValue(new Error('gone'))
    await endDeletedWebSession('auth-a', 'member-a')
    expect(window.localStorage).toHaveLength(0)
    expect(window.sessionStorage).toHaveLength(0)
  })

  it('[8.17-WEB-32] keeps what other members and this browser stored', async () => {
    const kept = [
      'couturecast.planner-time-slots.v2.member-ab',
      'couturecast.member-lookbook.v1.member%2Fb',
      'couturecast.display-preferences',
      'couturecast.pending-deletion.ref-1',
      'other-site-key',
    ]
    for (const key of [...kept, 'couturecast.style-piece.%5B%22member-a%22%5D'])
      window.localStorage.setItem(key, 'x')
    stored('auth-a')
    await endDeletedWebSession('auth-a', 'member-a')
    expect(Object.keys(window.localStorage).sort()).toEqual([...kept].sort())
  })

  it('[8.17-WEB-30] keeps another account that signed in meanwhile signed in', async () => {
    stored('auth-b')
    window.localStorage.setItem('couturecast.planner-time-slots.v2.member-b', '[]')
    window.localStorage.setItem('couturecast.planner-time-slots.v2.member-a', '[]')
    window.sessionStorage.setItem('couturecast.access-token', 'bearer-b')
    await endDeletedWebSession('auth-a', 'member-a')
    expect(Object.keys(window.localStorage).sort()).toEqual([
      AUTH_KEY,
      'couturecast.planner-time-slots.v2.member-b',
    ])
    expect(window.sessionStorage.getItem('couturecast.access-token')).toBe('bearer-b')
    expect(auth.signOut).not.toHaveBeenCalled()
  })
})
