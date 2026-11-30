import { test, expect } from '../../support/fixtures/merged-fixtures'
import {
  resolveApiBaseUrl,
  authHeaders,
  skipSyntheticAuthInProd,
} from '../../support/helpers/api-test'
import {
  eventsPollInvalidSinceResponseSchema,
  eventsPollResponseSchema,
} from '@couture/api-client/contracts/http'

const POLL_PATH = '/api/v1/events/poll'

type TypedResponse = {
  status: number
  body: { events: unknown[]; nextSince: string | null; error?: string }
}

test.describe('Realtime poll API', () => {
  // Every test here authenticates with a synthetic token.
  test.beforeEach(({}, testInfo) => skipSyntheticAuthInProd(testInfo))

  test('[P1] poll returns events array and nextSince shape @deployed-smoke', async ({
    apiRequest,
    validateSchema,
  }, testInfo) => {
    const baseUrl = resolveApiBaseUrl(testInfo, {
      overrideEnvVar: 'LIVE_POLL_BASE_URL',
      fallback: 'http://localhost:4000',
    })

    const { status, body } = (await apiRequest({
      method: 'GET',
      path: POLL_PATH,
      baseUrl,
      headers: authHeaders('poll-test-user', 'admin'),
      uiMode: true,
    })) as TypedResponse
    expect(status).toBe(200)

    await validateSchema(eventsPollResponseSchema, body)
    expect(Array.isArray(body.events)).toBe(true)
    expect(typeof body.nextSince === 'string' || body.nextSince === null).toBe(true)
  })

  test('[P2] poll rejects invalid since timestamp', async ({
    apiRequest,
    validateSchema,
  }, testInfo) => {
    const baseUrl = resolveApiBaseUrl(testInfo, {
      overrideEnvVar: 'LIVE_POLL_BASE_URL',
      fallback: 'http://localhost:4000',
    })

    const pollUrl = `${POLL_PATH}?since=not-a-date`

    const { status, body } = (await apiRequest({
      method: 'GET',
      path: pollUrl,
      baseUrl,
      headers: authHeaders('poll-test-user', 'admin'),
      uiMode: true,
    })) as TypedResponse
    expect(status).toBe(200)

    await validateSchema(eventsPollInvalidSinceResponseSchema, body)
    expect(body.events).toEqual([])
    expect(body.nextSince).toBeNull()
    expect(body.error).toBe('Invalid since timestamp')
  })
})
