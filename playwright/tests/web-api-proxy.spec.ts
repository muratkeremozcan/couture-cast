// Learning path Step 7: CI and CD automated quality gates.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-7-ci-and-cd-automated-quality-gates
import type { TestInfo } from '@playwright/test'
import { test, expect } from '../support/fixtures/merged-fixtures'
import { VERCEL_BYPASS_STATE_PATH } from '../global-setup-vercel-bypass'

/** Only the preview web origin is protected; elsewhere the context starts empty. */
const contextOptions = (testInfo: TestInfo) =>
  testInfo.project.metadata?.environment === 'preview'
    ? { storageState: VERCEL_BYPASS_STATE_PATH }
    : {}

/**
 * The web app calls the API through its own origin: next.config.ts rewrites `/api/v1/*` to
 * the API base its build environment names. Production shipped with no such variable on
 * 2026-11-11, so every API call from the site, signup included, answered 404 from the web
 * origin while each app's health check stayed green. These two calls reach the API only
 * through that path, need no account, and write nothing.
 *
 * A preview web deployment reaches its API through its own proxy route instead
 * (apps/web/src/lib/preview-api-proxy.ts), because the preview API sits behind deployment
 * protection and a rewrite cannot add the bypass header. The preview deploy job points the
 * couture-cast-api-preview.vercel.app alias at the API preview it provides and keeps the web
 * project's PREVIEW_API_BASE_URL and PREVIEW_API_PROTECTION_BYPASS_SECRET set
 * (scripts/vercel-preview-deploy.mjs). On preview the web origin itself is protected too, so
 * the context carries the web deployment's bypass cookie from global setup and nothing else.
 *
 * Each call uses its own request context, so no inherited bearer or service-role header turns
 * the missing-token path into something else, and each asserts the API's own error body, so
 * a 401 or 400 from anything in front of the API cannot pass.
 */
test.describe('Web origin forwards the API', () => {
  test('WEB-PROXY-01 an unauthenticated API read answers 401 from the API, never 404 @deployed-smoke', async ({
    playwright,
    baseURL,
  }, testInfo) => {
    const request = await playwright.request.newContext(contextOptions(testInfo))
    try {
      const origin = new URL(baseURL ?? 'http://localhost:3005').origin
      const response = await request.get(`${origin}/api/v1/commerce/premium/access`)
      expect(response.status()).toBe(401)
      expect(await response.json()).toEqual({
        statusCode: 401,
        error: 'Unauthorized',
        message: 'Missing or invalid bearer token',
      })
    } finally {
      await request.dispose()
    }
  })

  test('WEB-PROXY-02 an invalid signup answers 400 from the API validator, never 404', async ({
    playwright,
    baseURL,
  }, testInfo) => {
    const request = await playwright.request.newContext(contextOptions(testInfo))
    try {
      const origin = new URL(baseURL ?? 'http://localhost:3005').origin
      // Story 8.1: signup is the verified finish step. The route checks that a bearer is present,
      // then validates the body before it verifies the bearer, so an empty body with a
      // placeholder bearer answers the validator's 400 and nothing is verified or written.
      const response = await request.post(`${origin}/api/v1/auth/signup/federated`, {
        headers: { authorization: 'Bearer web-proxy-probe' },
        data: {},
      })
      expect(response.status()).toBe(400)
      expect(await response.json()).toEqual({
        statusCode: 400,
        error: 'Bad Request',
        message: 'Invalid signup payload',
      })
    } finally {
      await request.dispose()
    }
  })
})
