// Learning path Step 104: Email signup and database identity safety.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-104-email-signup-and-database-identity-safety
// Story 8.1 review item 8: a seeding step that fails after the Auth user exists deletes that
// Auth user, so a failed setup leaves no verified identity behind on the stack.
import fs from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({
  createUser: vi.fn(),
  generateLink: vi.fn(),
  verifyOtp: vi.fn(),
  deleteUser: vi.fn(),
}))

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    auth: {
      admin: {
        createUser: auth.createUser,
        generateLink: auth.generateLink,
        deleteUser: auth.deleteUser,
      },
      verifyOtp: auth.verifyOtp,
    },
  }),
}))

import { VERCEL_BYPASS_STATE_PATH } from '../../global-setup-vercel-bypass'
import { inviteGuardianAsTeen } from './guardian-consent'
import {
  createVerifiedIdentity,
  finishSignup,
  signUpVerifiedMember,
} from './verified-signup'

const config = { url: 'http://auth.invalid', serviceRoleKey: 'service', anonKey: 'anon' }
const AUTH_ID = 'auth-user-1'
const fetchMock = vi.fn<typeof fetch>()

beforeEach(() => {
  auth.createUser.mockResolvedValue({ data: { user: { id: AUTH_ID } }, error: null })
  auth.generateLink.mockResolvedValue({
    data: { properties: { hashed_token: 'hash' } },
    error: null,
  })
  auth.verifyOtp.mockResolvedValue({
    data: { session: { user: { id: AUTH_ID }, access_token: 'bearer' } },
    error: null,
  })
  auth.deleteUser.mockResolvedValue({ error: null })
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

/** What global setup leaves on a protected preview: one cookie per deployment host. */
function mintedCookies(...hosts: string[]) {
  const state = JSON.stringify({
    cookies: hosts.map((host) => ({
      name: '_vercel_jwt',
      value: `jwt-for-${host}`,
      domain: host,
    })),
    origins: [],
  })
  const read = fs.readFileSync
  vi.spyOn(fs, 'readFileSync').mockImplementation((file, options) =>
    file === VERCEL_BYPASS_STATE_PATH ? state : read(file, options)
  )
}

const sentHeaders = () => fetchMock.mock.calls[0]?.[1]?.headers

/** The raw API calls, which Playwright's storage state never reaches. */
const rawApiCalls = [
  ['the signup finish', (base: string) => finishSignup(base, 'bearer', {})],
  [
    'the guardian invitation',
    (base: string) =>
      inviteGuardianAsTeen(base, 'bearer', {
        teenId: 'teen-1',
        guardianEmail: 'g@synthetic.test',
        consentLevel: 'full_access',
      }),
  ],
] as const

describe.each(rawApiCalls)('%s on a protected preview', (_name, call) => {
  beforeEach(() => {
    fetchMock.mockResolvedValue(Response.json({}))
  })

  it('sends the protection cookie of the API host and no other', async () => {
    mintedCookies('api.preview.invalid', 'web.preview.invalid')

    await call('https://api.preview.invalid')

    expect(sentHeaders()).toMatchObject({
      authorization: 'Bearer bearer',
      cookie: '_vercel_jwt=jwt-for-api.preview.invalid',
    })
  })

  it('sends no cookie to a host global setup minted none for', async () => {
    mintedCookies('api.preview.invalid')

    await call('http://api.invalid')

    expect(sentHeaders()).not.toHaveProperty('cookie')
  })
})

describe('verified signup cleanup', () => {
  it('deletes the Auth user when the sign-in token cannot be issued', async () => {
    auth.generateLink.mockResolvedValue({ data: null, error: { status: 500 } })
    await expect(createVerifiedIdentity('a@synthetic.test', config)).rejects.toThrow(
      'could not issue a sign-in token: 500'
    )
    expect(auth.deleteUser.mock.calls).toEqual([[AUTH_ID]])
  })

  it('deletes the Auth user when verifyOtp rejects the token', async () => {
    auth.verifyOtp.mockResolvedValue({ data: { session: null }, error: { status: 429 } })
    await expect(createVerifiedIdentity('a@synthetic.test', config)).rejects.toThrow(
      'verifyOtp rejected the issued token: 429'
    )
    expect(auth.deleteUser.mock.calls).toEqual([[AUTH_ID]])
  })

  it('deletes the Auth user when the finish creates no account', async () => {
    fetchMock.mockResolvedValue(
      Response.json({ message: 'Unavailable' }, { status: 503 })
    )
    await expect(
      signUpVerifiedMember({
        apiBaseUrl: 'http://api.invalid',
        email: 'a@synthetic.test',
        birthdate: '1990-01-01',
        config,
      })
    ).rejects.toThrow('finish answered 503')
    expect(auth.deleteUser.mock.calls).toEqual([[AUTH_ID]])
  })

  it('keeps the original failure and names a cleanup that failed too', async () => {
    auth.verifyOtp.mockResolvedValue({ data: { session: null }, error: { status: 429 } })
    auth.deleteUser.mockResolvedValue({ error: { status: 500 } })
    await expect(createVerifiedIdentity('a@synthetic.test', config)).rejects.toThrow(
      /verifyOtp rejected the issued token: 429 \(the Auth user it created could not be deleted: 500\)/
    )
  })

  it('keeps the Auth user of a created account', async () => {
    fetchMock.mockResolvedValue(
      Response.json(
        {
          userId: 'user-1',
          age: 35,
          accountStatus: 'active',
          guardianConsentRequired: false,
        },
        { status: 201 }
      )
    )
    await expect(
      signUpVerifiedMember({
        apiBaseUrl: 'http://api.invalid',
        email: 'a@synthetic.test',
        birthdate: '1990-01-01',
        config,
      })
    ).resolves.toMatchObject({ userId: 'user-1', authUserId: AUTH_ID })
    expect(auth.deleteUser).not.toHaveBeenCalled()
    expect(JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as string)).toEqual({
      birthdate: '1990-01-01',
    })
  })
})
