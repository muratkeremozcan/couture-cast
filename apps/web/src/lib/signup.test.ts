// Story 8.1: signup sends only the birthdate, with the bearer of the verified identity; the
// address comes from that identity, and no request goes to an unauthenticated route.
import { http, HttpResponse } from 'msw'
import { describe, expect, it, vi } from 'vitest'
import { useMswHandlers } from '../test-utils/msw/runtime'
import {
  FederatedSignupError,
  fetchWebFederatedSignupStatus,
  submitWebFederatedSignup,
} from './signup'

describe('verified-identity signup client', () => {
  it('posts only the birthdate with the verified bearer and returns the account', async () => {
    const seen = vi.fn<(body: unknown, authorization: string | null) => void>()
    useMswHandlers(
      http.post('*/api/v1/auth/signup/federated', async ({ request }) => {
        seen(await request.json(), request.headers.get('authorization'))
        return HttpResponse.json(
          {
            userId: 'user-1',
            age: 14,
            accountStatus: 'pending_guardian_consent',
            guardianConsentRequired: true,
          },
          { status: 201 }
        )
      })
    )

    await expect(
      submitWebFederatedSignup('verified-token', { birthdate: '2012-04-15' })
    ).resolves.toEqual({
      userId: 'user-1',
      age: 14,
      accountStatus: 'pending_guardian_consent',
      guardianConsentRequired: true,
    })
    expect(seen).toHaveBeenCalledWith(
      { birthdate: '2012-04-15' },
      'Bearer verified-token'
    )
  })

  it('refuses to send an address in the body', async () => {
    const fetchImpl = vi.fn<typeof fetch>()

    await expect(
      submitWebFederatedSignup(
        'verified-token',
        { birthdate: '2012-04-15', email: 'other@example.test' } as never,
        fetchImpl
      )
    ).rejects.toThrow()
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('carries the underage refusal code so the client never reads copy', async () => {
    useMswHandlers(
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

    const failure = await submitWebFederatedSignup('verified-token', {
      birthdate: '2016-04-15',
    }).catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(FederatedSignupError)
    expect(failure).toMatchObject({ status: 403, code: 'underage' })
  })

  it('reads needs_birthdate for a verified address with no account', async () => {
    useMswHandlers(
      http.get('*/api/v1/auth/signup/federated', () =>
        HttpResponse.json({ status: 'needs_birthdate' })
      )
    )

    await expect(fetchWebFederatedSignupStatus('verified-token')).resolves.toEqual({
      status: 'needs_birthdate',
    })
  })
})
