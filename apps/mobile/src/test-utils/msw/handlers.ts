import { http, HttpResponse } from 'msw'
import { unloggedWearFixture } from '@couture/api-client/testing/wear-log-fixtures'
import type { z } from 'zod'
import {
  TRIPS_PATH,
  closetInsightsResponseSchema,
  allocateCommunityPostResponseSchema,
  communityFeedResponseSchema,
  communityCommentsResponseSchema,
  communityCommentSubmissionsResponseSchema,
  communityPostResponseSchema,
  communityReactionSpotlightResponseSchema,
  publishCommunityPostResponseSchema,
  reportCommunityPostResponseSchema,
  styleProfileResponseSchema,
  tripListResponseSchema,
  photoAiConsentResponseSchema,
  wearLogStatusInputSchema,
  withdrawCommunityPostResponseSchema,
  type CommunityFeedItem,
} from '@couture/api-client/contracts/http'

/**
 * Serves a fixture only after the contract's own response schema accepts it, so a
 * fixture that drifts from the contract fails the request loudly instead of
 * teaching a suite a wire shape the server never sends.
 */
function communityJson<Schema extends z.ZodTypeAny>(
  schema: Schema,
  payload: z.input<Schema>
) {
  return HttpResponse.json(schema.parse(payload) as unknown as Record<string, unknown>)
}

/** One published post, shared by the single-post read and the publish response. */
const mockCommunityFeedItem: CommunityFeedItem = {
  id: 'mock-community-post-id',
  caption: 'Layered wool over a merino base for a damp commute.',
  altText: 'A charcoal wool coat over a cream knit, with black ankle boots.',
  climateBand: 'temperate_wet',
  imageAccess: {
    url: 'https://storage.local/community/mock-community-post-id.jpg',
    expiresAt: new Date(Date.now() + 3600000).toISOString(),
  },
  publishedAt: new Date().toISOString(),
  createdAt: new Date().toISOString(),
  status: 'published',
  challengeId: null,
  author: { displayName: 'Style Explorer 4F2A', isSelf: false },
}

const MOCK_FORECAST_START_MS = Date.parse('2026-07-24T17:00:00.000Z')

const generateMockHourly = () => {
  const hourly = []
  for (let i = 0; i < 48; i++) {
    hourly.push({
      forecastAt: new Date(MOCK_FORECAST_START_MS + i * 3600000).toISOString(),
      temperature: 20 + Math.sin(i / 4) * 5,
      feelsLike: 20 + Math.sin(i / 4) * 5,
      precipitationProbability: 0.1,
      precipitationAmount: 0,
      windSpeed: 5,
      windGust: null,
      condition: 'clear' as const,
      providerWeatherCode: '1000',
    })
  }
  return hourly
}

/**
 * Story 5.1: the affiliate block the morning card is eligible for. Only the
 * morning outfit carries one, so the same default fixture exercises both the
 * eligible render and the `shopThisLook: null` render, and a scenario toggle
 * moves between them.
 */
export const mockShopThisLook = {
  partnerId: 'sample-partner',
  partnerDisplayName: 'Sample Partner',
  offerId: 'offer-morning-outerwear',
  offerTitle: 'Rain-ready trench coats',
  garmentCategory: 'outerwear' as const,
}

export const mockAffiliateRedirectUrl =
  'https://partner.couturecast.test/go?token=mock-click-token'

/**
 * Story 5.2: subscription fixtures for both variants of the wire union. The
 * default handler serves `none`; suites that need an entitled state override
 * per test with `server.use(...)`.
 */
export const mockSubscriptionNone = {
  data: {
    status: 'none' as const,
    store: null,
    productId: null,
    willRenew: null,
    currentPeriodEnd: null,
    syncedAt: null,
    purchasesEnabled: true,
  },
}

export const mockSubscriptionActive = {
  data: {
    status: 'active' as const,
    store: 'app_store' as const,
    productId: 'premium_monthly',
    willRenew: true,
    currentPeriodEnd: '2026-09-12T00:00:00.000Z',
    syncedAt: '2026-08-12T00:00:00.000Z',
    purchasesEnabled: true,
  },
}

