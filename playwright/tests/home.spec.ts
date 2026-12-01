// Learning path Step 12: Cross-surface E2E confidence.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-12-cross-surface-e2e-confidence
// Step 12 step 2 owner: define the core web and API smoke flows in `playwright/tests/home.spec.ts`, `playwright/tests/web-health-sha.spec.ts`, `playwright/tests/api/auth-moderation-security.spec.ts`, and `playwright/tests/api/auth-signup-age-gate.spec.ts`
import { type AxeResults, type default as axe } from 'axe-core'
import { z } from 'zod'
import { test, expect } from '../support/fixtures/merged-fixtures'

const healthResponseSchema = z.object({
  status: z.string(),
})

test.describe('Web smoke', () => {
  test.use({ authSessionEnabled: false })

  test('guest Today renders with healthy services and passes accessibility scan @deployed-smoke', async ({
    apiRequest,
    page,
    validateSchema,
  }, testInfo) => {
    const metadata = (testInfo.project.metadata ?? {}) as Record<string, string>
    const healthEndpoint =
      metadata.healthEndpoint ??
      new URL('/api/health', metadata.baseUrl ?? 'http://localhost:3005').toString()

    const healthUrl = new URL(healthEndpoint)
    // Protected previews are reached through the bypass cookie global setup mints.
    const healthResponse = await apiRequest<{ status: string }>({
      method: 'GET',
      baseUrl: healthUrl.origin,
      path: healthUrl.pathname,
    })
    expect(healthResponse.status).toBe(200)

    await validateSchema(healthResponseSchema, healthResponse.body, {
      shape: { status: 'ok' },
    })

    // Signed out: the events poll requires an account, so none is sent.
    await page.goto('/')

    await expect(page.getByTestId('guest-preview-entry')).toBeVisible()
    await expect(
      page.getByRole('link', { name: 'Show me looks', exact: true })
    ).toHaveCount(1)
    await expect(page.getByTestId('primary-nav')).toBeVisible()
    await expect(page.getByTestId('health-indicator')).toHaveCount(0)

    await page.addScriptTag({ path: require.resolve('axe-core') })

    const accessibilityScan = await page.evaluate<AxeResults>(async () => {
      const axeInstance = (window as typeof window & { axe: typeof axe }).axe
      return axeInstance.run(document.body, {
        runOnly: {
          type: 'tag',
          values: ['wcag2a', 'wcag2aa'],
        },
      })
    })

    expect(accessibilityScan.violations, 'axe accessibility violations').toEqual([])
  })
})
