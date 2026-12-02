// Story CC-8.5 AC4 owner: the native listener for the `/premium` doorbell.
import { useEffect, useRef } from 'react'
import {
  connectPremiumTransport,
  createSharedPremiumTransport,
} from '@couture/api-client'
import { resolveMobileApiBaseUrl } from './api-client'
import { resolveMobileAccessToken, subscribeMobileApplicationUser } from './mobile-auth'

/**
 * One `/premium` socket for the app, opened while any listener is registered. The palette
 * provider outlives sign-in and sign-out, so a change of application user drops the open
 * socket (its bearer names the departed member) and the next connect sends the new bearer.
 */
const sharedTransport = createSharedPremiumTransport((updated) => {
  let baseUrl: string
  try {
    baseUrl = resolveMobileApiBaseUrl()
  } catch {
    // A build with no API base URL has no server to listen to; the GETs fail the same way.
    return () => undefined
  }
  return connectPremiumTransport({
    baseUrl,
    token: async () => (await resolveMobileAccessToken()) ?? undefined,
    updated,
  })
})

/** Set once the shared socket follows application-user changes; held for the app's life. */
let followsUserChanges: (() => void) | undefined

/**
 * Calls `onUpdate` whenever the server rings `premium:update` for the signed-in member, while
 * `enabled`. The bell carries nothing: `onUpdate` re-issues the caller's own GETs. A socket
 * that never connects costs nothing; the bounded activation poll stays the fallback.
 */
export function usePremiumUpdates(onUpdate: () => void, enabled: boolean): void {
  const latest = useRef(onUpdate)
  latest.current = onUpdate
  useEffect(() => {
    if (!enabled) return
    followsUserChanges ??= subscribeMobileApplicationUser(() => sharedTransport.reset())
    return sharedTransport.subscribe(() => latest.current())
  }, [enabled])
}
