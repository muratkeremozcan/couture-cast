// Learning path Step 108: Premium state resilience.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-108-premium-state-resilience
import 'reflect-metadata'
import { createServer, type Server as HttpServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { randomUUID } from 'node:crypto'
import { PrismaClient, type Prisma } from '@prisma/client'
import { ServiceUnavailableException, UnauthorizedException } from '@nestjs/common'
import { Server } from 'socket.io'
import { Manager, type Socket } from 'socket.io-client'
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import {
  premiumAvailabilityEventSchema,
  premiumConnectedEventSchema,
  premiumUpdateEventSchema,
} from '@couture/api-client/contracts/http'
import { AccessTokenIdentityService } from '../src/modules/auth/access-token-identity.service.js'
import { GuardianConsentStateService } from '../src/modules/auth/guardian-consent-state.service.js'
import {
  CommunityAuthorizationBudget,
  CommunityConnectionGate,
} from '../src/modules/community/community-availability.js'
import { COMMUNITY_AUTHORIZATION_BUDGET_MS } from '../src/modules/community/community-authorization-budget.js'
import { birthdateForAge } from '../src/testing/birthdate.js'
import {
  attachPremiumRealtime,
  type PremiumRealtimeDependencies,
  type PremiumRealtimeOptions,
} from '../src/realtime/premium-realtime.js'
import { createCommunityRealtimeServer } from '../src/realtime/community-realtime.server.js'
import { CommunityAccessService } from '../src/modules/community/community-access.service.js'
import { CommunityStreamRepository } from '../src/modules/community/community-stream.repository.js'
import { CommunityFlagEvaluationService } from '../src/modules/feature-flags/community-flag-evaluation.service.js'
import { FeatureFlagsService } from '../src/modules/feature-flags/feature-flags.service.js'
import { FeatureFlagsRepository } from '../src/modules/feature-flags/feature-flags.repository.js'
import { useGuardianConsentPolicy } from './helpers/guardian-consent-policy.js'
import { noComplimentaryGrants } from './helpers/no-complimentary-grants.js'
import { PremiumEntitlementService } from '../src/modules/commerce/premium-entitlement.service.js'
import { probeIntegrationSchema } from './helpers/integration-schema-probe.js'
import { deleteMembers } from './helpers/privacy-guards.js'

/**
 * Story CC-8.5 AC4 over real PostgreSQL and a real Socket.IO server: when the server records an
 * entitlement change, a content-free `premium:update` reaches that member's sockets and nobody
 * else's. The `/premium` namespace detects recorded changes itself (spec Decision 4): it reads one
 * batched premium head per tick for the members it holds sockets for and rings on a change.
 *
 * Most cases attach the namespace to their own server with a tick interval no test reaches and
 * drive `tick()` by hand, so every assertion is ordered, never timed. 8.5-INT-AC4-10 proves the
 * real `/api/realtime` server carries the namespace.
 *
 * Exact counts are read behind an ordering fence: each client's `/premium` socket shares one
 * engine connection with a `/fence` namespace whose ack is written after every packet the server
 * emitted before it, so an update cannot still be in flight when a count is read.
 *
 * Review fixes pinned here: F3 (handshake and tick reads wait at the admission gate shared with
 * `/community`, concurrent baselines of one member share one read, a reconnect burst never holds
 * more than the gate's connections), F11 (a teen passes the commerce guardian-consent check at
 * admission and again on the 4 to 6 s revalidation cadence) and F4 (a deleted subscription moves
 * the head).
 */

const databaseUrl =
  process.env.INTEGRATION_TEST_DATABASE_URL ??
  process.env.DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:54322/postgres'

const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } })
const identity = new AccessTokenIdentityService(prisma)
const ORIGIN = 'https://premium85.synthetic.test'
const namespaceTag = `premium85-${randomUUID().slice(0, 8)}`

const sockets: Socket[] = []
const closers: (() => Promise<void>)[] = []
const members: string[] = []

// Read once: with no integration database (the year-ahead unit lane, a laptop without one) every
// case skips itself, as the tier's global setup expects, and teardown touches nothing.
let databaseReady = false

beforeAll(async () => {
  vi.stubEnv('TEST_ENV', 'local')
  databaseReady = await probeIntegrationSchema(prisma, 'premium-realtime.integration', [
    'User',
    'UserProfile',
    'PremiumEntitlement',
    'BillingEvent',
  ])
})

beforeEach((context) => {
  if (!databaseReady) context.skip()
})

afterEach(async () => {
  sockets.splice(0).forEach((socket) => socket.disconnect())
  for (const close of closers.splice(0).reverse()) await close()
})

afterAll(async () => {
  if (databaseReady) {
    await prisma.userProfile.deleteMany({ where: { user_id: { in: members } } })
    for (const id of members) {
      await prisma.billingEvent.deleteMany({ where: { user_id: id } })
      await deleteMembers(prisma, { id })
    }
  }
  await prisma.$disconnect()
  vi.unstubAllEnvs()
})

function fixtureToken(
  member: string,
  expires = Date.now() + 60_000,
  role: 'guardian' | 'teen' = 'guardian'
) {
  // Explicit local fixture-auth lane, the same one the community realtime suite uses.
  return `e30.${Buffer.from(
    JSON.stringify({
      sub: member,
      role,
      exp: Math.floor(expires / 1000),
      e2e: 'couturecast-mobile-e2e',
    })
  ).toString('base64url')}.couturecast-mobile-e2e`
}

async function member(): Promise<string> {
  const user = await prisma.user.create({
    data: { email: `${namespaceTag}-${members.length}@synthetic.test` },
  })
  members.push(user.id)
  return user.id
}

