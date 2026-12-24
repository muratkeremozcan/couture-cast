// Only emit fixed labels. Route parameters and queries stay out of canary artifacts.
const shellReads = new Map([
  ['ritual', 'ritual'],
  ['ritual/weather', 'weather'],
  ['locations', 'locations'],
  ['wardrobe/saved-looks', 'saved-looks'],
  ['events/poll', 'events-poll'],
  ['community/feed', 'community-feed'],
  ['community/events', 'community-events'],
  ['community/notification-preferences', 'notification-preferences'],
  ['community/spotlight', 'community-spotlight'],
  ['privacy/photo-ai-consent', 'photo-ai-consent'],
  ['user/profile', 'profile'],
  ['wardrobe/onboarding', 'onboarding'],
  ['wardrobe/garments', 'garments'],
  ['wardrobe/closet-insights', 'closet-insights'],
  ['wardrobe/imports/sources', 'import-sources'],
  ['commerce/preferences', 'commerce-preferences'],
  ['commerce/subscription', 'subscription'],
  ['commerce/premium/access', 'premium-access'],
  ['commerce/premium/theme', 'premium-theme'],
  ['wardrobe/silhouette', 'silhouette'],
  ['commerce/premium/planner', 'planner'],
  ['commerce/premium/trips', 'trips'],
])
const shellPosts = new Map([
  ['community/targets/resolve', 'community-resolve'],
  ['personalization/look-ideas', 'look-ideas'],
  ['wardrobe/wear-log/status', 'wear-log-status'],
])

export function shellApiRead(pathname: string, method: string): string | null {
  const path = pathname.replace(/^.*\/api\/v1\//, '')
  if (method === 'POST') {
    return (
      shellPosts.get(path) ??
      (/^community\/posts\/[^/]+\/opened$/.test(path) ? 'community-opened' : null)
    )
  }
  if (method !== 'GET') return null
  if (/^community\/posts\/[^/]+\/comments$/.test(path)) return 'community-comments'
  if (/^community\/posts\/[^/]+\/comment-submissions$/.test(path))
    return 'community-comment-submissions'
  if (/^wardrobe\/[^/]+\/capsules$/.test(path)) return 'capsules'
  if (/^wardrobe\/saved-looks\/[^/]+$/.test(path)) return 'saved-look'
  return shellReads.get(path) ?? null
}

export function looksCanaryApiRoute(pathname: string, method: string): string {
  const route = shellApiRead(pathname, method)
  if (route) return route
  if (method === 'GET' && /^\/api\/v1\/weather\/[^/]+$/.test(pathname)) return 'weather'
  return 'other-api'
}
