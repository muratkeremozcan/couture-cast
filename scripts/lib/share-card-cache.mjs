// Learning path Step 121: Expo SDK 57 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-121-expo-sdk-57-upgrade
//
// After a save settles, the app must have removed the card from its private cache. A debuggable
// build's cache is read as the app (run-as). Android refuses that for a Release build, whose cache
// only root can read, so a Release save is proven on an emulator image with root (google_apis; a
// Play image has no su).
const CARD = /\/cc68-[^/]*\.png$/

const cacheOf = ({ appId, release }) =>
  release ? `/data/user/0/${appId}/cache/share-cards` : 'cache/share-cards'

/** The device shell command that lists the cache of this app. */
export const cacheListingCommand = ({ appId, release }) => [
  ...(release ? ['su', '0'] : ['run-as', appId]),
  'find',
  cacheOf({ appId, release }),
]

/**
 * Throws unless the listing shows the app's share-card cache with no card in it. It starts with the
 * directory itself, so an empty answer, or one that shows anything else, is a failed read.
 */
export function assertCacheListingEmpty(listing, { appId, release }) {
  const directory = cacheOf({ appId, release })
  const lines = listing.split(/\r?\n/).filter(Boolean)
  if (
    lines[0] !== directory ||
    lines.some((line, at) => at > 0 && !line.startsWith(`${directory}/`))
  )
    throw new Error('share_card_cache_unreadable')
  if (lines.some((line) => CARD.test(line)))
    throw new Error('settled_feature_cache_not_cleaned')
}

/**
 * Reads the cache and checks it. `shell(...args)` runs one device shell command and throws when it
 * exits nonzero. For a script that may block; a test on a connected phone uses the two parts above.
 */
export function assertShareCardCacheEmpty({ shell, appId, release }) {
  const cache = { appId, release }
  assertCacheListingEmpty(shell(...cacheListingCommand(cache)), cache)
}
