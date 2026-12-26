// Story 8.17 owner: the deletion this phone has sent. It stays in the keychain until its receipt has
// been on screen and the phone is cleared, so an app that closes meanwhile never loses the only
// status link, and a file that could not be removed is tried again at the next start.
import {
  parsePendingDeletion,
  PENDING_DELETION_KEY,
  settlePendingDeletion,
  type PendingDeletion,
} from '@couture/api-client'
import type { AccountDeletionReceiptResponse } from '@couture/api-client/contracts/http'
import { createMobileApiClient } from './api-client'

async function write(pending: PendingDeletion | null): Promise<void> {
  try {
    const secure = await import('expo-secure-store')
    if (pending === null) await secure.deleteItemAsync(PENDING_DELETION_KEY)
    else
      await secure.setItemAsync(PENDING_DELETION_KEY, JSON.stringify(pending), {
        keychainAccessible: secure.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
      })
  } catch {
    // Without the keychain the deletion still works; only a closed app loses its receipt.
  }
}

async function read(): Promise<PendingDeletion | null> {
  try {
    const secure = await import('expo-secure-store')
    return parsePendingDeletion(await secure.getItemAsync(PENDING_DELETION_KEY))
  } catch {
    return null
  }
}

export const rememberNativeDeletion = (pending: PendingDeletion) => write(pending)
/** The server refused the request, so there is nothing to recover. */
export const forgetNativeDeletion = () => write(null)

/** With the receipt on screen: signs this phone out, clears it, and forgets the request. */
export async function finishNativeDeletion(pending: PendingDeletion): Promise<void> {
  const { endDeletedNativeSession } = await import('./native-session.js')
  const cleared = await endDeletedNativeSession(pending.principal, pending.owner).catch(
    () => false
  )
  await write(cleared ? null : { ...pending, shown: true })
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
  const pending = await read()
  if (!pending) return null
  if (pending.shown) {
    await finishNativeDeletion(pending)
    return null
  }
  const outcome = await settlePendingDeletion(createMobileApiClient(), pending)
  if (outcome.kind === 'never_accepted') await write(null)
  return outcome.kind === 'accepted' ? { pending, receipt: outcome.receipt } : null
}