type QueryRaw = PremiumRealtimeDependencies['prisma']['$queryRaw']

/** A counting pass-through over the real client, so a test can read every head statement. */
function countingPrisma(fail?: { next: boolean }) {
  const calls: Prisma.Sql[] = []
  const queryRaw = ((query: Prisma.Sql) => {
    calls.push(query)
    if (fail?.next) {
      fail.next = false
      return Promise.reject(Object.assign(new Error('boom'), { code: 'P1001' }))
    }
    return prisma.$queryRaw(query)
  }) as unknown as QueryRaw
  return { client: { $queryRaw: queryRaw }, calls }
}

async function premiumServer(
  options: {
    prismaClient?: Pick<PrismaClient, '$queryRaw'>
    identityService?: PremiumRealtimeDependencies['identity']
    consent?: PremiumRealtimeDependencies['consent']
    gate?: CommunityConnectionGate
    logger?: { warn: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> }
  } = {}
) {
  const http: HttpServer = createServer()
  const ioServer = new Server(http, {
    path: '/api/realtime',
    addTrailingSlash: false,
    transports: ['websocket'],
    serveClient: false,
  })
  // The ordering fence: an ack on this namespace rides the same engine connection as `/premium`,
  // so it is written after every `premium:*` packet the server emitted before it.
  ioServer.of('/fence').on('connection', (socket) => {
    socket.on('fence', (ack: () => void) => ack())
  })
  const premium = attachPremiumRealtime(
    ioServer,
    () =>
      Promise.resolve({
        prisma: options.prismaClient ?? prisma,
        identity: options.identityService ?? identity,
        ...(options.consent ? { consent: options.consent } : {}),
        origins: [ORIGIN],
      }),
    {
      // Never reached by a test: every tick is driven by hand.
      tickIntervalMs: 3_600_000,
      ...(options.gate ? { gate: options.gate } : {}),
      ...(options.logger
        ? {
            logger: options.logger as unknown as NonNullable<
              PremiumRealtimeOptions['logger']
            >,
          }
        : {}),
    }
  )
  closers.push(async () => {
    premium.stop()
    await ioServer.close()
  })
  await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve))
  return {
    baseUrl: `http://127.0.0.1:${(http.address() as AddressInfo).port}`,
    premium,
  }
}

type Recorder = {
  socket: Socket
  fence: Socket
  updates: unknown[]
  connected: unknown[]
  availability: unknown[]
}

function client(baseUrl: string, token?: string, origin: string = ORIGIN): Recorder {
  // One manager per client: `/premium` and `/fence` share its single engine connection.
  const manager = new Manager(baseUrl, {
    path: '/api/realtime',
    addTrailingSlash: false,
    transports: ['websocket'],
    reconnection: false,
    autoConnect: false,
    extraHeaders: { Origin: origin },
  })
  const socket = manager.socket('/premium', { auth: token ? { token } : {} })
  const fence = manager.socket('/fence')
  sockets.push(socket, fence)
  const recorder: Recorder = {
    socket,
    fence,
    updates: [],
    connected: [],
    availability: [],
  }
  socket.on('premium:update', (event: unknown) => recorder.updates.push(event))
  socket.on('premium:connected', (event: unknown) => recorder.connected.push(event))
  socket.on('premium:availability', (event: unknown) => recorder.availability.push(event))
  return recorder
}

async function connect(recorder: Recorder) {
  const connected = new Promise<void>((resolve, reject) => {
    recorder.socket.once('premium:connected', () => resolve())
    recorder.socket.once('connect_error', reject)
  })
  recorder.socket.connect()
  await connected
}

async function refused(recorder: Recorder): Promise<Error & { data?: unknown }> {
  const failure = new Promise<Error & { data?: unknown }>((resolve, reject) => {
    recorder.socket.once('connect_error', resolve)
    recorder.socket.once('premium:connected', () => reject(new Error('connected')))
  })
  recorder.socket.connect()
  return failure
}

/** Resolves when the recorder holds `count` updates. */
/**
 * Asserts the recorder holds exactly `count` updates once everything the server emitted so far
 * has arrived: the `/fence` ack is written after every earlier packet on the same connection, so
 * an extra update from an earlier tick cannot still be in flight when the count is read.
 */
async function updates(recorder: Recorder, count: number) {
  if (!recorder.fence.connected) {
    const ready = new Promise<void>((resolve) =>
      recorder.fence.once('connect', () => resolve())
    )
    recorder.fence.connect()
    await ready
  }
  await recorder.fence.timeout(5_000).emitWithAck('fence')
  expect(recorder.updates).toHaveLength(count)
}

const PERIOD_END = new Date('2030-01-01T00:00:00.000Z')

async function grantEntitlement(userId: string, willRenew = true) {
  await prisma.premiumEntitlement.upsert({
    where: { user_id: userId },
    create: {
      user_id: userId,
      status: 'active',
      store: 'stripe',
      product_id: 'premium_monthly',
      will_renew: willRenew,
      current_period_end: PERIOD_END,
      synced_at: new Date(),
      last_event_occurred_at: new Date(),
      last_event_id: `${namespaceTag}-${randomUUID()}`,
    },
    update: { will_renew: willRenew },
  })
}

