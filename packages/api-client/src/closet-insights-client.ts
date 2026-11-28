import { closetInsightsResponseSchema } from './contracts/http/closet-insights'
import type { GarmentItemContract } from './contracts/http/wardrobe'
import { ResponseError, type WardrobeApi } from './generated'
import { withRequestDeadline } from './request-deadline'

export async function readClosetInsights(
  api: Pick<WardrobeApi, 'getClosetInsights'>,
  acceptLanguage: string,
  signal: AbortSignal
) {
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  const response = await withRequestDeadline(10_000, [signal], (requestSignal) =>
    api.getClosetInsights({ timeZone, acceptLanguage }, { signal: requestSignal })
  )
  return closetInsightsResponseSchema.parse(response).data
}

export function isClosetInsightsDenied(error: unknown): boolean {
  return error instanceof ResponseError && [401, 403].includes(error.response.status)
}

/** Invalidates the summary when the app's committed ready inventory changes. */
export function closetInsightsInventoryKey(
  garments: readonly GarmentItemContract[]
): string {
  const readyIds = garments.filter(({ status }) => status === 'ready').map(({ id }) => id)
  return JSON.stringify(readyIds.sort())
}
