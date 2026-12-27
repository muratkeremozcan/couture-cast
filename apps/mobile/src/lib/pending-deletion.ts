// Story 8.17 owner: the deletions this phone has sent. Each stays in the keychain until its receipt
// has been on screen and the phone is cleared, so an app that closes meanwhile never loses the only
// status link, and a file that could not be removed is tried again at the next start.
import {
  parsePendingDeletions,
  PENDING_DELETION_KEY,
  settlePendingDeletion,
  type PendingDeletion,
} from '@couture/api-client'
import type { AccountDeletionReceiptResponse } from '@couture/api-client/contracts/http'
import { createMobileApiClient } from './api-client'

/** Throws when the keychain cannot be read, so a change never replaces records it did not see. */
async function read(): Promise<PendingDeletion[]> {
  const secure = await import('expo-secure-store')
  return parsePendingDeletions(await secure.getItemAsync(PENDING_DELETION_KEY))
}

let changes: Promise<unknown> = Promise.resolve()

/** Changes one record and leaves the others. False when the keychain refused. */
function change(reference: string, next: PendingDeletion | null): Promise<boolean> {
  const done = changes.then(async () => {
    try {
      const others = (await read()).filter((record) => record.reference !== reference)
      const records = next ? [...others, next] : others
      const secure = await import('expo-secure-store')
      if (records.length === 0) await secure.deleteItemAsync(PENDING_DELETION_KEY)
      else
        await secure.setItemAsync(PENDING_DELETION_KEY, JSON.stringify(records), {
          keychainAccessible: secure.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
        })
      return true
    } catch {
      return false
    }
  })
  changes = done
  return done
}

/** False when this phone cannot keep the record. The deletion must not be sent then. */
export const rememberNativeDeletion = (pending: PendingDeletion) =>
  change(pending.reference, pending)
/** The server refused the request, so there is nothing to recover. */
export const forgetNativeDeletion = (reference: string) => change(reference, null)

/** With the receipt on screen: signs this phone out, clears it, and forgets the request. */
export async function finishNativeDeletion(pending: PendingDeletion): Promise<void> {
  const { endDeletedNativeSession } = await import('./native-session.js')
  const cleared = await endDeletedNativeSession(pending.principal, pending.owner).catch(
    () => false
  )
  await change(pending.reference, cleared ? null : { ...pending, shown: true })
}

export type RecoveredDeletion = {
  pending: PendingDeletion
  receipt: AccountDeletionReceiptResponse
}
let flight: Promise<RecoveredDeletion | null> | undefined

/**
 * A deletion whose answer never reached the screen, or null. Whoever shows the receipt then calls
 * {@link finishNativeDeletion}. A receipt already seen only has its clean-up finished here.
 */
export function recoverNativeDeletion(): Promise<RecoveredDeletion | null> {
  flight ??= recover().finally(() => (flight = undefined))
  return flight
}

async function recover(): Promise<RecoveredDeletion | null> {
  const records = await read().catch(() => [])
  for (const pending of records) {
    if (pending.shown) {
      await finishNativeDeletion(pending)
      continue
    }
    const outcome = await settlePendingDeletion(createMobileApiClient(), pending)
    if (outcome.kind === 'never_accepted') await forgetNativeDeletion(pending.reference)
    if (outcome.kind === 'accepted') return { pending, receipt: outcome.receipt }
  }
  return null
}
