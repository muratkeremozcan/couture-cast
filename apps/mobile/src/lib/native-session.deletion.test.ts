// Learning path Step 129: Delete my account.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-129-delete-my-account
import { beforeEach, describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({
  getSession: vi.fn(),
  signInWithOtp: vi.fn(),
  verifyOtp: vi.fn(),
  signOut: vi.fn(),
}))
const cleared = vi.hoisted(() => ({ files: vi.fn(), registration: vi.fn() }))
vi.mock('react-native', () => ({
  AppState: { currentState: 'active', addEventListener: () => ({ remove: vi.fn() }) },
}))
vi.mock('expo-constants', () => ({
  default: {
    expoConfig: {
      extra: {
        supabaseUrl: 'http://127.0.0.1:54321',
        supabaseAnonKey: 'local-fixture-only',
      },
    },
  },
}))
vi.mock('expo-secure-store', () => ({
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 1,
  getItemAsync: vi.fn().mockResolvedValue(null),
  setItemAsync: vi.fn().mockResolvedValue(undefined),
  deleteItemAsync: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('@supabase/supabase-js', () => ({
  processLock: vi.fn(),
  createClient: () => ({ auth }),
}))
vi.mock('./native-notifications.js', () => ({
  forgetNativeRegistration: cleared.registration,
}))
vi.mock('./account-files.js', () => ({ clearAccountFiles: cleared.files }))
import {
  endDeletedNativeSession,
  sendNativeDeletionCode,
  verifyNativeDeletionCode,
} from './native-session'

const session = (id: string) => ({
  data: {
    session: {
      access_token: `bearer-${id}`,
      user: { id, email: 'member@synthetic.test' },
    },
  },
  error: null,
})

beforeEach(() => {
  for (const mock of [...Object.values(auth), ...Object.values(cleared)]) mock.mockReset()
  auth.signOut.mockResolvedValue({ error: null })
  cleared.files.mockResolvedValue(true)
})

describe('native deletion code (Story 8.17 AC3)', () => {
  it('[8.17-NAT-15] goes to the session’s own address and never creates an identity', async () => {
    auth.getSession.mockResolvedValue(session('auth-a'))
    auth.signInWithOtp.mockResolvedValue({ error: null })
    await expect(sendNativeDeletionCode()).resolves.toBe('member@synthetic.test')
    expect(auth.signInWithOtp).toHaveBeenCalledWith({
      email: 'member@synthetic.test',
      options: { shouldCreateUser: false },
    })
  })

  it.each([
    [403, 'code_invalid'],
    [429, 'unavailable'],
    [500, 'unavailable'],
  ])(
    '[8.17-NAT-16] a %s on the code reads as %s and signs nobody out',
    async (status, reason) => {
      auth.verifyOtp.mockResolvedValue({ data: { session: null }, error: { status } })
      await expect(verifyNativeDeletionCode('a@b.test', '1')).rejects.toMatchObject({
        reason,
      })
      expect(auth.signOut).not.toHaveBeenCalled()
    }
  )

  it('[8.17-NAT-17] returns the coded session without signing out first', async () => {
    auth.verifyOtp.mockResolvedValue(session('auth-a'))
    await expect(verifyNativeDeletionCode('a@b.test', '1')).resolves.toEqual({
      accessToken: 'bearer-auth-a',
      principal: 'auth-a',
    })
    expect(auth.signOut).not.toHaveBeenCalled()
  })
})

describe('endDeletedNativeSession (Story 8.17 AC14)', () => {
  it('[8.17-NAT-18] signs out and clears the phone, even when sign-out fails', async () => {
    auth.getSession.mockResolvedValue(session('auth-a'))
    auth.signOut.mockRejectedValue(new Error('identity is gone'))
    await expect(endDeletedNativeSession('auth-a', 'member-a')).resolves.toBe(true)
    expect(auth.signOut).toHaveBeenCalledTimes(1)
    expect(cleared.files).toHaveBeenCalledExactlyOnceWith('member-a', {
      sharedCache: true,
    })
    expect(cleared.registration).toHaveBeenCalledTimes(1)
  })

  it('[8.17-NAT-20] says so when a file is still on the phone', async () => {
    auth.getSession.mockResolvedValue({ data: { session: null }, error: null })
    cleared.files.mockResolvedValue(false)
    await expect(endDeletedNativeSession('auth-a', 'member-a')).resolves.toBe(false)
    cleared.files.mockRejectedValue(new Error('unreadable'))
    await expect(endDeletedNativeSession('auth-a', 'member-a')).resolves.toBe(false)
  })

  it('[8.17-NAT-19] keeps another account that signed in meanwhile signed in', async () => {
    auth.getSession.mockResolvedValue(session('auth-b'))
    await endDeletedNativeSession('auth-a', 'member-a')
    expect(auth.signOut).not.toHaveBeenCalled()
    expect(cleared.registration).not.toHaveBeenCalled()
    expect(cleared.files).toHaveBeenCalledExactlyOnceWith('member-a', {
      sharedCache: false,
    })
  })
})
