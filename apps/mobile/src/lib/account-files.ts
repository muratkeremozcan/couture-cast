// Story 8.17: what the app keeps on this phone for an account outside the keychain: saved
// forecasts, planner choices, outfit drafts and the guest preview. Most names carry the member's id.
import { Platform } from 'react-native'

const ACCOUNT_FILE = /^(?:couture-?cast[-.]|ritual:)/
/** Language and appearance belong to the phone; they name no account. */
const DEVICE_FILES = ['couture-cast-settings.json']

const belongsToAccount = (name: string) =>
  ACCOUNT_FILE.test(name) && !DEVICE_FILES.includes(name)

export async function clearAccountFiles(): Promise<void> {
  if (Platform.OS === 'web') {
    const storage = globalThis.localStorage
    for (const key of Object.keys(storage))
      if (belongsToAccount(key)) storage.removeItem(key)
    return
  }
  const files = await import('expo-file-system/legacy')
  const directory = files.documentDirectory
  if (!directory) return
  const names = (await files.readDirectoryAsync(directory)).filter(belongsToAccount)
  await Promise.allSettled(
    names.map((name) =>
      // A forecast's name holds colons, which its file URI carries encoded.
      files.deleteAsync(`${directory}${encodeURIComponent(name)}`, { idempotent: true })
    )
  )
}
