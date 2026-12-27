// Story 8.17: what the app keeps on this phone for an account outside the keychain: saved
// forecasts, planner choices, outfit drafts and share cards. A name carries its member's id.
import { storageKeyNames } from '@couture/api-client'
import { Platform } from 'react-native'

/** Picks made before anybody signed in. No name says whose they are, so they go as well. */
const GUEST_PREVIEW = /^couture-?cast[-.]guest-preview(?:\.|$)/

const belongsTo = (owner: string) => (name: string) =>
  GUEST_PREVIEW.test(name) || storageKeyNames(name, owner)

/**
 * Removes one member's files and share cards, and leaves every other member's. False when
 * something could not be removed, so the caller tries again later.
 */
export async function clearAccountFiles(owner: string): Promise<boolean> {
  if (Platform.OS === 'web') {
    const storage = globalThis.localStorage
    for (const key of Object.keys(storage).filter(belongsTo(owner)))
      storage.removeItem(key)
    return true
  }
  const files = await import('expo-file-system/legacy')
  const { removeShareCardsOf } = await import('./share-card-owners.js')
  const { documentDirectory } = files
  const names = documentDirectory
    ? (await files.readDirectoryAsync(documentDirectory)).filter(belongsTo(owner))
    : []
  const removals = await Promise.allSettled([
    ...names.map((name) =>
      // A forecast's name holds colons, which its file URI carries encoded.
      files.deleteAsync(`${documentDirectory}${encodeURIComponent(name)}`, {
        idempotent: true,
      })
    ),
    removeShareCardsOf(owner),
  ])
  return removals.every(({ status }) => status === 'fulfilled')
}
