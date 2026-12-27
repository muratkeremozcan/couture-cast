// Story 8.17: whose share card is whose, so a deleted account's cards go and nobody else's do. A
// card's own name leaves the app: the photo library keeps it, and a share link shows its directory.
// So the member's id is only in an empty marker file beside the cards, `<card>~<member>`.
import * as FileSystem from 'expo-file-system/legacy'
import { storageKeyNames } from '@couture/api-client'

const cards = () => `${FileSystem.cacheDirectory}share-cards/`
const markers = () => `${FileSystem.cacheDirectory}share-card-owners/`

/** `cc68-<uuid>` is a file and `cc69-share-<uuid>` a directory. */
const cardUri = (card: string) =>
  `${cards()}${card}${card.startsWith('cc68-') ? '.png' : ''}`
const cardOf = (marker: string) => marker.slice(0, marker.indexOf('~'))

async function listMarkers(): Promise<string[]> {
  if (!FileSystem.cacheDirectory) return []
  if (!(await FileSystem.getInfoAsync(markers())).exists) return []
  return FileSystem.readDirectoryAsync(markers())
}

const remove = (uri: string) => FileSystem.deleteAsync(uri, { idempotent: true })
const removeMarker = (name: string) => remove(markers() + encodeURIComponent(name))

/** Written before the card, so no card of a member is ever without one. */
export async function markShareCardOwner(card: string, member: string): Promise<void> {
  await FileSystem.makeDirectoryAsync(markers(), { intermediates: true })
  await FileSystem.writeAsStringAsync(
    `${markers()}${encodeURIComponent(`${card}~${member}`)}`,
    ''
  )
}

/** Removes one member's cards. Throws when one stays, and its marker stays for the next try. */
export async function removeShareCardsOf(member: string): Promise<void> {
  const owned = (await listMarkers()).filter((name) => storageKeyNames(name, member))
  const removals = await Promise.allSettled(
    owned.map(async (name) => {
      await remove(cardUri(cardOf(name)))
      await removeMarker(name)
    })
  )
  if (removals.some(({ status }) => status === 'rejected')) throw new Error('storage')
}

/** Removes the markers of cards that are gone. `live` holds the files being written or shared. */
export async function sweepShareCardOwners(live: ReadonlySet<string>): Promise<void> {
  for (const name of await listMarkers()) {
    const uri = cardUri(cardOf(name))
    if ([...live].some((file) => file.startsWith(uri))) continue
    if (!(await FileSystem.getInfoAsync(uri)).exists) await removeMarker(name)
  }
}
