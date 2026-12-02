// Story 8.1: signup sends only the birthdate, with the bearer of the verified identity; the
// address comes from that identity, and no request goes to an unauthenticated route.
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { server } from '../test-utils/msw/server'
import {
  FederatedSignupError,
  fetchMobileFederatedSignupStatus,
  submitMobileFederatedSignup,
} from './signup'

describe('verified-identity signup client', () => {
  const originalBaseUrl = process.env.EXPO_PUBLIC_API_BASE_URL

  beforeEach(() => {
    process.env.EXPO_PUBLIC_API_BASE_URL = window.location.origin
  })

  afterEach(() => {
    process.env.EXPO_PUBLIC_API_BASE_URL = originalBaseUrl
  })

  it('posts only the birthdate with the verified bearer and returns the account', async () => {
    const seen = vi.fn<(body: unknown, authorization: string | null) => void>()
    server.use(
      http.post('*/api/v1/auth/signup/federated', async ({ request }) => {
        seen(await request.json(), request.headers.get('authorization'))
        return HttpResponse.json(
          {
            userId: 'user-1',
            age: 30,
            accountStatus: 'active',
            guardianConsentRequired: false,
          },
          { status: 201 }
        )
      })
    )

    await expect(
      submitMobileFederatedSignup('verified-token', { birthdate: '1996-02-29' })
    ).resolves.toEqual({
      userId: 'user-1',
      age: 30,
      accountStatus: 'active',
      guardianConsentRequired: false,
    })
    expect(seen).toHaveBeenCalledWith(
      { birthdate: '1996-02-29' },
      'Bearer verified-token'
    )
  })

  it('refuses to send an address in the body', async () => {
    const fetchImpl = vi.fn()

    await expect(
      submitMobileFederatedSignup(
        'verified-token',
        { birthdate: '1996-02-29', email: 'other@example.test' } as never,
        fetchImpl as unknown as typeof fetch
      )
    ).rejects.toThrow()
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('carries the underage refusal code so the client never reads copy', async () => {
    server.use(
      http.post('*/api/v1/auth/signup/federated', () =>
        HttpResponse.json(
          {
            statusCode: 403,
            error: 'Forbidden',
            message: 'You must be 13 or older.',
            code: 'underage',
          },
          { status: 403 }
        )
      )
    )

    const failure = await submitMobileFederatedSignup('verified-token', {
      birthdate: '2020-01-01',
    }).catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(FederatedSignupError)
    expect(failure).toMatchObject({ status: 403, code: 'underage' })
  })

  it('reads needs_birthdate for a verified address with no account', async () => {
    server.use(
      http.get('*/api/v1/auth/signup/federated', () =>
        HttpResponse.json({ status: 'needs_birthdate' })
      )
    )

    await expect(fetchMobileFederatedSignupStatus('verified-token')).resolves.toEqual({
      status: 'needs_birthdate',
    })
  })
})
