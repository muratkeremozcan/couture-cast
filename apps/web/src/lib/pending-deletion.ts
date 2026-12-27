'use client'
// Story 8.17 owner: the deletions this browser has sent, each kept until its receipt is on screen,
// so a reload or a closed tab never loses the only status link or the clean-up of this browser.
import {
  parsePendingDeletions,
  PENDING_DELETION_KEY,
  settlePendingDeletion,
  type PendingDeletion,
} from '@couture/api-client'
import type { AccountDeletionReceiptResponse } from '@couture/api-client/contracts/http'
import { createWebApiClient } from './api-client'
import { readStorage } from './browser-persistence'
import { endDeletedWebSession } from './web-session'

const keyOf = (reference: string) => `${PENDING_DELETION_KEY}.${reference}`

/** Every record, the oldest first. */
function stored(): PendingDeletion[] {
  let keys: string[]
  try {
    keys = Object.keys(window.localStorage)
  } catch {
    return []
  }
  return keys
    .filter((key) => key.startsWith(keyOf('')))
    .flatMap((key) => parsePendingDeletions(readStorage('local', key)))
    .sort((a, b) => a.sentAt - b.sentAt)
}

export const hasPendingDeletion = () => stored().length > 0

/** False when this browser cannot keep the record. The deletion must not be sent then. */
export function rememberPendingDeletion(pending: PendingDeletion): boolean {
  try {
    const value = JSON.stringify(pending)
    window.localStorage.setItem(keyOf(pending.reference), value)
    return window.localStorage.getItem(keyOf(pending.reference)) === value
  } catch {
    return false
  }
}

/** The receipt is on screen, or the server refused the request: nothing is left to recover. */
export function forgetPendingDeletion(reference: string): void {
  try {
    window.localStorage.removeItem(keyOf(reference))
  } catch {
    // Nothing stored.
  }
}

let flight: Promise<AccountDeletionReceiptResponse | null> | undefined

/**
 * The receipt of a deletion whose answer never arrived, with this browser already signed out and
 * cleared, or null when there is none. The record stays until the receipt has been shown, and
 * another record waits for the next start.
 */
export function recoverWebDeletion(): Promise<AccountDeletionReceiptResponse | null> {
  flight ??= recover().finally(() => (flight = undefined))
  return flight
}

async function recover(): Promise<AccountDeletionReceiptResponse | null> {
  for (const pending of stored()) {
    const outcome = await settlePendingDeletion(createWebApiClient(), pending)
    if (outcome.kind === 'never_accepted') forgetPendingDeletion(pending.reference)
    if (outcome.kind !== 'accepted') continue
    await endDeletedWebSession(pending.principal, pending.owner)
    return outcome.receipt
  }
  return null
}