describe('8.5 AC4 premium:update on /api/realtime', () => {
  it('8.5-INT-AC4-01 refuses a foreign origin, a missing bearer and an expired bearer, and accepts a member with one content-free premium:connected', async () => {
    const { baseUrl } = await premiumServer()
    const id = await member()

    await expect(
      refused(client(baseUrl, fixtureToken(id), 'https://evil.example'))
    ).resolves.toBeInstanceOf(Error)
    await expect(refused(client(baseUrl))).resolves.toBeInstanceOf(Error)
    await expect(
      refused(client(baseUrl, fixtureToken(id, Date.now() - 1_000)))
    ).resolves.toBeInstanceOf(Error)

    const accepted = client(baseUrl, fixtureToken(id))
    await connect(accepted)
    expect(accepted.connected).toEqual([{ version: 1 }])
    expect(premiumConnectedEventSchema.safeParse(accepted.connected[0]).success).toBe(
      true
    )
  })

  it('8.5-INT-AC4-02 the handshake reads the baseline, so a tick with no change rings nothing', async () => {
    const { baseUrl, premium } = await premiumServer()
    const id = await member()
    await grantEntitlement(id)
    const socket = client(baseUrl, fixtureToken(id))
    await connect(socket)

    await premium.tick()
    await premium.tick()
    // Sentinel: a real change after two quiet ticks yields exactly one update in total.
    await grantEntitlement(id, false)
    await premium.tick()

    await updates(socket, 1)
    expect(socket.updates[0]).toEqual({ version: 1, type: 'premium:update' })
    expect(premiumUpdateEventSchema.safeParse(socket.updates[0]).success).toBe(true)
  })

  it("8.5-INT-AC4-03 a change rings only that member's sockets, every one of them", async () => {
    const { baseUrl, premium } = await premiumServer()
    const alice = await member()
    const bob = await member()
    const aliceWeb = client(baseUrl, fixtureToken(alice))
    const alicePhone = client(baseUrl, fixtureToken(alice))
    const bobWeb = client(baseUrl, fixtureToken(bob))
    await Promise.all([connect(aliceWeb), connect(alicePhone), connect(bobWeb)])

    await grantEntitlement(alice)
    await premium.tick()
    await updates(aliceWeb, 1)
    await updates(alicePhone, 1)

    // Sentinel for Bob: his own later change arrives as his first and only update.
    await grantEntitlement(bob)
    await premium.tick()
    await updates(bobWeb, 1)
    // Each Alice connection is fenced after Bob's tick, so an update wrongly sent to her by that
    // tick would already be counted here.
    await updates(aliceWeb, 1)
    await updates(alicePhone, 1)
  })

  it('8.5-INT-AC4-04 every recorded writer moves the head: entitlement row, renewal flag, complimentary grant and revoke, Stripe subscription event', async () => {
    const { baseUrl, premium } = await premiumServer()
    const id = await member()
    const socket = client(baseUrl, fixtureToken(id))
    await connect(socket)

    await grantEntitlement(id)
    await premium.tick()
    await updates(socket, 1)

    await grantEntitlement(id, false)
    await premium.tick()
    await updates(socket, 2)

    const grant = await prisma.complimentaryAccessGrant.create({
      data: { member_id: id, reason: `${namespaceTag} family` },
    })
    await premium.tick()
    await updates(socket, 3)

    await prisma.complimentaryAccessGrant.update({
      where: { id: grant.id },
      data: { revoked_at: new Date(), revoke_reason: `${namespaceTag} ended` },
    })
    await premium.tick()
    await updates(socket, 4)

    await prisma.billingEvent.create({
      data: {
        provider: 'stripe',
        external_event_id: `${namespaceTag}_${randomUUID()}`,
        event_type: 'customer.subscription.updated',
        user_id: id,
        store: 'stripe',
        product_id: 'premium_monthly',
        payload: { eventType: 'customer.subscription.updated', cancelAtPeriodEnd: true },
        occurred_at: new Date(),
      },
    })
    await premium.tick()
    await updates(socket, 5)
    for (const event of socket.updates) {
      expect(event).toEqual({ version: 1, type: 'premium:update' })
    }
  })

  it('8.5-INT-AC4-05 a write that changes nothing the plan shows (a ledger pull stamping synced_at, a non-subscription Stripe event) rings nothing', async () => {
    const { baseUrl, premium } = await premiumServer()
    const id = await member()
    await grantEntitlement(id)
    const socket = client(baseUrl, fixtureToken(id))
    await connect(socket)

    await prisma.premiumEntitlement.update({
      where: { user_id: id },
      data: {
        synced_at: new Date(Date.now() + 1_000),
        last_event_id: `${namespaceTag}-pull`,
      },
    })
    await prisma.billingEvent.create({
      data: {
        provider: 'stripe',
        external_event_id: `${namespaceTag}_${randomUUID()}`,
        event_type: 'invoice.paid',
        user_id: id,
        store: 'stripe',
        payload: { eventType: 'invoice.paid' },
        occurred_at: new Date(),
      },
    })
    await premium.tick()

    await grantEntitlement(id, false)
    await premium.tick()
    await updates(socket, 1)
  })

  it('8.5-INT-AC4-06 one batched statement per tick for every connected member, none with no sockets, and a disconnected member leaves the query', async () => {
    const counting = countingPrisma()
    const { baseUrl, premium } = await premiumServer({ prismaClient: counting.client })
    const alice = await member()
    const bob = await member()

    await premium.tick()
    expect(counting.calls).toHaveLength(0)

    const aliceWeb = client(baseUrl, fixtureToken(alice))
    const alicePhone = client(baseUrl, fixtureToken(alice))
    const bobWeb = client(baseUrl, fixtureToken(bob))
    await Promise.all([connect(aliceWeb), connect(alicePhone), connect(bobWeb)])
    const handshakeReads = counting.calls.length

    await premium.tick()
    expect(counting.calls.length - handshakeReads).toBe(1)
    const memberList = (sql: Prisma.Sql) =>
      sql.values.find(
        (value): value is string[] =>
          Array.isArray(value) &&
          value.length > 0 &&
          value.every((item) => members.includes(item as string))
      )
    expect([...(memberList(counting.calls.at(-1)!) ?? [])].sort()).toEqual(
      [alice, bob].sort()
    )

    const bobGone = new Promise<void>((resolve) =>
      bobWeb.socket.once('disconnect', () => resolve())
    )
    bobWeb.socket.disconnect()
    await bobGone
    await vi.waitFor(async () => {
      const before = counting.calls.length
      await premium.tick()
      expect(counting.calls.length - before).toBe(1)
      expect(memberList(counting.calls.at(-1)!)).toEqual([alice])
    })

    aliceWeb.socket.disconnect()
    alicePhone.socket.disconnect()
    await vi.waitFor(async () => {
      const before = counting.calls.length
      await premium.tick()
      expect(counting.calls.length).toBe(before)
    })
  })

  it('8.5-INT-AC4-07 a failed tick logs a reason only, tells each socket unavailable and disconnects it, and the loop survives', async () => {
    const fail = { next: false }
    const counting = countingPrisma(fail)
    const logger = { warn: vi.fn(), error: vi.fn() }
    const { baseUrl, premium } = await premiumServer({
      prismaClient: counting.client,
      logger,
    })
    const id = await member()
    const socket = client(baseUrl, fixtureToken(id))
    await connect(socket)
    // The fence namespace rides the same engine connection, as `/community` does for a client
    // that multiplexes both on one manager.
    await updates(socket, 0)
    const dropped = new Promise<void>((resolve) =>
      socket.socket.once('disconnect', () => resolve())
    )

    fail.next = true
    await premium.tick()
    await dropped

    // CodeRabbit review: the failure leaves `/premium` only; the shared connection and every
    // other namespace on it stay open.
    expect(socket.socket.connected).toBe(false)
    expect(socket.fence.connected).toBe(true)
    await expect(
      socket.fence.timeout(5_000).emitWithAck('fence')
    ).resolves.toBeUndefined()

    expect(socket.availability).toEqual([{ version: 1, status: 'unavailable' }])
    expect(premiumAvailabilityEventSchema.safeParse(socket.availability[0]).success).toBe(
      true
    )
    expect(logger.error).toHaveBeenCalledTimes(1)
    const logged = JSON.stringify(logger.error.mock.calls[0])
    expect(logged).toContain('P1001')
    expect(logged).not.toContain(id)

    // The loop survives: a fresh connection is served and rings on the next change.
    const again = client(baseUrl, fixtureToken(id))
    await connect(again)
    await grantEntitlement(id)
    await premium.tick()
    await updates(again, 1)
  })

  it('8.5-INT-AC4-08 a member with nothing recorded yet still rings on the first purchase', async () => {
    const { baseUrl, premium } = await premiumServer()
    const id = await member()
    const socket = client(baseUrl, fixtureToken(id))
    await connect(socket)

    await premium.tick()
    await grantEntitlement(id)
    await premium.tick()
    await updates(socket, 1)
  })

  it.for([
    [
      'an affirmative denial',
      () => new UnauthorizedException('Invalid access token'),
      'denied',
    ],
    ['an identity outage', () => new ServiceUnavailableException('down'), 'unavailable'],
  ] as const)(
    '8.5-INT-AC4-09 %s at the identity check refuses the handshake with that status and never connects',
    async ([, failure, status]) => {
      const { baseUrl } = await premiumServer({
        identityService: { resolveIdentity: () => Promise.reject(failure()) },
      })
      const id = await member()

      const error = await refused(client(baseUrl, fixtureToken(id)))
      expect(error.data).toEqual({ version: 1, status })
      expect(premiumAvailabilityEventSchema.safeParse(error.data).success).toBe(true)
    }
  )
})

