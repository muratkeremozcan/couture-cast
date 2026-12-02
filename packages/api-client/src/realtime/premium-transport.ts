// Story CC-8.5 AC4 owner: the `/premium` doorbell client, modelled on community-transport.ts.
import { io, type Socket } from 'socket.io-client'
import {
  premiumAvailabilityEventSchema,
  premiumConnectedEventSchema,
  premiumUpdateEventSchema,
} from '../contracts/http/premium-sync'

export type PremiumTransportState = 'connected' | 'unavailable' | 'denied' | 'recovering'

/**
 * Opens the member's `/premium` socket on `/api/realtime` with a fresh bearer per attempt and
 * reconnects with bounded, jittered backoff. `updated` fires for each valid `premium:update`
 * and for each `premium:connected` (a reconnect may have missed a change); the events carry
 * nothing, so the caller re-reads its own premium GETs. A refused or lost
 * socket is never an error for the caller: the bounded HTTP poll stays the fallback.
 *
 * Returns the disconnect function.
 */
export function connectPremiumTransport(options: {
  baseUrl: string
  token: () => Promise<string | undefined>
  updated: () => void
  state?: (state: PremiumTransportState) => void
}) {
  let socket: Socket | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let stable: ReturnType<typeof setTimeout> | undefined
  let stopped = false
  let generation = 0
  let backoff = 500
  const report = (state: PremiumTransportState) => options.state?.(state)
  const retry = () => {
    if (stopped || timer) return
    timer = setTimeout(
      () => {
        timer = undefined
        void connect()
      },
      backoff + Math.random() * backoff * 0.2
    )
    backoff = Math.min(15_000, backoff * 2)
  }
  const settle = (next: Socket, status: 'unavailable' | 'denied') => {
    if (stable) clearTimeout(stable)
    report(status)
    next.removeAllListeners()
    next.disconnect()
    if (status === 'denied') stopped = true
    else retry()
  }
  const connect = async () => {
    const request = ++generation
    socket?.removeAllListeners()
    socket?.disconnect()
    socket = undefined
    if (stable) clearTimeout(stable)
    try {
      const token = await options.token()
      if (stopped || request !== generation) return
      if (!token) {
        report('denied')
        return
      }
      const next = io(`${options.baseUrl.replace(/\/$/, '')}/premium`, {
        path: '/api/realtime',
        addTrailingSlash: false,
        transports: ['websocket'],
        auth: { token },
        reconnection: false,
        forceNew: true,
        autoConnect: false,
        timeout: 2000,
      })
      socket = next
      next.on('connect', () => {
        if (stopped || next !== socket) return
        report('connected')
        stable = setTimeout(() => {
          backoff = 500
        }, 30_000)
      })
      // The server baselines each member at the handshake, so a change recorded after the
      // caller's last read and before this connection (the first connect, any reconnect, the
      // 295 s cap) never rings. Every accepted connection therefore counts as one bell.
      next.on('premium:connected', (data: unknown) => {
        if (stopped || next !== socket) return
        if (premiumConnectedEventSchema.safeParse(data).success) options.updated()
      })
      next.on('premium:update', (data: unknown) => {
        if (stopped || next !== socket) return
        if (premiumUpdateEventSchema.safeParse(data).success) options.updated()
      })
      next.on('premium:availability', (data: unknown) => {
        if (stopped || next !== socket) return
        const parsed = premiumAvailabilityEventSchema.safeParse(data)
        if (parsed.success) settle(next, parsed.data.status)
      })
      const disconnected = () => {
        if (stopped || next !== socket) return
        if (stable) clearTimeout(stable)
        report('recovering')
        retry()
      }
      next.on('disconnect', disconnected)
      next.on('connect_error', (error: unknown) => {
        if (stopped || next !== socket) return
        const data: unknown =
          error && typeof error === 'object' && 'data' in error ? error.data : undefined
        const control = premiumAvailabilityEventSchema.safeParse(data)
        if (control.success) settle(next, control.data.status)
        else disconnected()
      })
      next.connect()
    } catch {
      if (!stopped) {
        report('unavailable')
        retry()
      }
    }
  }
  void connect()
  return () => {
    stopped = true
    generation++
    if (timer) clearTimeout(timer)
    if (stable) clearTimeout(stable)
    socket?.removeAllListeners()
    socket?.disconnect()
  }
}

/**
 * One premium socket per app, shared by every listener and opened while at least one is
 * registered. Each listener's `updated` runs for every bell. The socket closes when the last
 * listener leaves, or when `reset` is called (a change of member), and reopens on the next one.
 */
export function createSharedPremiumTransport(
  connect: (updated: () => void) => () => void
) {
  const listeners = new Set<() => void>()
  let disconnect: (() => void) | undefined
  const ring = () => {
    for (const listener of [...listeners]) listener()
  }
  return {
    subscribe(listener: () => void) {
      listeners.add(listener)
      disconnect ??= connect(ring)
      return () => {
        listeners.delete(listener)
        if (!listeners.size) {
          disconnect?.()
          disconnect = undefined
        }
      }
    },
    /** Drops the open socket (its bearer names a departed member); listeners reconnect lazily. */
    reset() {
      disconnect?.()
      disconnect = listeners.size ? connect(ring) : undefined
    },
  }
}

/**
 * Wraps a premium re-read so a burst of bells costs at most one extra read: a call while a read
 * is out marks one follow-up, which runs once that read settles. A read that rejects settles
 * the same way; the wrapper never rejects.
 */
export function coalescePremiumReads(read: () => Promise<unknown>): () => void {
  let out = false
  let queued = false
  const run = () => {
    if (out) {
      queued = true
      return
    }
    out = true
    void Promise.resolve()
      .then(read)
      .catch(() => undefined)
      .finally(() => {
        out = false
        if (queued) {
          queued = false
          run()
        }
      })
  }
  return run
}
