// Story CC-8.5 AC4 owner: the `/premium` doorbell on the `/api/realtime` Socket.IO server.
import { ForbiddenException, UnauthorizedException } from '@nestjs/common'
import { Prisma, type PrismaClient } from '@prisma/client'
import type { Namespace, Server, Socket } from 'socket.io'
import type { AccessTokenIdentityService } from '../modules/auth/access-token-identity.service.js'
import type { GuardianConsentStateService } from '../modules/auth/guardian-consent-state.service.js'
import {
  CommunityAuthorizationBudget,
  CommunityConnectionGate,
} from '../modules/community/community-availability.js'
import { createBaseLogger } from '../logger/pino.config.js'
import {
  STRIPE_DISPLAY_EVENT_WINDOW,
  STRIPE_SUBSCRIPTION_STATE_EVENTS,
} from '../modules/commerce/premium-entitlement.service.js'
import {
  HandshakeRefused,
  REALTIME_CONNECTION_CAP_MS,
  acceptHandshake,
  failureReason,
} from './realtime-handshake.js'

/**
 * Why the realtime server detects changes itself: it is the only socket server web and native
 * connect to, and the serverless REST instances that write premium state cannot reach its
 * sockets. So, like `/community` with its stream heads, it reads a per-member premium head for
 * the members it holds sockets for and rings when a head moves. Every writer (RevenueCat
 * webhook, ledger pull, reconciliation sweep, complimentary grant and revoke, Stripe events) is
 * covered without an emitter call site, and a failed detection never touches a webhook or a
 * write.
 *
 * Nothing about the head leaves this process: the only payloads are the content-free
 * `premium:update`, `premium:connected` and `premium:availability` events
 * (`@couture/api-client` `premium-sync.ts`). Each socket hears only its own member's bell.
 */
export type PremiumRealtimeDependencies = {
  prisma: Pick<PrismaClient, '$queryRaw'>
  identity: Pick<AccessTokenIdentityService, 'resolveIdentity'>
  /**
   * The guardian consent check the commerce GETs run for a teen (`RequestAuthGuard`, default
   * mode). Without it a teen is refused, never admitted unchecked.
   */
  consent?: Pick<GuardianConsentStateService, 'canTeenAccess'>
  origins: string[]
  release?: () => Promise<void>
}

export type PremiumRealtimeOptions = {
  /** Head detection interval. Default 2 s. */
  tickIntervalMs?: number
  logger?: Pick<ReturnType<typeof createBaseLogger>, 'warn' | 'error'>
  /**
   * The database admission gate shared with the other namespaces of the same server, so a
   * premium reconnect burst queues in deadline order beside `/community` and never holds more
   * than the gate's connections. Defaults to a private five-connection gate.
   */
  gate?: CommunityConnectionGate
  /**
   * Releases this namespace's hold on the shared dependencies once it is idle. Defaults to the
   * loaded dependencies' own `release`.
   */
  release?: () => Promise<void>
}

export const PREMIUM_TICK_INTERVAL_MS = 2000

/** The runtime pool's connections per instance, as `/community` counts them. */
const DATABASE_CONNECTIONS = 5

/** Per-socket consent revalidation for a teen, 4 to 6 s, jittered like `/community`'s. */
const revalidationInterval = () => 4000 + Math.random() * 2000

type Connection = {
  member: string
  head: string
  expiresAt: number
  connectedAt: number
  /** Teens only: the guardian consent check runs again on this schedule. */
  teen: boolean
  checkedAt: number
  revalidateAfter: number
}

type HeadRow = {
  member_id: string
  status: string | null
  will_renew: boolean | null
  store: string | null
  product_id: string | null
  current_period_end: Date | null
  grants: string | null
  stripe_events: string | null
}

/**
 * One statement for every given member: the entitlement fields a plan renders, the member's
 * unrevoked complimentary grant ids, and the ids of the Stripe subscription events the display
 * read weighs (the same newest-first window). A delayed event that lands inside that window
 * without becoming the newest can still flip the displayed renewal, so every id in the window
 * is part of the head. A member with
 * none of them still gets a row, so "nothing yet" is a head too.
 */