describe('8.5 AC4 the real /api/realtime server carries /premium', () => {
  it('8.5-INT-AC4-10 createCommunityRealtimeServer accepts a member on /premium', async () => {
    const remote = { getFeatureFlagValue: vi.fn(() => Promise.resolve<unknown>(true)) }
    const access = new CommunityAccessService(
      prisma,
      new FeatureFlagsService(
        new FeatureFlagsRepository(prisma),
        remote,
        new CommunityFlagEvaluationService(prisma, remote, noComplimentaryGrants),
        noComplimentaryGrants
      )
    )
    const runtime = createCommunityRealtimeServer(() =>
      Promise.resolve({
        prisma,
        access,
        streams: new CommunityStreamRepository(prisma),
        identity,
        origins: [ORIGIN],
      })
    )
    closers.push(() => runtime.close())
    await new Promise<void>((resolve) => runtime.server.listen(0, '127.0.0.1', resolve))
    const baseUrl = `http://127.0.0.1:${(runtime.server.address() as AddressInfo).port}`
    const id = await member()

    const socket = client(baseUrl, fixtureToken(id))
    await connect(socket)
    expect(socket.connected).toEqual([{ version: 1 }])
  })
})

/** An open-once latch: work awaiting `opened` runs only after `open()`. */
function latch() {
  let open: () => void = () => undefined
  const opened = new Promise<void>((resolve) => (open = resolve))
  return { opened, open }
}

/** Lets every handshake continuation already queued run before a count is read. */
const drain = () => new Promise<void>((resolve) => setTimeout(resolve, 25))

/** A pass-through identity that counts resolved handshakes, so a test knows they all got past it. */
function countingIdentity() {
  let resolved = 0
  const service: PremiumRealtimeDependencies['identity'] = {
    resolveIdentity: async (token: string) => {
      const result = await identity.resolveIdentity(token)
      resolved += 1
      return result
    },
  }
  return { service, resolved: () => resolved }
}