/**
 * Story 5.3: premium theme fixtures. The default handler serves the state a
 * non-entitled reader gets — Default palette, gallery locked — because that is
 * what every suite that does not care about palettes should see. Suites that
 * need an entitled reader override per test with `server.use(...)`.
 */
export const mockPremiumThemeLocked = {
  data: {
    theme: null,
    isEntitled: false,
    themesEnabled: true,
  },
}

export const mockPremiumThemeEntitled = {
  data: {
    theme: null,
    isEntitled: true,
    themesEnabled: true,
  },
}

export const mockRitualResponse = {
  data: {
    weather: {
      locationKey: 'test-location-key',
      latitude: 37.7749,
      longitude: -122.4194,
      timezone: 'America/Los_Angeles',
      provider: 'openweather' as const,
      providerUpdatedAt: '2026-07-22T00:00:00.000Z',
      fetchedAt: '2026-07-22T00:00:00.000Z',
      current: {
        temperature: 21,
        condition: 'clear' as const,
      },
      hourly: generateMockHourly(),
      alerts: [],
    },
    outfits: [
      {
        id: 'morning-outfit-id',
        scenario: 'morning' as const,
        garmentIds: ['sample:g:trench-coat', 'sample:g:chinos'],
        reasoningBadges: [
          {
            key: 'breeze-guard',
            label: 'Breeze Guard',
            bullets: [
              'Wind gusts up to 15mph are expected.',
              'Layering with a trench coat adds wind protection.',
            ],
          },
        ],
        comfortNotes: 'Mild morning with gentle winds. Trench coat recommended.',
        shopThisLook: mockShopThisLook,
      },
      {
        id: 'midday-outfit-id',
        scenario: 'midday' as const,
        garmentIds: ['sample:g:cotton-tee', 'sample:g:chinos'],
        reasoningBadges: [],
        comfortNotes: 'Warm and sunny midday. Light tee is perfect.',
        shopThisLook: null,
      },
      {
        id: 'evening-outfit-id',
        scenario: 'evening' as const,
        garmentIds: ['sample:g:merino-sweater', 'sample:g:chinos'],
        reasoningBadges: [],
        comfortNotes: 'Cool evening ahead. Sweater recommended.',
        shopThisLook: null,
      },
    ],
    badges: ['breeze-guard'],
  },
}

