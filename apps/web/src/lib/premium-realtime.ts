// Story CC-8.5 AC4 owner: the web listener for the `/premium` doorbell.
'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  connectPremiumTransport,
  createSharedPremiumTransport,
} from '@couture/api-client'
import { resolveWebApiBaseUrl } from './api-client'
import { readStorage } from './browser-persistence'
import { WEB_ACCESS_TOKEN_STORAGE_KEY } from './wardrobe'
import { isE2EFixtureBearer, webSessionVerifiedBearer } from './web-session'

/**
 * The bearer the session bridge already verified for this member, the one the premium GETs
 * send. Reading it starts no verification of its own; a lapsed bearer is refused at the
 * handshake and the next reconnect picks up the bridge's refreshed one.
 */
function premiumRealtimeToken(): Promise<string | undefined> {
  const stored = readStorage('session', WEB_ACCESS_TOKEN_STORAGE_KEY)?.trim()
  // The local E2E lane signs in with a fixture bearer the API accepts in place of Supabase.
  if (isE2EFixtureBearer(stored)) return Promise.resolve(stored)
  return Promise.resolve(webSessionVerifiedBearer() ?? undefined)
}

/**
 * One `/premium` socket for the whole page, opened while any section listens. Sections are
 * keyed by member (`MemberScope`), so a change of member unmounts every listener and the next
 * mount opens a socket with the new member's bearer.
 */
const sharedTransport = createSharedPremiumTransport((updated) =>
  connectPremiumTransport({
    baseUrl:
      process.env.NEXT_PUBLIC_REALTIME_URL ??
      (resolveWebApiBaseUrl() || window.location.origin),
    token: premiumRealtimeToken,
    updated,
  })
)

/**
 * Calls `onUpdate` whenever the server rings `premium:update` for the signed-in member, while
 * `enabled`. The bell carries nothing: `onUpdate` re-issues the section's own GETs. A socket
 * that never connects costs nothing; the bounded activation poll stays the fallback.
 */
export function usePremiumUpdates(onUpdate: () => void, enabled: boolean): void {
  const latest = useRef(onUpdate)
  latest.current = onUpdate
  useEffect(() => {
    if (!enabled) return
    return sharedTransport.subscribe(() => latest.current())
  }, [enabled])
}

/** One read a section sent: how it was asked for, and how it reports back. */
export type PremiumReadTicket = {
  /** A bell asked for this read while the section showed ready content: refresh it in place. */
  quiet: boolean
  /** The read answered. A bell that rang meanwhile gets its one follow-up read now. */
  settle: (readyAfter: boolean) => void
  /** The read was dropped (its effect re-ran or unmounted); nothing follows it. */
  release: () => void
}

/**
 * Story CC-8.5: what sends a member-owned premium section's read again. `readAttempt` belongs in
 * the read effect's dependencies; the effect calls `startRead` when it sends the read and the
 * ticket's `settle` once it answers.
 *
 * - AC1: `retryRead` re-runs the read from a failed one; the section moves to loading, which
 *   hides the retry control, so a double press sends one read.
 * - AC4: `readOnUpdate` is the bell. A ready section reads again quietly (in place), a failed
 *   one reads as a retry, and a section still checking or loading lets its pending read answer.
 *   A bell while a read is out asks for exactly one follow-up read after it.
 */
export function usePremiumRereads(sectionStateRef: { readonly current: string }) {
  const [readAttempt, setReadAttempt] = useState(0)
  const quietRef = useRef(false)
  const outRef = useRef(false)
  const followUpRef = useRef(false)
  const retryRead = useCallback(() => {
    quietRef.current = false
    setReadAttempt((count) => count + 1)
  }, [])
  const readOnUpdate = useCallback(() => {
    if (outRef.current) {
      followUpRef.current = true
      return
    }
    const state = sectionStateRef.current
    if (state !== 'ready' && state !== 'load_failed') return
    quietRef.current = state === 'ready'
    setReadAttempt((count) => count + 1)
  }, [sectionStateRef])
  const startRead = useCallback((): PremiumReadTicket => {
    const quiet = quietRef.current
    quietRef.current = false
    outRef.current = true
    return {
      quiet,
      settle: (readyAfter) => {
        outRef.current = false
        if (!followUpRef.current) return
        followUpRef.current = false
        quietRef.current = readyAfter
        setReadAttempt((count) => count + 1)
      },
      release: () => {
        outRef.current = false
      },
    }
  }, [])
  /** The retry control's handler: offered only for a failed read. */
  const retryWhenFailed = (state: string) => (state === 'load_failed' ? retryRead : null)
  return { readAttempt, readOnUpdate, startRead, retryWhenFailed }
}
