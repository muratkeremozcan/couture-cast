// Learning path Step 7: CI and CD automated quality gates.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-7-ci-and-cd-automated-quality-gates
// Learning path Step 12: Cross-surface E2E confidence.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-12-cross-surface-e2e-confidence
import { test, expect } from '../support/fixtures/merged-fixtures'

// The web preview can serve an earlier commit with the same web inputs when its build was
// ignored (scripts/vercel-preview-target.mjs); EXPECTED_WEB_SHA names that commit.
const getExpectedSha = () =>
  process.env.EXPECTED_WEB_SHA ||
  (process.env.EXPECTED_SHA ?? process.env.GITHUB_SHA ?? process.env.CI_COMMIT_SHA)

test.describe('Web health metadata @deployed-smoke', () => {
  test('returns status and git metadata', async ({ apiRequest }, testInfo) => {
    const metadata = (testInfo.project.metadata ?? {}) as Record<string, string>
    const fallbackBaseUrl = metadata.baseUrl ?? 'http://localhost:3005'
    const healthEndpoint =
      metadata.healthEndpoint ?? new URL('/api/health', fallbackBaseUrl).toString()

    const healthUrl = new URL(healthEndpoint)
    // Protected previews are reached through the bypass cookie global setup
    // mints. No bypass header here and no `uiMode`: uiMode attaches the request,
    // headers included, to the report, and a header sent from a test is recorded
    // in its trace.
    const vercelBypassToken = process.env.VERCEL_AUTOMATION_BYPASS_SECRET?.trim()

    const response = await apiRequest({
      method: 'GET',
      baseUrl: healthUrl.origin,
      path: healthUrl.pathname + healthUrl.search,
    })

    if (!response || typeof response !== 'object') {
      throw new Error('Health response missing payload')
    }

    const { status, body } = response as { status: number; body: unknown }

    if (status === 401) {
      if (!vercelBypassToken) {
        throw new Error(
          'Health check returned 401 (Vercel Preview is protected). Set VERCEL_AUTOMATION_BYPASS_SECRET in CI to bypass.'
        )
      }
      throw new Error(
        'Health check returned 401 even with VERCEL_AUTOMATION_BYPASS_SECRET set. The bypass cookie from global setup was not accepted.'
      )
    }

    expect(status).toBe(200)

    if (!body || typeof body !== 'object') {
      throw new Error('Health response body missing')
    }

    const payload = body as Record<string, unknown>
    expect(payload.status).toBe('ok')
    expect(typeof payload.gitSha).toBe('string')
    expect((payload.gitSha as string).length).toBeGreaterThan(0)
    expect(payload.gitSha).not.toBe('unknown')
    expect(typeof payload.gitBranch).toBe('string')
    expect(typeof payload.environment).toBe('string')
    expect((payload.environment as string).length).toBeGreaterThan(0)

    if (payload.deployUrl !== undefined) {
      expect(typeof payload.deployUrl).toBe('string')
      expect((payload.deployUrl as string).length).toBeGreaterThan(0)
    }

    const expectedSha = getExpectedSha()
    if (expectedSha) {
      const expectedShort = expectedSha.slice(0, 7)
      const actualShort = (payload.gitSha as string).slice(0, 7)
      expect(actualShort).toBe(expectedShort)
    }
  })
})
