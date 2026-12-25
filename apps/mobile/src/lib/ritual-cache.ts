// Story 1.2b mobile cache owner: ordered, generation-aware ritual cache writes in `apps/mobile/src/lib/ritual-cache.ts`
import { Platform } from 'react-native'
import {
  alertPreferencesSchema,
  ritualResponseSchema,
  type AlertPreferences,
  type RitualResponse,
  supportedLocales,
  type SupportedLocale,
} from '@couture/api-client/contracts/http'
import { mobileApplicationUserId } from './mobile-auth'
import { shareWidgetData } from './widget-share'

const cachePrefix = 'ritual'
const latestLocationKey = 'latest-location'

export type RitualCacheEntry = {
  data: RitualResponse
  timestamp: number
  alertPreferences?: AlertPreferences
}

/**
 * The cache owner is the signed-in application user. The ritual holds that member's saved
 * location, outfits and alerts, so a device-level id (the analytics distinct id, shared by
 * every member on the device) served member A's ritual to member B after a sign-in switch.
 * Entries written under the old device-level keys are never read again.
 */
export function ritualCacheOwner(applicationUserId: string | null) {
  return applicationUserId ? `member:${applicationUserId}` : 'signed-out'
}

const memoryCache: Record<string, RitualCacheEntry> = {}
const latestLocationByUserLocale: Record<string, string> = {}

/**
 * Story 1.2b: every cache mutation for one member runs after the previous one
 * settles. Native writes are asynchronous, so without this order a save that
 * started before {@link forgetLatestRitual} could land its latest-location
 * pointer after the invalidation and restore the previous primary's ritual on
 * the next mount, and an older save could overwrite a newer primary's pointer.
 * A failed mutation still releases the next one.
 */
const mutationTailByUser: Record<string, Promise<void>> = {}

/**
 * Bumped when {@link forgetLatestRitual} is called, before it is queued. A save
 * called earlier that has not run yet sees a newer generation and drops its
 * pointer, so a queued save for the previous primary cannot republish it.
 */
const pointerGenerationByUser: Record<string, number> = {}

function serializeForUser<T>(userId: string, mutation: () => Promise<T>): Promise<T> {
  const previous = mutationTailByUser[userId] ?? Promise.resolve()
  const run = previous.then(mutation)
  mutationTailByUser[userId] = run.then(
    () => undefined,
    () => undefined
  )
  return run
}

function ritualCacheKey(userId: string, locale: SupportedLocale, locationKey: string) {
  return `${cachePrefix}:${userId}:${locale}:${locationKey}`
}

function userLocaleKey(userId: string, locale: SupportedLocale) {
  return `${userId}:${locale}`
}

function latestLocationCacheKey(userId: string, locale: SupportedLocale) {
  return `${cachePrefix}:${userId}:${locale}:${latestLocationKey}`
}

function storageFileName(key: string) {
  return `couture-cast-${encodeURIComponent(key)}.json`
}

function loadNativeFileSystem() {
  // The literal import lets Metro bundle the SDK 54 legacy module while keeping it out of web runs.
  return import('expo-file-system/legacy')
}

async function readStoredValue(key: string): Promise<string | null> {
  if (Platform.OS === 'web') {
    return globalThis.localStorage?.getItem(key) ?? null
  }

  const fileSystem = await loadNativeFileSystem()
  if (!fileSystem.documentDirectory) {
    return null
  }

  const fileUri = `${fileSystem.documentDirectory}${storageFileName(key)}`
  const info = await fileSystem.getInfoAsync(fileUri)
  return info.exists ? await fileSystem.readAsStringAsync(fileUri) : null
}

async function writeStoredValue(key: string, value: string) {
  if (Platform.OS === 'web') {
    globalThis.localStorage?.setItem(key, value)
    return
  }

  const fileSystem = await loadNativeFileSystem()
  if (!fileSystem.documentDirectory) {
    return
  }

  await fileSystem.writeAsStringAsync(
    `${fileSystem.documentDirectory}${storageFileName(key)}`,
    value
  )
}

async function deleteStoredValue(key: string) {
  if (Platform.OS === 'web') {
    globalThis.localStorage?.removeItem(key)
    return
  }

  const fileSystem = await loadNativeFileSystem()
  if (!fileSystem.documentDirectory) {
    return
  }

  await fileSystem.deleteAsync(`${fileSystem.documentDirectory}${storageFileName(key)}`, {
    idempotent: true,
  })
}

async function publishWidgetData(
  entry: RitualCacheEntry,
  locale: SupportedLocale
): Promise<void> {
  try {
    await shareWidgetData(entry.data, locale, entry.timestamp, entry.alertPreferences)
  } catch (error) {
    console.warn(
      '[RitualCache] Durable cache saved, but widget publication failed',
      error
    )
    // Background refresh must report a failed widget update instead of claiming NewData.
    throw error
  }
}

function parseCacheEntry(value: string | null): RitualCacheEntry | null {
  if (!value) {
    return null
  }

  try {
    const parsed = JSON.parse(value) as Partial<RitualCacheEntry>
    if (typeof parsed.timestamp !== 'number') {
      return null
    }

    const alertPreferences = alertPreferencesSchema.safeParse(parsed.alertPreferences)
    return {
      timestamp: parsed.timestamp,
      data: withoutShopThisLook(ritualResponseSchema.parse(parsed.data)),
      alertPreferences: alertPreferences.success ? alertPreferences.data : undefined,
    }
  } catch {
    return null
  }
}