/** A real-database head client whose statements wait until the test opens the latch. */
function heldPrisma() {
  const calls: Prisma.Sql[] = []
  const hold = latch()
  const queryRaw = (async (query: Prisma.Sql) => {
    calls.push(query)
    await hold.opened
    return prisma.$queryRaw(query)
  }) as unknown as QueryRaw
  return { client: { $queryRaw: queryRaw }, calls, open: hold.open }
}

/** The member ids a head statement reads. */
const readMembers = (sql: Prisma.Sql) =>
  sql.values.find(
    (value): value is string[] =>
      Array.isArray(value) &&
      value.length > 0 &&
      value.every((item) => members.includes(item as string))
  )

/** Takes one of the gate's connections and holds it until `free()`. */
function occupy(gate: CommunityConnectionGate) {
  const hold = latch()
  const done = gate.run(
    new CommunityAuthorizationBudget(undefined, gate),
    () => hold.opened
  )
  return { free: hold.open, done }
}

describe('8.5 review F3: /premium database work waits at the shared admission gate', () => {
  it('8.5-INT-F3-01 concurrent handshakes of one member share one baseline read, other members keep their own, and a later handshake reads afresh', async () => {
    const held = heldPrisma()
    const counter = countingIdentity()
    const { baseUrl, premium } = await premiumServer({
      prismaClient: held.client,
      identityService: counter.service,
    })
    const alice = await member()
    const bob = await member()
    const aliceSockets = [alice, alice, alice].map((id) =>
      client(baseUrl, fixtureToken(id))
    )
    const bobSocket = client(baseUrl, fixtureToken(bob))

    const connecting = [...aliceSockets, bobSocket].map(connect)
    await vi.waitFor(() => expect(counter.resolved()).toBe(4))
    await drain()

    // Every handshake is past identity and waiting on its baseline: one read per member.
    expect(held.calls).toHaveLength(2)
    expect(held.calls.map((sql) => readMembers(sql)).sort()).toEqual(
      [[alice], [bob]].sort()
    )
    held.open()
    await Promise.all(connecting)
    expect(held.calls).toHaveLength(2)

    // The shared read is each socket's real baseline: one change rings each of Alice's sockets
    // exactly once and Bob's none.
    await grantEntitlement(alice)
    await premium.tick()
    for (const socket of aliceSockets) await updates(socket, 1)
    await updates(bobSocket, 0)

    // Sharing lasts only while the read is in flight: a later handshake reads its own baseline.
    const before = held.calls.length
    await connect(client(baseUrl, fixtureToken(alice)))
    expect(held.calls.length - before).toBe(1)
    expect(readMembers(held.calls.at(-1)!)).toEqual([alice])
  })

  it('8.5-INT-F3-02 handshake and tick head reads each wait for a gate connection', async () => {
    const gate = new CommunityConnectionGate(1)
    const counting = countingPrisma()
    const counter = countingIdentity()
    const { baseUrl, premium } = await premiumServer({
      prismaClient: counting.client,
      identityService: counter.service,
      gate,
    })
    const id = await member()

    const handshakeHolder = occupy(gate)
    const socket = client(baseUrl, fixtureToken(id))
    const connecting = connect(socket)
    await vi.waitFor(() => expect(counter.resolved()).toBe(1))
    await drain()
    expect(counting.calls).toHaveLength(0)
    expect(socket.connected).toEqual([])

    handshakeHolder.free()
    await handshakeHolder.done
    await connecting
    expect(counting.calls).toHaveLength(1)

    const tickHolder = occupy(gate)
    const ticking = premium.tick()
    await drain()
    expect(counting.calls).toHaveLength(1)

    tickHolder.free()
    await tickHolder.done
    await ticking
    expect(counting.calls).toHaveLength(2)
    expect(readMembers(counting.calls.at(-1)!)).toEqual([id])
  })

  it('8.5-INT-F3-03 a handshake that gets no gate connection within its deadline is refused unavailable without reading', async () => {
    const gate = new CommunityConnectionGate(1)
    const counting = countingPrisma()
    const { baseUrl } = await premiumServer({ prismaClient: counting.client, gate })
    const id = await member()

    const holder = occupy(gate)
    const started = performance.now()
    const error = await refused(client(baseUrl, fixtureToken(id)))
    const waited = performance.now() - started
    holder.free()
    await holder.done

    expect(error.data).toEqual({ version: 1, status: 'unavailable' })
    expect(counting.calls).toHaveLength(0)
    // Refused at the handshake deadline, not before it and not long after.
    expect(waited).toBeGreaterThanOrEqual(COMMUNITY_AUTHORIZATION_BUDGET_MS - 50)
    expect(waited).toBeLessThan(COMMUNITY_AUTHORIZATION_BUDGET_MS + 1_000)
  }, 10_000)

  it('8.5-INT-F3-04 on the real server a premium reconnect burst never holds more than the five shared connections, and a Community connection made during it is still admitted', async () => {
    const DATABASE_CONNECTIONS = 5
    const HOLD_MS = 150
    let inFlight = 0
    let peak = 0
    /** Counts every unit of database work both namespaces send through the shared client. */
    const metered = async <T>(work: () => Promise<T>): Promise<T> => {
      inFlight += 1
      peak = Math.max(peak, inFlight)
      try {
        await new Promise((resolve) => setTimeout(resolve, HOLD_MS))
        return await work()
      } finally {
        inFlight -= 1
      }
    }
    const sharedClient = {
      $queryRaw: (query: Prisma.Sql) => metered(() => prisma.$queryRaw(query)),
      communityStreamHead: {
        findMany: (args: Prisma.CommunityStreamHeadFindManyArgs) =>
          metered(() => prisma.communityStreamHead.findMany(args)),
      },
    } as unknown as PrismaClient
    const runtime = createCommunityRealtimeServer(() =>
      Promise.resolve({
        prisma: sharedClient,
        // An assert-only adapter takes one gate connection per check, like the real service.
        access: {
          assert: () => metered(() => prisma.$queryRaw`SELECT 1`).then(() => undefined),
        },
        streams: new CommunityStreamRepository(prisma),
        identity,
        origins: [ORIGIN],
      })
    )
    closers.push(() => runtime.close())
    await new Promise<void>((resolve) => runtime.server.listen(0, '127.0.0.1', resolve))
    const baseUrl = `http://127.0.0.1:${(runtime.server.address() as AddressInfo).port}`
    const burstMembers: string[] = []
    for (let index = 0; index < 15; index += 1) burstMembers.push(await member())
    const communityMember = await member()

    const burst = burstMembers.map((id) => client(baseUrl, fixtureToken(id)))
    const connecting = burst.map(connect)
    await vi.waitFor(() => expect(inFlight).toBe(DATABASE_CONNECTIONS))

    // Community connects while the burst holds every connection and ten more wait.
    const manager = new Manager(baseUrl, {
      path: '/api/realtime',
      addTrailingSlash: false,
      transports: ['websocket'],
      reconnection: false,
      autoConnect: false,
      extraHeaders: { Origin: ORIGIN },
    })
    const community = manager.socket('/community', {
      auth: { token: fixtureToken(communityMember) },
    })
    sockets.push(community)
    const admitted = new Promise<unknown>((resolve, reject) => {
      community.once('community:connected', resolve)
      community.once('connect_error', reject)
    })
    community.connect()

    await expect(admitted).resolves.toMatchObject({ version: 1 })
    await Promise.all(connecting)
    expect(burst.every((socket) => socket.connected.length === 1)).toBe(true)
    expect(peak).toBe(DATABASE_CONNECTIONS)
  }, 20_000)

  /*
   * CodeRabbit review: an email OTP token (no trusted app user id or role) makes identity read
   * the app user and the profile. Those reads take a slot of the same shared gate on both
   * namespaces, while the Supabase call holds none. Fixture tokens (F3-04) skip those reads.
   */
  it('8.5-INT-F3-05 on the real server, email OTP identity reads on /premium and /community wait at the shared gate: a mixed burst never holds more than the five shared connections', async () => {
    const DATABASE_CONNECTIONS = 5
    const HOLD_MS = 100
    let inFlight = 0
    let peak = 0
    let supabaseCalls = 0
    const metered = async <T>(work: () => Promise<T>): Promise<T> => {
      inFlight += 1
      peak = Math.max(peak, inFlight)
      try {
        await new Promise((resolve) => setTimeout(resolve, HOLD_MS))
        return await work()
      } finally {
        inFlight -= 1
      }
    }
    // The real service's email OTP path: the Supabase call, then the app user and profile reads
    // through whatever database reader the handshake passes (a direct read when none).
    const otpIdentity: Pick<AccessTokenIdentityService, 'resolveIdentity'> = {
      resolveIdentity: async (token, request, database = (read) => read()) => {
        const { userId, role } = await identity.resolveIdentity(token, request)
        supabaseCalls += 1
        await database(() =>
          metered(() => prisma.user.findUniqueOrThrow({ where: { id: userId } }))
        )
        await database(() =>
          metered(() => prisma.userProfile.findUnique({ where: { user_id: userId } }))
        )
        return { userId, role }
      },
    }
    const sharedClient = {
      $queryRaw: (query: Prisma.Sql) => metered(() => prisma.$queryRaw(query)),
      communityStreamHead: {
        findMany: (args: Prisma.CommunityStreamHeadFindManyArgs) =>
          metered(() => prisma.communityStreamHead.findMany(args)),
      },
    } as unknown as PrismaClient
    const runtime = createCommunityRealtimeServer(() =>
      Promise.resolve({
        prisma: sharedClient,
        access: {
          assert: () => metered(() => prisma.$queryRaw`SELECT 1`).then(() => undefined),
        },
        streams: new CommunityStreamRepository(prisma),
        identity: otpIdentity,
        origins: [ORIGIN],
      })
    )
    closers.push(() => runtime.close())
    await new Promise<void>((resolve) => runtime.server.listen(0, '127.0.0.1', resolve))
    const baseUrl = `http://127.0.0.1:${(runtime.server.address() as AddressInfo).port}`
    const premiumMembers: string[] = []
    for (let index = 0; index < 8; index += 1) premiumMembers.push(await member())
    const communityMembers: string[] = []
    for (let index = 0; index < 4; index += 1) communityMembers.push(await member())

    const premiumBurst = premiumMembers.map((id) => client(baseUrl, fixtureToken(id)))
    const premiumConnecting = premiumBurst.map(connect)
    const communityAdmitted = communityMembers.map((id) => {
      const manager = new Manager(baseUrl, {
        path: '/api/realtime',
        addTrailingSlash: false,
        transports: ['websocket'],
        reconnection: false,
        autoConnect: false,
        extraHeaders: { Origin: ORIGIN },
      })
      const community = manager.socket('/community', {
        auth: { token: fixtureToken(id) },
      })
      sockets.push(community)
      const admitted = new Promise<unknown>((resolve, reject) => {
        community.once('community:connected', resolve)
        community.once('connect_error', reject)
      })
      community.connect()
      return admitted
    })

    await Promise.all([...premiumConnecting, ...communityAdmitted])
    expect(premiumBurst.every((socket) => socket.connected.length === 1)).toBe(true)
    expect(supabaseCalls).toBe(premiumMembers.length + communityMembers.length)
    expect(peak).toBe(DATABASE_CONNECTIONS)
  }, 20_000)
})