const localizedOutfits: Record<string, typeof mockRitualResponse.data.outfits> = {
  'tr-TR': [
    {
      id: 'morning-outfit-id',
      scenario: 'morning',
      garmentIds: ['sample:g:trench-coat', 'sample:g:chinos'],
      reasoningBadges: [
        {
          key: 'breeze-guard',
          label: 'Rüzgarlık',
          bullets: [
            '15mph hıza ulaşan rüzgar bekleniyor.',
            'Trençkot giymek rüzgardan koruma sağlayacaktır.',
          ],
        },
      ],
      comfortNotes: 'Hafif rüzgarlı serin sabah. Trençkot önerilir.',
      shopThisLook: mockShopThisLook,
    },
    {
      id: 'midday-outfit-id',
      scenario: 'midday',
      garmentIds: ['sample:g:cotton-tee', 'sample:g:chinos'],
      reasoningBadges: [],
      comfortNotes: 'Sıcak ve güneşli öğle vakti. Hafif tişört mükemmeldir.',
      shopThisLook: null,
    },
    {
      id: 'evening-outfit-id',
      scenario: 'evening',
      garmentIds: ['sample:g:merino-sweater', 'sample:g:chinos'],
      reasoningBadges: [],
      comfortNotes: 'Serin akşam. Kazak önerilir.',
      shopThisLook: null,
    },
  ],
  'es-419': [
    {
      id: 'morning-outfit-id',
      scenario: 'morning',
      garmentIds: ['sample:g:trench-coat', 'sample:g:chinos'],
      reasoningBadges: [
        {
          key: 'breeze-guard',
          label: 'Cortaviento',
          bullets: [
            'Se esperan ráfagas de viento de hasta 15 mph.',
            'Capa cortaviento recomendada para protegerse del viento.',
          ],
        },
      ],
      comfortNotes: 'Mañana templada con vientos suaves. Gabardina recomendada.',
      shopThisLook: mockShopThisLook,
    },
    {
      id: 'midday-outfit-id',
      scenario: 'midday',
      garmentIds: ['sample:g:cotton-tee', 'sample:g:chinos'],
      reasoningBadges: [],
      comfortNotes: 'Mediodía cálido y soleado. Camiseta ligera es perfecta.',
      shopThisLook: null,
    },
    {
      id: 'evening-outfit-id',
      scenario: 'evening',
      garmentIds: ['sample:g:merino-sweater', 'sample:g:chinos'],
      reasoningBadges: [],
      comfortNotes: 'Noche fresca por delante. Suéter recomendado.',
      shopThisLook: null,
    },
  ],
  'fr-CA': [
    {
      id: 'morning-outfit-id',
      scenario: 'morning',
      garmentIds: ['sample:g:trench-coat', 'sample:g:chinos'],
      reasoningBadges: [
        {
          key: 'breeze-guard',
          label: 'Coupe-vent',
          bullets: [
            'Des rafales de vent allant jusqu’à 15 mph sont attendues.',
            'Un imperméable apporte une protection contre le vent.',
          ],
        },
      ],
      comfortNotes: 'Matinée douce avec vent léger. Imperméable recommandé.',
      shopThisLook: mockShopThisLook,
    },
    {
      id: 'midday-outfit-id',
      scenario: 'midday',
      garmentIds: ['sample:g:cotton-tee', 'sample:g:chinos'],
      reasoningBadges: [],
      comfortNotes: 'Midi chaud et ensoleillé. Un T-shirt léger est parfait.',
      shopThisLook: null,
    },
    {
      id: 'evening-outfit-id',
      scenario: 'evening',
      garmentIds: ['sample:g:merino-sweater', 'sample:g:chinos'],
      reasoningBadges: [],
      comfortNotes: 'Soirée fraîche à venir. Chandail recommandé.',
      shopThisLook: null,
    },
  ],
  'de-DE': [
    {
      id: 'morning-outfit-id',
      scenario: 'morning',
      garmentIds: ['sample:g:trench-coat', 'sample:g:chinos'],
      reasoningBadges: [
        {
          key: 'breeze-guard',
          label: 'Windschutz',
          bullets: [
            'Windböen von bis zu 15 mph werden erwartet.',
            'Das Tragen eines Trenchcoats bietet Windschutz.',
          ],
        },
      ],
      comfortNotes: 'Milder Morgen mit leichtem Wind. Trenchcoat empfohlen.',
      shopThisLook: mockShopThisLook,
    },
    {
      id: 'midday-outfit-id',
      scenario: 'midday',
      garmentIds: ['sample:g:cotton-tee', 'sample:g:chinos'],
      reasoningBadges: [],
      comfortNotes: 'Warmer und sonniger Mittag. Ein leichtes T-Shirt ist perfekt.',
      shopThisLook: null,
    },
    {
      id: 'evening-outfit-id',
      scenario: 'evening',
      garmentIds: ['sample:g:merino-sweater', 'sample:g:chinos'],
      reasoningBadges: [],
      comfortNotes: 'Kühler Abend steht bevor. Pullover empfohlen.',
      shopThisLook: null,
    },
  ],
  'it-IT': [
    {
      id: 'morning-outfit-id',
      scenario: 'morning',
      garmentIds: ['sample:g:trench-coat', 'sample:g:chinos'],
      reasoningBadges: [
        {
          key: 'breeze-guard',
          label: 'Strato antivento',
          bullets: [
            'Previste raffiche di vento fino a 15 mph.',
            'Uno strato aggiuntivo con un trench offre protezione dal vento.',
          ],
        },
      ],
      comfortNotes: 'Mattina mite con vento leggero. Consigliato trench.',
      shopThisLook: mockShopThisLook,
    },
    {
      id: 'midday-outfit-id',
      scenario: 'midday',
      garmentIds: ['sample:g:cotton-tee', 'sample:g:chinos'],
      reasoningBadges: [],
      comfortNotes: 'Mezzogiorno caldo e soleggiato. T-shirt leggera ideale.',
      shopThisLook: null,
    },
    {
      id: 'evening-outfit-id',
      scenario: 'evening',
      garmentIds: ['sample:g:merino-sweater', 'sample:g:chinos'],
      reasoningBadges: [],
      comfortNotes: 'Serata fresca in arrivo. Consigliato maglione.',
      shopThisLook: null,
    },
  ],
}