/**
 * Affiliate offers and signed garment photo access stay out of the device cache.
 *
 * The screen serves this cache for fifteen minutes before it will touch the
 * network, and with no age bound at all when the network fails, so a persisted
 * `shopThisLook` would keep a CTA alive long after the user opted out. Every
 * caller of {@link saveRitualCache} runs its payload through here first, and
 * `saveRitualCache` applies it again so a future writer cannot reintroduce the
 * leak by forgetting.
 *
 * The key is set to `null` rather than deleted: `scenarioOutfitSchema` makes it
 * required-and-nullable, so deleting it would make the entry unparseable on
 * read and silently discard the whole cache.
 */
export function withoutShopThisLook(response: RitualResponse): RitualResponse {
  return {
    ...response,
    data: {
      ...response.data,
      outfits: response.data.outfits.map((outfit) => ({
        ...outfit,
        shopThisLook: null,
        displayGarments: outfit.displayGarments?.map(({ id, category }) => ({
          id,
          category,
        })),
      })),
    },
  }
}

export async function readLatestRitualCache(
  userId: string,
  locale: SupportedLocale
): Promise<RitualCacheEntry | null> {
  try {
    const localeKey = userLocaleKey(userId, locale)
    let locationKey = latestLocationByUserLocale[localeKey]
    if (!locationKey) {
      locationKey =
        (await readStoredValue(latestLocationCacheKey(userId, locale))) ?? undefined
      if (locationKey) {
        latestLocationByUserLocale[localeKey] = locationKey
      }
    }

    if (!locationKey) {
      return null
    }

    const key = ritualCacheKey(userId, locale, locationKey)
    if (memoryCache[key]) {
      return memoryCache[key]
    }

    const entry = parseCacheEntry(await readStoredValue(key))
    if (entry) {
      memoryCache[key] = entry
    }
    return entry
  } catch {
    return null
  }
}

export async function saveRitualCache(
  userId: string,
  locale: SupportedLocale,
  rawEntry: RitualCacheEntry
) {
  // Applied here as well as at every call site: this is the chokepoint every
  // cache writer passes through, so the commerce block cannot reach storage
  // even if a future caller forgets.
  const entry: RitualCacheEntry = {
    ...rawEntry,
    data: withoutShopThisLook(rawEntry.data),
  }
  const locationKey = entry.data.data.weather.locationKey
  const key = ritualCacheKey(userId, locale, locationKey)
  const localeKey = userLocaleKey(userId, locale)

  const generation = pointerGenerationByUser[userId] ?? 0

  await serializeForUser(userId, async () => {
    const current = generation === (pointerGenerationByUser[userId] ?? 0)
    memoryCache[key] = entry
    if (current) latestLocationByUserLocale[localeKey] = locationKey
    // allSettled, never all: the serialization is held until EVERY write this
    // mutation started has landed. With `Promise.all`, a rejected entry write
    // released the next mutation while the pointer write was still in flight,
    // so an invalidation could finish first and the pointer land after it.
    const results = await Promise.allSettled([
      writeStoredValue(key, JSON.stringify(entry)),
      ...(current
        ? [writeStoredValue(latestLocationCacheKey(userId, locale), locationKey)]
        : []),
    ])
    const failure = results.find(
      (result): result is PromiseRejectedResult => result.status === 'rejected'
    )
    if (failure) {
      console.warn('[RitualCache] Durable cache write failed', failure.reason)
      throw failure.reason
    }
  })
  // Story 3.3 Task 1 step 2 owner: update widgets only after the durable cache writes finish.
  // A member who left while this was loading has had the widgets cleared (widget-sign-out.ts).
  if (userId !== ritualCacheOwner(mobileApplicationUserId())) return
  await publishWidgetData(entry, locale)
}

/**
 * Story 1.2b: the member's primary location changed (saved, switched or deleted),
 * so no cached ritual names the right place any more. Dropping the latest-location
 * pointer in every locale means neither the fifteen-minute fast path nor the
 * offline fallback can serve the previous primary's ritual; entries for a
 * location are only reachable through that pointer.
 */
export async function forgetLatestRitual(userId: string): Promise<void> {
  pointerGenerationByUser[userId] = (pointerGenerationByUser[userId] ?? 0) + 1
  await serializeForUser(userId, async () => {
    await Promise.all(
      supportedLocales.map(async (locale) => {
        delete latestLocationByUserLocale[userLocaleKey(userId, locale)]
        try {
          await deleteStoredValue(latestLocationCacheKey(userId, locale))
        } catch (error) {
          console.warn('[RitualCache] Latest ritual pointer delete failed', error)
        }
      })
    )
  })
}

export function clearRitualMemoryCache() {
  for (const key of Object.keys(memoryCache)) {
    delete memoryCache[key]
  }
  for (const localeKey of Object.keys(latestLocationByUserLocale)) {
    delete latestLocationByUserLocale[localeKey]
  }
}