async function readHeads(
  prisma: PremiumRealtimeDependencies['prisma'],
  members: string[]
): Promise<Map<string, string>> {
  const rows = await prisma.$queryRaw<HeadRow[]>(Prisma.sql`
    SELECT m.member_id,
           e.status::text AS status,
           e.will_renew,
           e.store::text AS store,
           e.product_id,
           e.current_period_end,
           (SELECT string_agg(g.id, ',' ORDER BY g.id)
              FROM "ComplimentaryAccessGrant" g
             WHERE g.member_id = m.member_id AND g.revoked_at IS NULL) AS grants,
           (SELECT string_agg(w.id, ',' ORDER BY w.id)
              FROM (SELECT b.id
                      FROM "BillingEvent" b
                     WHERE b.user_id = m.member_id
                       AND b.provider = 'stripe'
                       AND b.event_type = ANY(${[...STRIPE_SUBSCRIPTION_STATE_EVENTS]}::text[])
                     ORDER BY b.occurred_at DESC, b.received_at DESC
                     LIMIT ${STRIPE_DISPLAY_EVENT_WINDOW}) w) AS stripe_events
      FROM unnest(${members}::text[]) AS m(member_id)
      LEFT JOIN "PremiumEntitlement" e ON e.user_id = m.member_id
  `)
  return new Map(
    rows.map((row) => [
      row.member_id,
      JSON.stringify([
        row.status,
        row.will_renew,
        row.store,
        row.product_id,
        row.current_period_end?.toISOString() ?? null,
        row.grants,
        row.stripe_events,
      ]),
    ])
  )
}

/** A teen the commerce GETs would refuse is refused here too (F11). */
async function assertConsent(
  deps: PremiumRealtimeDependencies,
  member: string,
  budget: CommunityAuthorizationBudget
): Promise<void> {
  if (!deps.consent) throw new ForbiddenException()
  const consent = deps.consent
  const allowed = await budget.run(() =>
    budget.connection(() => consent.canTeenAccess(member))
  )
  if (!allowed) throw new ForbiddenException()
}

/**
 * Every premium-local close leaves only `/premium` (`disconnect()` without closing the
 * underlying connection), so a client that multiplexes `/community` on the same manager keeps
 * it. The shipped premium transport opens its own manager and retries on any disconnect.
 */
const availability = (socket: Socket, status: 'denied' | 'unavailable') => {
  socket.emit('premium:availability', { version: 1, status })
  socket.disconnect()
}

/**
 * Attaches `/premium` to an existing `/api/realtime` server. Handshake rules match
 * `/community` (Origin allowlist or same host, bearer only, expiry, verified identity, 295 s
 * cap) without the community access check: any signed-in member may hear their own premium
 * state. The member's head is read at the handshake, so the first tick rings only for a change
 * made since. Each tick runs one head query covering every connected member, and none while
 * nobody is connected.
 */