export const handlers = [
  http.get(`*${TRIPS_PATH}`, () =>
    HttpResponse.json(tripListResponseSchema.parse({ data: [] }))
  ),
  http.get('*/api/v1/privacy/photo-ai-consent', () =>
    HttpResponse.json(
      photoAiConsentResponseSchema.parse({
        data: { externalProcessingEnabled: false, grants: [] },
      })
    )
  ),
  http.post('*/api/v1/personalization/look-ideas', () =>
    HttpResponse.json({ data: null })
  ),
  http.get('*/api/v1/personalization/style-profile', () =>
    HttpResponse.json(
      styleProfileResponseSchema.parse({
        data: { mood: null, palette: null, texture: null, fit: null, avoid: [] },
      })
    )
  ),
  // Story 6.6: by default the viewer has no spotlight cohort, so every screen
  // suite renders the compact empty module unless a test serves its own page.
  http.get('*/api/v1/community/spotlight', () =>
    communityJson(communityReactionSpotlightResponseSchema, {
      data: { level: 'none', label: null, items: [], nextCursor: null },
    })
  ),
  http.get('*/api/v1/community/posts/:postId/comments', () =>
    communityJson(communityCommentsResponseSchema, {
      data: { items: [], nextCursor: null, snapshot: 0, hasNewer: false },
    })
  ),
  http.get('*/api/v1/community/posts/:postId/comment-submissions', () =>
    communityJson(communityCommentSubmissionsResponseSchema, {
      data: { items: [], nextCursor: null },
    })
  ),
  // Story CC-7.2: default empty saved-looks list for suites that mount Closet or Home.
  http.get('*/api/v1/wardrobe/saved-looks', () =>
    HttpResponse.json({
      data: [],
      total: 0,
      limit: 50,
      offset: 0,
    })
  ),
  http.get('*/api/v1/wardrobe/closet-insights', () =>
    HttpResponse.json(
      closetInsightsResponseSchema.parse({
        data: {
          activeGarmentCount: 0,
          wornGarmentCount: 0,
          usagePercent: null,
          mostWorn: [],
          notWorn: [],
        },
      })
    )
  ),
  http.post('*/api/v1/wardrobe/wear-log/status', async ({ request }) =>
    HttpResponse.json(
      unloggedWearFixture(wearLogStatusInputSchema.parse(await request.json()))
    )
  ),
  http.get('*/api/health', () =>
    HttpResponse.json({
      status: 'ok',
      service: 'couturecast-api',
      environment: 'test',
      gitSha: 'test-git-sha',
      gitBranch: 'test-git-branch',
      timestamp: '2026-04-09T00:00:00.000Z',
    })
  ),
  http.get('*/api/v1/ritual', ({ request }) => {
    const locale = new URL(request.url).searchParams.get('locale') || 'en-US'
    const localizedList = localizedOutfits[locale] || mockRitualResponse.data.outfits

    return HttpResponse.json({
      data: {
        ...mockRitualResponse.data,
        outfits: localizedList,
      },
    })
  }),
  http.get('*/api/v1/commerce/preferences', () =>
    HttpResponse.json({ data: { affiliateCtasEnabled: true } })
  ),
  http.put('*/api/v1/commerce/preferences', async ({ request }) => {
    const body = (await request.json()) as { affiliateCtasEnabled?: boolean }
    // Echoes the stored state back, matching the real endpoint: an unchanged
    // value still returns 200 with the current value so the response is uniform.
    return HttpResponse.json({
      data: { affiliateCtasEnabled: body.affiliateCtasEnabled ?? true },
    })
  }),
  http.post('*/api/v1/commerce/affiliate/clicks', () =>
    HttpResponse.json(
      { data: { redirectUrl: mockAffiliateRedirectUrl } },
      { status: 201 }
    )
  ),
  http.get('*/api/v1/commerce/subscription', () =>
    HttpResponse.json(mockSubscriptionNone)
  ),
  http.post('*/api/v1/commerce/subscription/refresh', () =>
    HttpResponse.json(mockSubscriptionNone)
  ),
  http.get('*/api/v1/commerce/premium/theme', () =>
    HttpResponse.json(mockPremiumThemeLocked)
  ),
  http.put('*/api/v1/commerce/premium/theme', async ({ request }) => {
    const body = (await request.json()) as { theme?: string | null }
    return HttpResponse.json({
      data: { ...mockPremiumThemeEntitled.data, theme: body.theme ?? null },
    })
  }),
  http.get('*/api/v1/alerts/preferences', () =>
    HttpResponse.json({
      data: {
        preferences: {
          pushEnabled: true,
          quietHoursEnabled: false,
          quietHoursStart: '22:00',
          quietHoursEnd: '07:00',
          timezone: 'America/Los_Angeles',
        },
        rules: [],
      },
    })
  ),
  /**
   * Story 6.1. Every community fixture is parsed by the contract's own response
   * schema before it is served. The previous handlers answered
   * `{ data: { success: true } }` for report and withdraw where the contract is
   * `trackedResponseSchema` (`{ tracked: true }`), so any test built on them
   * would have passed against a shape the server never sends. `communityJson`
   * makes that class of drift a loud failure at request time instead.
   */
  http.get('*/api/v1/community/feed', () =>
    communityJson(communityFeedResponseSchema, {
      data: {
        items: [],
        authorStates: [],
        nextCursor: null,
        mode: 'auto',
        viewerBand: 'temperate_dry',
        bandResolved: true,
        bandUnresolvedReason: null,
        experimentVariant: 'auto',
        activeChallenge: null,
      },
    })
  ),
  http.get('*/api/v1/community/posts/:postId', ({ params }) =>
    params.postId === mockCommunityFeedItem.id
      ? communityJson(communityPostResponseSchema, { data: mockCommunityFeedItem })
      : HttpResponse.json(
          { statusCode: 404, message: 'Community post not found.', error: 'Not Found' },
          { status: 404 }
        )
  ),
  /**
   * The object store the allocate fixture points at. `vitest.setup.ts` bypasses
   * unhandled requests, so without this the real PUT leaves the test runner and
   * fails on DNS, which the client correctly reports as `upload_failed`. The
   * production code no longer has a test-hostname escape hatch, so the mock has
   * to answer instead.
   */
  http.put(
    'https://mock-upload.test/upload',
    () => new HttpResponse(null, { status: 200 })
  ),
  http.post('*/api/v1/community/posts/allocate', () =>
    communityJson(allocateCommunityPostResponseSchema, {
      data: {
        postId: 'mock-allocated-post-id',
        uploadSessionId: 'mock-upload-session-id',
        uploadUrl: 'https://mock-upload.test/upload',
        uploadToken: 'mock-token',
        requiredHeaders: { 'content-type': 'image/jpeg' },
        expiresAt: new Date(Date.now() + 3600000).toISOString(),
        altTextSuggestion: 'A layered outfit photographed against a plain wall.',
        altTextSuggestionLocale: 'en-US',
      },
    })
  ),
  http.post('*/api/v1/community/posts/publish', () =>
    communityJson(publishCommunityPostResponseSchema, {
      data: {
        ...mockCommunityFeedItem,
        id: 'mock-published-post-id',
        status: 'pending_review',
        publishedAt: null,
        author: { displayName: 'You', isSelf: true },
      },
    })
  ),
  http.post('*/api/v1/community/posts/:postId/report', () =>
    communityJson(reportCommunityPostResponseSchema, { tracked: true })
  ),
  http.post('*/api/v1/community/posts/:postId/withdraw', () =>
    communityJson(withdrawCommunityPostResponseSchema, { tracked: true })
  ),
]
