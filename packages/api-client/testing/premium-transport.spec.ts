// Learning path Step 108: Premium state resilience.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-108-premium-state-resilience
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  coalescePremiumReads,
  connectPremiumTransport,
  createSharedPremiumTransport,
  type PremiumTransportState,
} from '../src/realtime/premium-transport'

/**
 * Story CC-8.5 AC4, the client half of the `/premium` doorbell. Socket.IO is the external
 * boundary (as in community-transport.spec.ts); every token lookup, strict parse, retry and
 * teardown below runs the production transport. The server half is proven against a real
 * Socket.IO server in apps/api/integration/premium-realtime.integration.spec.ts.
 */
const boundary = vi.hoisted(() => ({ io: vi.fn() }))
vi.mock('socket.io-client', () => ({ io: boundary.io }))

class SocketBoundary {
  listeners = new Map<string, ((value?: unknown) => void)[]>()
  on = vi.fn((name: string, callback: (value?: unknown) => void) => {
    this.listeners.set(name, [...(this.listeners.get(name) ?? []), callback])
    return this
  })
  connect = vi.fn()
  disconnect = vi.fn()
  removeAllListeners = vi.fn(() => this.listeners.clear())
  receive(name: string, value?: unknown) {
    for (const callback of this.listeners.get(name) ?? []) callback(value)
  }
}

const sockets: SocketBoundary[] = []
const stops: (() => void)[] = []
const UPDATE = { version: 1, type: 'premium:update' }

async function start(
  token = vi.fn<() => Promise<string | undefined>>().mockResolvedValue('token-1')
) {
  const state = vi.fn<(value: PremiumTransportState) => void>()
  const updated = vi.fn()
  stops.push(
    connectPremiumTransport({
      baseUrl: 'https://api.synthetic.test/',
      token,
      state,
      updated,
    })
  )
  await vi.advanceTimersByTimeAsync(0)
  return { state, updated, token }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  sockets.length = 0
  boundary.io.mockImplementation(() => {
    const socket = new SocketBoundary()
    sockets.push(socket)
    return socket
  })
  // Jitter is 0..20 % of the step; 0.5 makes every wait exactly 1.1 x the backoff.
  vi.spyOn(Math, 'random').mockReturnValue(0.5)
})

