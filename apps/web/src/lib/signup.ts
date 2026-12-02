import {
  federatedSignupForbiddenSchema,
  federatedSignupInputSchema,
  federatedSignupStatusResponseSchema,
  signupResponseSchema,
  type FederatedSignupInput,
  type FederatedSignupRefusalCode,
  type FederatedSignupStatusResponse,
  type SignupResponse,
} from '@couture/api-client/contracts/http'
import { resolveWebApiBaseUrl } from './api-client'

/**
 * Story 6.17 D3, Story 8.1: the signup endpoints. Each carries the Supabase bearer of a
 * verified identity (an email code or Google) with no app account yet; the address comes from
 * that identity.
 */
export class FederatedSignupError extends Error {
  override name = 'FederatedSignupError'
  constructor(
    readonly status: number,
    message: string,
    /** The 403 refusal code (`underage`, `federated_guardian_minor`); clients branch on it. */
    readonly code?: FederatedSignupRefusalCode
  ) {
    super(message)
  }
}

async function readFederatedError(response: Response) {
  let body: unknown
  try {
    body = await response.json()
  } catch {
    body = null
  }
  const refusal = federatedSignupForbiddenSchema.safeParse(body)
  const message =
    body &&
    typeof body === 'object' &&
    'message' in body &&
    typeof body.message === 'string'
      ? body.message
      : `Signup failed with status ${response.status}`
  return new FederatedSignupError(
    response.status,
    message,
    refusal.success ? refusal.data.code : undefined
  )
}

async function federatedRequest(
  method: 'GET' | 'POST' | 'DELETE',
  accessToken: string,
  body: unknown,
  fetchImpl: typeof fetch
) {
  const response = await fetchImpl(
    `${resolveWebApiBaseUrl()}/api/v1/auth/signup/federated`,
    {
      method,
      headers: {
        authorization: `Bearer ${accessToken}`,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(15_000),
    }
  )
  if (!response.ok) throw await readFederatedError(response)
  return response
}

export async function fetchWebFederatedSignupStatus(
  accessToken: string,
  fetchImpl: typeof fetch = fetch
): Promise<FederatedSignupStatusResponse> {
  const response = await federatedRequest('GET', accessToken, undefined, fetchImpl)
  return federatedSignupStatusResponseSchema.parse(await response.json())
}

export async function submitWebFederatedSignup(
  accessToken: string,
  input: FederatedSignupInput,
  fetchImpl: typeof fetch = fetch
): Promise<SignupResponse> {
  const payload = federatedSignupInputSchema.parse(input)
  const response = await federatedRequest('POST', accessToken, payload, fetchImpl)
  return signupResponseSchema.parse(await response.json())
}

export async function abandonWebFederatedSignup(
  accessToken: string,
  fetchImpl: typeof fetch = fetch
): Promise<void> {
  await federatedRequest('DELETE', accessToken, undefined, fetchImpl)
}