describe('8.5 review F11: /premium applies the commerce guardian-consent check to a teen', () => {
  useGuardianConsentPolicy('required_13_15')

  const LOCKED = {
    accountStatus: 'pending_guardian_consent',
    guardianConsentRequired: true,
  }
  const CONSENTED = { accountStatus: 'active', guardianConsentRequired: false }

  async function teen(compliance: typeof LOCKED | typeof CONSENTED): Promise<string> {
    const user = await prisma.user.create({
      data: {
        email: `${namespaceTag}-teen-${members.length}@synthetic.test`,
        profile: {
          create: { birthdate: birthdateForAge(14), preferences: { compliance } },
        },
      },
    })
    members.push(user.id)
    return user.id
  }

  /**
   * The real consent service, fresh per check so its 30 s cache never hides a database change,
   * with every check counted.
   */
  function consentService() {
    const checked: string[] = []
    const service: NonNullable<PremiumRealtimeDependencies['consent']> = {
      canTeenAccess: (userId: string) => {
        checked.push(userId)
        return new GuardianConsentStateService(prisma).canTeenAccess(userId)
      },
    }
    return { service, checked }
  }

  /** Moves the revalidation clock (`performance.now`) forward without touching `Date.now`. */
  function advanceRevalidationClock() {
    const started = performance.now()
    const startedAt = Date.now()
    let offset = 0
    // Real elapsed time from the wall clock plus the offset, so the clock keeps moving.
    const spy = vi
      .spyOn(performance, 'now')
      .mockImplementation(() => started + (Date.now() - startedAt) + offset)
    return {
      by: (ms: number) => {
        offset += ms
      },
      restore: () => spy.mockRestore(),
    }
  }

  it('8.5-INT-F11-01 a consent-locked teen is refused at admission as denied and never connects', async () => {
    const consent = consentService()
    const { baseUrl } = await premiumServer({ consent: consent.service })
    const id = await teen(LOCKED)

    const error = await refused(client(baseUrl, fixtureToken(id, undefined, 'teen')))

    expect(error.data).toEqual({ version: 1, status: 'denied' })
    expect(premiumAvailabilityEventSchema.safeParse(error.data).success).toBe(true)
    expect(consent.checked).toEqual([id])
  })

  it('8.5-INT-F11-02 a consented teen is admitted and hears their own premium change', async () => {
    const consent = consentService()
    const { baseUrl, premium } = await premiumServer({ consent: consent.service })
    const id = await teen(CONSENTED)
    const socket = client(baseUrl, fixtureToken(id, undefined, 'teen'))

    await connect(socket)
    expect(socket.connected).toEqual([{ version: 1 }])
    expect(consent.checked).toEqual([id])

    await grantEntitlement(id)
    await premium.tick()
    await updates(socket, 1)
    expect(socket.availability).toEqual([])
  })

  it('8.5-INT-F11-03 a teen is refused as denied when no consent service is wired, never admitted unchecked', async () => {
    const { baseUrl } = await premiumServer()
    const id = await teen(CONSENTED)

    const error = await refused(client(baseUrl, fixtureToken(id, undefined, 'teen')))

    expect(error.data).toEqual({ version: 1, status: 'denied' })
  })

  it('8.5-INT-F11-04 an adult is admitted without a consent check, with or without a consent service', async () => {
    const refusing = { canTeenAccess: vi.fn(() => Promise.resolve(false)) }
    const withService = await premiumServer({ consent: refusing })
    const withoutService = await premiumServer()
    const id = await member()

    const first = client(withService.baseUrl, fixtureToken(id))
    const second = client(withoutService.baseUrl, fixtureToken(id))
    await connect(first)
    await connect(second)

    expect(first.connected).toEqual([{ version: 1 }])
    expect(second.connected).toEqual([{ version: 1 }])
    await withService.premium.tick()
    await updates(first, 0)
    expect(first.availability).toEqual([])
    expect(refusing.canTeenAccess).not.toHaveBeenCalled()
  })

  it('8.5-INT-F11-05 consent revoked on an open socket: no check before the 4 s cadence, then the next due tick sends denied and disconnects the teen only', async () => {
    const consent = consentService()
    const { baseUrl, premium } = await premiumServer({ consent: consent.service })
    const teenId = await teen(CONSENTED)
    const adultId = await member()
    const teenSocket = client(baseUrl, fixtureToken(teenId, undefined, 'teen'))
    const adultSocket = client(baseUrl, fixtureToken(adultId))
    await connect(teenSocket)
    await connect(adultSocket)
    expect(consent.checked).toEqual([teenId])

    await prisma.userProfile.update({
      where: { user_id: teenId },
      data: { preferences: { compliance: LOCKED } },
    })

    const clock = advanceRevalidationClock()
    try {
      // Inside the 4 to 6 s cadence the teen is not checked again, so nothing changes yet.
      await premium.tick()
      await updates(teenSocket, 0)
      expect(consent.checked).toEqual([teenId])
      expect(teenSocket.availability).toEqual([])
      expect(teenSocket.socket.connected).toBe(true)

      // Past the longest jittered interval the check is due and the revocation lands.
      clock.by(6_001)
      const dropped = new Promise<void>((resolve) =>
        teenSocket.socket.once('disconnect', () => resolve())
      )
      await premium.tick()
      await dropped
    } finally {
      clock.restore()
    }

    expect(consent.checked).toEqual([teenId, teenId])
    expect(teenSocket.availability).toEqual([{ version: 1, status: 'denied' }])
    expect(
      premiumAvailabilityEventSchema.safeParse(teenSocket.availability[0]).success
    ).toBe(true)
    // The adult on the same tick is untouched and still rings on their own change.
    await grantEntitlement(adultId)
    await premium.tick()
    await updates(adultSocket, 1)
    expect(adultSocket.availability).toEqual([])
  })

  it('8.5-INT-F11-06 a consent check outage refuses admission as unavailable, and on an open socket sends unavailable', async () => {
    let failing = true
    const flaky = {
      canTeenAccess: vi.fn(() =>
        failing
          ? Promise.reject(Object.assign(new Error('down'), { code: 'P1001' }))
          : Promise.resolve(true)
      ),
    }
    const { baseUrl, premium } = await premiumServer({ consent: flaky })
    const id = await teen(CONSENTED)

    const error = await refused(client(baseUrl, fixtureToken(id, undefined, 'teen')))
    expect(error.data).toEqual({ version: 1, status: 'unavailable' })

    failing = false
    const socket = client(baseUrl, fixtureToken(id, undefined, 'teen'))
    await connect(socket)
    failing = true
    const clock = advanceRevalidationClock()
    try {
      clock.by(6_001)
      const dropped = new Promise<void>((resolve) =>
        socket.socket.once('disconnect', () => resolve())
      )
      await premium.tick()
      await dropped
    } finally {
      clock.restore()
    }
    expect(socket.availability).toEqual([{ version: 1, status: 'unavailable' }])
  })

  it('8.5-INT-F11-07 the real /api/realtime server passes its consent service to /premium: a locked teen is refused, a consented teen admitted', async () => {
    const remote = { getFeatureFlagValue: vi.fn(() => Promise.resolve<unknown>(true)) }
    const access = new CommunityAccessService(
      prisma,
      new FeatureFlagsService(
        new FeatureFlagsRepository(prisma),
        remote,
        new CommunityFlagEvaluationService(prisma, remote, noComplimentaryGrants),
        noComplimentaryGrants
      )
    )
    const runtime = createCommunityRealtimeServer(() =>
      Promise.resolve({
        prisma,
        access,
        streams: new CommunityStreamRepository(prisma),
        identity,
        consent: new GuardianConsentStateService(prisma),
        origins: [ORIGIN],
      })
    )
    closers.push(() => runtime.close())
    await new Promise<void>((resolve) => runtime.server.listen(0, '127.0.0.1', resolve))
    const baseUrl = `http://127.0.0.1:${(runtime.server.address() as AddressInfo).port}`
    const locked = await teen(LOCKED)
    const consented = await teen(CONSENTED)

    const error = await refused(client(baseUrl, fixtureToken(locked, undefined, 'teen')))
    expect(error.data).toEqual({ version: 1, status: 'denied' })

    const socket = client(baseUrl, fixtureToken(consented, undefined, 'teen'))
    await connect(socket)
    expect(socket.connected).toEqual([{ version: 1 }])
  })
})

