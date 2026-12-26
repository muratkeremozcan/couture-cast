'use client'
// Story 8.17 owner: the deletion this browser has sent, kept until its receipt is on screen, so a
// reload or a closed tab never loses the only status link or the clean-up of this browser.
import {
  parsePendingDeletion,
  PENDING_DELETION_KEY,
  settlePendingDeletion,
  type PendingDeletion,
} from '@couture/api-client'
import type { AccountDeletionReceiptResponse } from '@couture/api-client/contracts/http'
import { createWebApiClient } from './api-client'
import { readStorage } from './browser-persistence'
import { endDeletedWebSession } from './web-session'

const stored = () => parsePendingDeletion(readStorage('local', PENDING_DELETION_KEY))

export const hasPendingDeletion = () => stored() !== null

export function rememberPendingDeletion(pending: PendingDeletion): void {
  try {
    window.localStorage.setItem(PENDING_DELETION_KEY, JSON.stringify(pending))
  } catch {
    // Without storage the deletion still works; only a reload loses the way back to its receipt.
  }
}

/** The receipt is on screen, or the server refused the request: nothing is left to recover. */
export function forgetPendingDeletion(): void {
  try {
    window.localStorage.removeItem(PENDING_DELETION_KEY)
  } catch {
    // Nothing stored.
  }
}

let flight: Promise<AccountDeletionReceiptResponse | null> | undefined

/**
 * The receipt of a deletion whose answer never arrived, with this browser already signed out and
 * cleared, or null when there is none. The record stays until the receipt has been shown.
 */
export function recoverWebDeletion(): Promise<AccountDeletionReceiptResponse | null> {
  flight ??= recover().finally(() => (flight = undefined))
  return flight
}

async function recover(): Promise<AccountDeletionReceiptResponse | null> {
  const pending = stored()
  if (!pending) return null
  const outcome = await settlePendingDeletion(createWebApiClient(), pending)
  if (outcome.kind === 'never_accepted') forgetPendingDeletion()
  if (outcome.kind !== 'accepted') return null
  await endDeletedWebSession(pending.principal, pending.owner)
  return outcome.receipt
}