afterEach(() => {
  stops.splice(0).forEach((stop) => stop())
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('connectPremiumTransport (CC-8.5 AC4)', () => {
  it('8.5-CLIENT-01 opens /premium on /api/realtime, websocket only, with the bearer in handshake auth', async () => {
    const { state } = await start()

    expect(boundary.io).toHaveBeenCalledWith('https://api.synthetic.test/premium', {
      path: '/api/realtime',
      addTrailingSlash: false,
      transports: ['websocket'],
      auth: { token: 'token-1' },
      reconnection: false,
      forceNew: true,
      autoConnect: false,
      timeout: 2000,
    })
    expect(sockets[0]!.connect).toHaveBeenCalledOnce()
    sockets[0]!.receive('connect')
    expect(state).toHaveBeenLastCalledWith('connected')
  })

  it('8.5-CLIENT-02 rings only for the strict content-free premium:update', async () => {
    const { updated } = await start()
    const socket = sockets[0]!
    socket.receive('connect')

    socket.receive('premium:update', UPDATE)
    expect(updated).toHaveBeenCalledOnce()

    for (const malformed of [
      { ...UPDATE, status: 'active' },
      { ...UPDATE, userId: 'someone' },
      { version: 2, type: 'premium:update' },
      { version: 1, type: 'community:changed' },
      null,
      'premium:update',
    ]) {
      socket.receive('premium:update', malformed)
    }
    expect(updated).toHaveBeenCalledOnce()
  })

  it('8.5-CLIENT-03 a lost socket reconnects with a fresh bearer on a doubling, capped backoff', async () => {
    const token = vi
      .fn<() => Promise<string | undefined>>()
      .mockResolvedValueOnce('token-1')
      .mockResolvedValue('token-2')
    const { state } = await start(token)

    const waits = [550, 1100, 2200, 4400, 8800, 16_500, 16_500]
    for (const [attempt, wait] of waits.entries()) {
      sockets[attempt]!.receive('disconnect')
      expect(state).toHaveBeenLastCalledWith('recovering')
      await vi.advanceTimersByTimeAsync(wait - 1)
      expect(sockets, `attempt ${attempt}`).toHaveLength(attempt + 1)
      await vi.advanceTimersByTimeAsync(1)
      expect(sockets, `attempt ${attempt}`).toHaveLength(attempt + 2)
    }
    expect(token).toHaveBeenCalledTimes(waits.length + 1)
    expect(boundary.io).toHaveBeenLastCalledWith(
      'https://api.synthetic.test/premium',
      expect.objectContaining({ auth: { token: 'token-2' } })
    )
  })

  it('8.5-CLIENT-04 thirty stable seconds reset the backoff', async () => {
    await start()
    sockets[0]!.receive('disconnect')
    await vi.advanceTimersByTimeAsync(550)
    sockets[1]!.receive('disconnect')
    await vi.advanceTimersByTimeAsync(1100)
    sockets[2]!.receive('connect')
    await vi.advanceTimersByTimeAsync(30_000)

    sockets[2]!.receive('disconnect')
    await vi.advanceTimersByTimeAsync(549)
    expect(sockets).toHaveLength(3)
    await vi.advanceTimersByTimeAsync(1)
    expect(sockets).toHaveLength(4)
  })

  it('8.5-CLIENT-05 premium:availability unavailable drops the socket and retries; denied stops for good', async () => {
    const { state } = await start()
    sockets[0]!.receive('connect')

    sockets[0]!.receive('premium:availability', { version: 1, status: 'unavailable' })
    expect(state).toHaveBeenLastCalledWith('unavailable')
    expect(sockets[0]!.disconnect).toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(550)
    expect(sockets).toHaveLength(2)

    sockets[1]!.receive('premium:availability', { version: 1, status: 'denied' })
    expect(state).toHaveBeenLastCalledWith('denied')
    await vi.advanceTimersByTimeAsync(120_000)
    expect(sockets).toHaveLength(2)
  })

  it('8.5-CLIENT-06 a refused handshake carrying denied stops; one carrying no control retries', async () => {
    const { state } = await start()

    sockets[0]!.receive('connect_error', Object.assign(new Error('x'), {}))
    expect(state).toHaveBeenLastCalledWith('recovering')
    await vi.advanceTimersByTimeAsync(550)
    expect(sockets).toHaveLength(2)

    sockets[1]!.receive(
      'connect_error',
      Object.assign(new Error('x'), { data: { version: 1, status: 'denied' } })
    )
    expect(state).toHaveBeenLastCalledWith('denied')
    await vi.advanceTimersByTimeAsync(120_000)
    expect(sockets).toHaveLength(2)
  })

  it('8.5-CLIENT-07 a malformed availability control is ignored', async () => {
    const { state } = await start()
    sockets[0]!.receive('connect')
    sockets[0]!.receive('premium:availability', { version: 1, status: 'gone' })
    sockets[0]!.receive('premium:availability', {
      version: 1,
      status: 'denied',
      userId: 'x',
    })
    expect(state).toHaveBeenLastCalledWith('connected')
    expect(sockets[0]!.disconnect).not.toHaveBeenCalled()
  })

  it('8.5-CLIENT-08 no bearer opens no socket', async () => {
    const { state } = await start(
      vi.fn<() => Promise<string | undefined>>().mockResolvedValue(undefined)
    )
    expect(boundary.io).not.toHaveBeenCalled()
    expect(state).toHaveBeenLastCalledWith('denied')
  })

  it('8.5-CLIENT-09 a bearer lookup that throws reports unavailable and retries', async () => {
    const token = vi
      .fn<() => Promise<string | undefined>>()
      .mockRejectedValueOnce(new Error('storage'))
      .mockResolvedValue('token-1')
    const { state } = await start(token)
    expect(state).toHaveBeenLastCalledWith('unavailable')
    await vi.advanceTimersByTimeAsync(550)
    expect(sockets).toHaveLength(1)
  })

  it('8.5-CLIENT-10 stop tears down: no listener, no retry, and a stale socket cannot ring', async () => {
    const { updated } = await start()
    const first = sockets[0]!
    first.receive('disconnect')
    const stop = stops.pop()!
    stop()

    expect(first.removeAllListeners).toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(120_000)
    expect(sockets).toHaveLength(1)
    first.receive('premium:update', UPDATE)
    expect(updated).not.toHaveBeenCalled()
  })

  it('8.5-CLIENT-11 a superseded socket cannot ring after its replacement opens', async () => {
    const { updated } = await start()
    const first = sockets[0]!
    const firstUpdate = first.listeners.get('premium:update')![0]!
    first.receive('disconnect')
    await vi.advanceTimersByTimeAsync(550)
    expect(sockets).toHaveLength(2)

    firstUpdate(UPDATE)
    expect(updated).not.toHaveBeenCalled()
    sockets[1]!.receive('premium:update', UPDATE)
    expect(updated).toHaveBeenCalledOnce()
  })

  it('8.5-CLIENT-18 a superseded socket cannot report, settle or retry: connect, availability, disconnect and a refused handshake are all ignored', async () => {
    const { state } = await start()
    const first = sockets[0]!
    const late = (name: string) => first.listeners.get(name)![0]!
    const [connect, availability, disconnect, refused] = [
      late('connect'),
      late('premium:availability'),
      late('disconnect'),
      late('connect_error'),
    ]
    first.receive('disconnect')
    await vi.advanceTimersByTimeAsync(550)
    expect(sockets).toHaveLength(2)
    sockets[1]!.receive('connect')
    state.mockClear()

    connect()
    availability({ version: 1, status: 'denied' })
    disconnect()
    refused(Object.assign(new Error('x'), { data: { version: 1, status: 'denied' } }))

    expect(state).not.toHaveBeenCalled()
    expect(sockets[1]!.disconnect).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(120_000)
    expect(sockets).toHaveLength(2)
  })

  it('8.5-CLIENT-19 a bearer that arrives after stop opens no socket', async () => {
    let resolve!: (token: string) => void
    const token = vi.fn<() => Promise<string | undefined>>(
      () =>
        new Promise((done) => {
          resolve = done
        })
    )
    const { state } = await start(token)
    stops.pop()!()

    resolve('token-1')
    await vi.advanceTimersByTimeAsync(0)
    expect(boundary.io).not.toHaveBeenCalled()
    expect(state).not.toHaveBeenCalled()
  })

  it('8.5-CLIENT-20 a bearer lookup that fails after stop reports nothing and never retries', async () => {
    let reject!: (error: Error) => void
    const token = vi.fn<() => Promise<string | undefined>>(
      () =>
        new Promise((_, fail) => {
          reject = fail
        })
    )
    const { state } = await start(token)
    stops.pop()!()

    reject(new Error('storage'))
    await vi.advanceTimersByTimeAsync(120_000)
    expect(state).not.toHaveBeenCalled()
    expect(token).toHaveBeenCalledOnce()
    expect(boundary.io).not.toHaveBeenCalled()
  })

  it('8.5-CLIENT-21 a disconnect and a refused handshake on one socket schedule one retry and double the backoff once', async () => {
    await start()
    sockets[0]!.receive('disconnect')
    sockets[0]!.receive('connect_error', Object.assign(new Error('x'), {}))

    await vi.advanceTimersByTimeAsync(549)
    expect(sockets).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(sockets).toHaveLength(2)
    // No second timer was left behind to open a third socket.
    await vi.advanceTimersByTimeAsync(120_000)
    expect(sockets).toHaveLength(2)
    // One doubling: the next wait is 1.1 x 1000 ms, where two would make it 2200 ms.
    sockets[1]!.receive('disconnect')
    await vi.advanceTimersByTimeAsync(1099)
    expect(sockets).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(1)
    expect(sockets).toHaveLength(3)
  })
})

/**
 * Review F2: the server baselines a member at each handshake, so a change recorded after the
 * caller's last read and before a (re)connection never rings `premium:update`. Every valid
 * `premium:connected` is therefore one bell: the caller rereads on each accepted connection.
 */
describe('connectPremiumTransport premium:connected rereads (CC-8.5 review F2)', () => {
  const CONNECTED = { version: 1 }

  it('8.5-CLIENT-F2-01 the first accepted connection rings once; the transport connect alone does not', async () => {
    const { updated } = await start()
    const socket = sockets[0]!

    socket.receive('connect')
    expect(updated).not.toHaveBeenCalled()

    socket.receive('premium:connected', CONNECTED)
    expect(updated).toHaveBeenCalledOnce()
  })

  it('8.5-CLIENT-F2-02 a disconnect and reconnect ring again on the new premium:connected, with no premium:update', async () => {
    const { updated } = await start()
    sockets[0]!.receive('connect')
    sockets[0]!.receive('premium:connected', CONNECTED)
    expect(updated).toHaveBeenCalledOnce()

    // A change lands while the socket is down; the server sends no premium:update for it.
    sockets[0]!.receive('disconnect')
    await vi.advanceTimersByTimeAsync(550)
    expect(sockets).toHaveLength(2)
    expect(updated).toHaveBeenCalledOnce()

    sockets[1]!.receive('connect')
    sockets[1]!.receive('premium:connected', CONNECTED)
    expect(updated).toHaveBeenCalledTimes(2)
  })

  it('8.5-CLIENT-F2-03 a malformed premium:connected does not ring', async () => {
    const { updated } = await start()
    const socket = sockets[0]!
    socket.receive('connect')

    for (const malformed of [
      { version: 1, userId: 'someone' },
      { version: 1, status: 'active' },
      { version: 2 },
      {},
      null,
      undefined,
      'premium:connected',
    ]) {
      socket.receive('premium:connected', malformed)
    }
    expect(updated).not.toHaveBeenCalled()

    socket.receive('premium:connected', CONNECTED)
    expect(updated).toHaveBeenCalledOnce()
  })

  it('8.5-CLIENT-F2-04 a superseded socket cannot ring with a late premium:connected', async () => {
    const { updated } = await start()
    const first = sockets[0]!
    const firstConnected = first.listeners.get('premium:connected')![0]!
    first.receive('disconnect')
    await vi.advanceTimersByTimeAsync(550)
    expect(sockets).toHaveLength(2)

    firstConnected(CONNECTED)
    expect(updated).not.toHaveBeenCalled()
    sockets[1]!.receive('premium:connected', CONNECTED)
    expect(updated).toHaveBeenCalledOnce()
  })

  it('8.5-CLIENT-F2-05 after stop a premium:connected from the closed socket does not ring', async () => {
    const { updated } = await start()
    const socket = sockets[0]!
    const connected = socket.listeners.get('premium:connected')![0]!
    stops.pop()!()

    connected(CONNECTED)
    expect(updated).not.toHaveBeenCalled()
  })
})

describe('createSharedPremiumTransport (CC-8.5 AC4)', () => {
  function shared() {
    const disconnects: ReturnType<typeof vi.fn>[] = []
    const rings: (() => void)[] = []
    const connect = vi.fn((updated: () => void) => {
      rings.push(updated)
      const disconnect = vi.fn()
      disconnects.push(disconnect)
      return disconnect
    })
    return {
      transport: createSharedPremiumTransport(connect),
      connect,
      disconnects,
      rings,
    }
  }

  it('8.5-CLIENT-12 one socket serves every listener and each bell reaches all of them', () => {
    const { transport, connect, rings } = shared()
    const web = vi.fn()
    const preview = vi.fn()
    transport.subscribe(web)
    transport.subscribe(preview)

    expect(connect).toHaveBeenCalledOnce()
    rings[0]!()
    expect(web).toHaveBeenCalledOnce()
    expect(preview).toHaveBeenCalledOnce()
  })

  it('8.5-CLIENT-13 the socket closes with the last listener and reopens with the next', () => {
    const { transport, connect, disconnects } = shared()
    const leaveA = transport.subscribe(vi.fn())
    const leaveB = transport.subscribe(vi.fn())

    leaveA()
    expect(disconnects[0]).not.toHaveBeenCalled()
    leaveB()
    expect(disconnects[0]).toHaveBeenCalledOnce()

    transport.subscribe(vi.fn())
    expect(connect).toHaveBeenCalledTimes(2)
  })

  it('8.5-CLIENT-14 a departed listener is not rung', () => {
    const { transport, rings } = shared()
    const gone = vi.fn()
    const stays = vi.fn()
    const leave = transport.subscribe(gone)
    transport.subscribe(stays)
    leave()

    rings[0]!()
    expect(gone).not.toHaveBeenCalled()
    expect(stays).toHaveBeenCalledOnce()
  })

  it('8.5-CLIENT-15 reset reopens for current listeners and opens nothing for none', () => {
    const { transport, connect, disconnects } = shared()
    transport.reset()
    expect(connect).not.toHaveBeenCalled()

    transport.subscribe(vi.fn())
    transport.reset()
    expect(disconnects[0]).toHaveBeenCalledOnce()
    expect(connect).toHaveBeenCalledTimes(2)
  })
})

describe('coalescePremiumReads (CC-8.5 AC4)', () => {
  function held() {
    const pending: { resolve: () => void; reject: (error: Error) => void }[] = []
    const read = vi.fn(
      () =>
        new Promise<void>((resolve, reject) => {
          pending.push({ resolve, reject })
        })
    )
    return { read, pending }
  }

  it('8.5-CLIENT-16 a burst while a read is out costs exactly one follow-up read', async () => {
    const { read, pending } = held()
    const ring = coalescePremiumReads(read)

    ring()
    await vi.advanceTimersByTimeAsync(0)
    for (let bell = 0; bell < 5; bell += 1) ring()
    expect(read).toHaveBeenCalledOnce()

    pending[0]!.resolve()
    await vi.advanceTimersByTimeAsync(0)
    expect(read).toHaveBeenCalledTimes(2)
    pending[1]!.resolve()
    await vi.advanceTimersByTimeAsync(0)
    expect(read).toHaveBeenCalledTimes(2)
  })

  it('8.5-CLIENT-17 a rejected read settles like an answer and never surfaces', async () => {
    const { read, pending } = held()
    const ring = coalescePremiumReads(read)
    const unhandled = vi.fn()
    process.on('unhandledRejection', unhandled)
    try {
      ring()
      await vi.advanceTimersByTimeAsync(0)
      ring()
      pending[0]!.reject(new Error('offline'))
      await vi.advanceTimersByTimeAsync(0)
      expect(read).toHaveBeenCalledTimes(2)
      pending[1]!.resolve()
      await vi.advanceTimersByTimeAsync(0)
      ring()
      await vi.advanceTimersByTimeAsync(0)
      expect(read).toHaveBeenCalledTimes(3)
      expect(unhandled).not.toHaveBeenCalled()
    } finally {
      process.off('unhandledRejection', unhandled)
    }
  })
})