export function attachPremiumRealtime(
  io: Server,
  dependencies: () => Promise<PremiumRealtimeDependencies>,
  options: PremiumRealtimeOptions = {}
) {
  const interval = options.tickIntervalMs ?? PREMIUM_TICK_INTERVAL_MS
  const logger =
    options.logger ?? createBaseLogger().child({ feature: 'premium-realtime' })
  const namespace: Namespace = io.of('/premium')
  const gate = options.gate ?? new CommunityConnectionGate(DATABASE_CONNECTIONS)
  /** Handshake baseline reads in flight, one per member, shared by concurrent handshakes. */
  const baselines = new Map<string, Promise<string>>()
  const connections = new Map<Socket, Connection>()
  const authorized = new WeakMap<Socket, Connection>()
  const expirations = new Map<Socket, ReturnType<typeof setTimeout>>()
  let timer: ReturnType<typeof setTimeout> | undefined
  let idleTimer: ReturnType<typeof setTimeout> | undefined
  let lastDependencies: PremiumRealtimeDependencies | undefined
  let running = false
  let stopped = false
  let handshakes = 0

  /** Drops this namespace's hold on the shared dependencies; safe to call when none is held. */
  const releaseHold = () => {
    const previous = lastDependencies
    lastDependencies = undefined
    const release = options.release ?? previous?.release
    void release?.().catch(() => undefined)
  }

  const releaseIdle = () => {
    if (idleTimer) clearTimeout(idleTimer)
    idleTimer = setTimeout(() => {
      idleTimer = undefined
      if (connections.size || handshakes || running) {
        if (!connections.size) releaseIdle()
        return
      }
      releaseHold()
    }, 1000)
    idleTimer.unref?.()
  }

  const remove = (socket: Socket) => {
    connections.delete(socket)
    const expiration = expirations.get(socket)
    if (expiration) clearTimeout(expiration)
    expirations.delete(socket)
    if (!connections.size) {
      if (timer) clearTimeout(timer)
      timer = undefined
      if (!stopped) releaseIdle()
    }
  }

  const schedule = () => {
    if (timer || !connections.size || stopped) return
    timer = setTimeout(() => {
      timer = undefined
      void tick().finally(schedule)
    }, interval)
    timer.unref?.()
  }

  const tick = async () => {
    if (running || stopped || !connections.size) return
    running = true
    try {
      const now = Date.now()
      for (const [socket, state] of connections) {
        if (
          now >= state.expiresAt ||
          now - state.connectedAt >= REALTIME_CONNECTION_CAP_MS
        )
          socket.disconnect()
      }
      if (!connections.size) return
      const budget = new CommunityAuthorizationBudget(undefined, gate)
      const deps = await budget.run(dependencies)
      lastDependencies = deps
      // F11: a teen's guardian consent is checked again on its own schedule, as the GETs would.
      const started = performance.now()
      await Promise.all(
        [...connections].map(async ([socket, state]) => {
          if (!state.teen || started - state.checkedAt < state.revalidateAfter) return
          state.checkedAt = started
          state.revalidateAfter = revalidationInterval()
          try {
            await assertConsent(
              deps,
              state.member,
              new CommunityAuthorizationBudget(budget.deadline, gate)
            )
          } catch (error) {
            availability(
              socket,
              error instanceof ForbiddenException ? 'denied' : 'unavailable'
            )
          }
        })
      )
      if (!connections.size) return
      const members = [...new Set([...connections.values()].map((c) => c.member))]
      const heads = await budget.run(() =>
        budget.connection(() => readHeads(deps.prisma, members))
      )
      for (const [socket, state] of connections) {
        const head = heads.get(state.member)
        if (head === undefined || head === state.head) continue
        state.head = head
        if (socket.connected)
          socket.emit('premium:update', { version: 1, type: 'premium:update' })
      }
    } catch (error) {
      logger.error(
        { reason: failureReason(error), sockets: connections.size },
        'premium_realtime_tick_failed'
      )
      for (const socket of [...connections.keys()]) availability(socket, 'unavailable')
    } finally {
      running = false
    }
  }

  /** The member's head now; concurrent handshakes of one member share one read. */
  const baseline = (
    deps: PremiumRealtimeDependencies,
    member: string,
    budget: CommunityAuthorizationBudget
  ): Promise<string> => {
    let pending = baselines.get(member)
    if (!pending) {
      pending = budget
        .connection(() => readHeads(deps.prisma, [member]))
        .then((heads) => heads.get(member) ?? '')
        .finally(() => baselines.delete(member))
      baselines.set(member, pending)
    }
    return pending
  }

  namespace.use((socket, next) => {
    handshakes++
    if (idleTimer) clearTimeout(idleTimer)
    void (async () => {
      // One deadline for the whole handshake; every database read waits at the shared gate.
      const budget = new CommunityAuthorizationBudget(undefined, gate)
      const deps = await budget.run(dependencies)
      lastDependencies = deps
      const { token, expiresAt } = acceptHandshake(socket.handshake, deps.origins)
      // The Supabase call runs outside the gate; the app user and profile reads wait for a slot.
      const identity = await budget.run(() =>
        deps.identity.resolveIdentity(token, undefined, (read) => budget.connection(read))
      )
      const teen = identity.role === 'teen'
      if (teen) await assertConsent(deps, identity.userId, budget)
      const head = await budget.run(() => baseline(deps, identity.userId, budget))
      // The bearer lapsed during the handshake: a fresh token on reconnect resolves it.
      if (expiresAt <= Date.now()) throw new HandshakeRefused()
      authorized.set(socket, {
        member: identity.userId,
        head,
        expiresAt,
        connectedAt: Date.now(),
        teen,
        checkedAt: performance.now(),
        revalidateAfter: revalidationInterval(),
      })
    })()
      .then(() => next())
      .catch((error: unknown) => {
        if (error instanceof HandshakeRefused) {
          next(new Error('Premium connection unavailable.'))
          return
        }
        logger.warn({ reason: failureReason(error) }, 'premium_realtime_handshake_failed')
        next(
          Object.assign(new Error('Premium connection unavailable.'), {
            data: {
              version: 1,
              status:
                error instanceof UnauthorizedException ||
                error instanceof ForbiddenException
                  ? 'denied'
                  : 'unavailable',
            },
          })
        )
      })
      .finally(() => {
        handshakes--
        if (!connections.size) releaseIdle()
      })
  })

  namespace.on('connection', (socket) => {
    const state = authorized.get(socket)
    if (!state || stopped) {
      socket.disconnect()
      return
    }
    connections.set(socket, state)
    socket.emit('premium:connected', { version: 1 })
    const expiration = setTimeout(
      () => socket.disconnect(),
      Math.max(
        1,
        Math.min(
          state.expiresAt - Date.now(),
          REALTIME_CONNECTION_CAP_MS - (Date.now() - state.connectedAt)
        )
      )
    )
    expiration.unref?.()
    expirations.set(socket, expiration)
    socket.once('disconnect', () => remove(socket))
    schedule()
  })

  /** Stops detection and drops every socket; the owning server closes the transport. */
  const stop = () => {
    stopped = true
    if (timer) clearTimeout(timer)
    timer = undefined
    if (idleTimer) clearTimeout(idleTimer)
    for (const socket of [...connections.keys()]) {
      remove(socket)
      socket.disconnect(true)
    }
    releaseHold()
  }

  return { namespace, tick, stop }
}
