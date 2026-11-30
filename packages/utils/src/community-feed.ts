import type { ClimateBand } from './climate-band'

export function communityFeedClimate(
  servedMode: 'auto' | 'all' | ClimateBand | null,
  viewerBand: ClimateBand | null,
  bandResolved: boolean
): ClimateBand | null {
  if (servedMode === 'auto') return bandResolved ? viewerBand : null
  return servedMode === 'all' ? null : servedMode
}

type Look = { id: string; climateBand: ClimateBand | null }

export function isPublishedCommunityPhoto(post: {
  status: string
  publishedAt: string | null
}) {
  return post.status === 'published' && post.publishedAt !== null
}

/** Preserve identity through reorder, or take the nearest survivor in the old order. */
export function selectCommunityPhoto(
  rows: readonly { id: string }[],
  activeId: string | null,
  previous: readonly { id: string }[]
): string | null {
  if (activeId === null) return rows[0]?.id ?? null
  const eligible = new Set(rows.map(({ id }) => id))
  if (eligible.has(activeId)) return activeId
  const index = previous.findIndex(({ id }) => id === activeId)
  if (index !== -1) {
    const next = previous.slice(index + 1).find(({ id }) => eligible.has(id))
    if (next) return next.id
    const prior = previous
      .slice(0, index)
      .reverse()
      .find(({ id }) => eligible.has(id))
    if (prior) return prior.id
  }
  return rows[0]?.id ?? null
}

/** Advance only from the anchor of the accepted append, to a newly loaded successor. */
export function appendedCommunityPhoto(
  previous: readonly { id: string }[],
  rows: readonly { id: string }[],
  anchor: string | null
): string | null {
  const index = anchor === null ? -1 : rows.findIndex(({ id }) => id === anchor)
  if (anchor !== null && index === -1) return null
  const loaded = new Set(previous.map(({ id }) => id))
  return rows.slice(index + 1).find(({ id }) => !loaded.has(id))?.id ?? null
}

export function communityPhotoSwipeIntent(
  dx: number,
  dy: number
): 'next' | 'previous' | null {
  if (Math.abs(dx) < 48 || Math.abs(dx) < Math.abs(dy) * 2) return null
  return dx < 0 ? 'next' : 'previous'
}

/** A diagonal or vertical gesture belongs to the containing scroll view. */
export function communityPhotoSwipeYields(dx: number, dy: number): boolean {
  return Math.abs(dy) >= 10 && Math.abs(dx) < Math.abs(dy) * 2
}

/** Keeps server order within each source, letting eligible ranked copies lead. */
export function mergeCommunityLooks<T extends Look, Ranked extends Look>(
  ranked: readonly Ranked[],
  ordinary: readonly T[],
  climate: ClimateBand | null,
  teaserTarget: string | null
): (T | Ranked)[] {
  const shown = new Map<string, T | Ranked>()
  for (const post of ranked) {
    if (
      (climate === null || post.climateBand === climate || post.id === teaserTarget) &&
      !shown.has(post.id)
    )
      shown.set(post.id, post)
  }
  for (const post of ordinary) {
    if (!shown.has(post.id)) {
      shown.set(post.id, post)
    }
  }
  return [...shown.values()]
}