describe('8.5 review F4: a deleted Stripe subscription moves the head', () => {
  it('8.5-INT-F4-09 a customer.subscription.deleted event rings the member', async () => {
    const { baseUrl, premium } = await premiumServer()
    const id = await member()
    await grantEntitlement(id)
    const socket = client(baseUrl, fixtureToken(id))
    await connect(socket)

    await prisma.billingEvent.create({
      data: {
        provider: 'stripe',
        external_event_id: `${namespaceTag}_${randomUUID()}`,
        event_type: 'customer.subscription.deleted',
        user_id: id,
        store: 'stripe',
        product_id: 'premium_monthly',
        payload: {
          eventType: 'customer.subscription.deleted',
          cancelAtPeriodEnd: false,
          stripeSubscriptionId: `sub_${namespaceTag}`,
        },
        occurred_at: new Date(),
      },
    })
    await premium.tick()
    await updates(socket, 1)
  })

  it('8.5-INT-F4-10 a delayed older event that changes the shown renewal rings, though it is not the newest', async () => {
    const { baseUrl, premium } = await premiumServer()
    const id = await member()
    await grantEntitlement(id)
    const display = new PremiumEntitlementService(
      prisma,
      {} as never,
      {} as never,
      noComplimentaryGrants
    )
    const socket = client(baseUrl, fixtureToken(id))
    await connect(socket)
    const now = Date.now()
    const subscriptionEvent = (
      type: 'customer.subscription.created' | 'customer.subscription.updated',
      subscription: string,
      cancelAtPeriodEnd: boolean,
      occurredAt: Date
    ) =>
      prisma.billingEvent.create({
        data: {
          provider: 'stripe',
          external_event_id: `${namespaceTag}_${randomUUID()}`,
          event_type: type,
          user_id: id,
          store: 'stripe',
          product_id: 'premium_monthly',
          payload: {
            eventType: type,
            cancelAtPeriodEnd,
            stripeSubscriptionId: `sub_${namespaceTag}_${subscription}`,
          },
          occurred_at: occurredAt,
        },
      })

    // Subscription A cancels at the newest instant: the plan shows no renewal, and it rings.
    await subscriptionEvent(
      'customer.subscription.updated',
      'a',
      true,
      new Date(now - 10_000)
    )
    expect((await display.getEntitlementForDisplay(id))?.willRenew).toBe(false)
    await premium.tick()
    await updates(socket, 1)

    // Subscription B's creation arrives late, stamped before A's cancel: two live subscriptions,
    // so the plan shows renewal again, while A's cancel is still the newest event.
    await subscriptionEvent(
      'customer.subscription.created',
      'b',
      false,
      new Date(now - 20_000)
    )
    expect((await display.getEntitlementForDisplay(id))?.willRenew).toBe(true)
    await premium.tick()
    await updates(socket, 2)
  })
})
