// Learning path Step 89: Closet insights.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-89-closet-insights
import type { PactV4 } from '@pact-foundation/pact'
import { setJsonContent } from '@seontechnologies/pactjs-utils'
import { closetInsightsResponseSchema } from '@couture/api-client/contracts/http'
import { expect } from 'vitest'
import { pactEventHeaders, type CreateClient } from './shared'

export async function verifyClosetInsightsInteraction(
  pact: PactV4,
  createClient: CreateClient
) {
  const timeZone = 'America/Chicago'
  const acceptLanguage = 'de-DE'
  const expected = {
    data: {
      activeGarmentCount: 2,
      wornGarmentCount: 1,
      usagePercent: 50,
      mostWorn: [{ garmentId: 'insights-top', label: 'Oberteil', wearCount: 3 }],
      notWorn: [{ garmentId: 'insights-shoes', label: 'Schuhe' }],
    },
  }
  // Provider endpoint: wardrobe-closet-insights.controller.ts → GET /api/v1/wardrobe/closet-insights
  await pact
    .addInteraction()
    .uponReceiving('a private closet insights read in the member locale')
    .withRequest(
      'GET',
      '/api/v1/wardrobe/closet-insights',
      setJsonContent({
        headers: { ...pactEventHeaders, 'Accept-Language': acceptLanguage },
        query: { timeZone },
      })
    )
    .willRespondWith(
      200,
      setJsonContent({
        headers: { 'Cache-Control': 'private, no-store' },
        body: expected,
      })
    )
    .executeTest(async (server) => {
      const result = await createClient(server).getClosetInsights({
        timeZone,
        acceptLanguage,
      })
      expect(closetInsightsResponseSchema.parse(result)).toEqual(expected)
    })
}
