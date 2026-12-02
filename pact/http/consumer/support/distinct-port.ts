import { createServer, type Server } from 'node:net'
import path from 'node:path'
import { PactV4 } from '@pact-foundation/pact'
import { afterEach, beforeEach } from 'vitest'

/**
 * Story CC-8.7 AC2 (ledger L584-680): one mock-server port per interaction, never reused
 * inside a process.
 *
 * PactV4's `executeTest` starts a mock server on `opts.port` (0 lets the OS pick), then
 * identifies that server by its port in `mockServerMismatches(port)` and
 * `mockServerMatchedSuccessfully(port)`. The consumer suites start and stop one server per
 * interaction, about 300 times in one process, so with OS-picked ports a new server can
 * land on the port a torn-down one still holds in the FFI's registry. The verification then
 * reads the stale entry and reports "The following request was expected but not received"
 * for a request the new server matched. 17.x ships no fix for this (pact-js 16.5.0 to 17.1.4
 * changelog, checked 2026-12-01), so the suites pass an explicit port that this process has
 * never handed out before.
 */

const LOOPBACK = '127.0.0.1'
const MAX_ATTEMPTS = 64

type PactV4Options = ConstructorParameters<typeof PactV4>[0]

const handedOut = new Set<number>()

interface HeldPort {
  port: number
  /** The listener still bound to `port`, so nothing else can take it until it is released. */
  server: Server
}

function listenEphemeral(host: string): Promise<HeldPort> {
  return new Promise((resolve, reject) => {
    const server = createServer()
    server.unref()
    server.once('error', reject)
    server.listen({ host, port: 0, exclusive: true }, () => {
      const address = server.address()
      if (address === null || typeof address === 'string') {
        server.close(() => reject(new Error(`No TCP port bound on ${host}`)))
        return
      }
      resolve({ port: address.port, server })
    })
  })
}

function closeServer(server: Server): Promise<void> {
  return new Promise((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve()))
  )
}

/**
 * Binds a port this process has never handed out and keeps its listener bound. A port the
 * OS returns twice is released and the OS is asked again.
 */
async function holdDistinctPort(host: string): Promise<HeldPort> {
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    const held = await listenEphemeral(host)
    if (!handedOut.has(held.port)) {
      handedOut.add(held.port)
      return held
    }
    await closeServer(held.server)
  }
  throw new Error(
    `allocateDistinctPort: the OS returned only ports this process already used after ${MAX_ATTEMPTS} attempts (${handedOut.size} handed out)`
  )
}

/**
 * Asks the OS for a free port on `host` (bind to 0, read the port, close) and returns it
 * only if this process has never returned it before; otherwise it asks again. The port was
 * bindable when returned.
 */
export async function allocateDistinctPort(host: string = LOOPBACK): Promise<number> {
  const held = await holdDistinctPort(host)
  await closeServer(held.server)
  return held.port
}

/** Takes the next pool port before each interaction is configured. */
/** The consumer pact, with a read-only view of the ports its pool still holds. */
export interface ConsumerPact extends PactV4 {
  /** Ports still held (listener bound) for this test and not yet taken, in take order. */
  pendingPorts(): readonly number[]
}

class DistinctPortPactV4 extends PactV4 implements ConsumerPact {
  constructor(
    options: PactV4Options,
    private readonly takeNextPort: () => void,
    private readonly heldPorts: () => readonly number[]
  ) {
    super(options)
  }

  override addInteraction(): ReturnType<PactV4['addInteraction']> {
    this.takeNextPort()
    return super.addInteraction()
  }

  pendingPorts(): readonly number[] {
    return this.heldPorts()
  }
}

export interface ConsumerPactOptions {
  consumer: string
  provider?: string
}

/**
 * Most tests run one interaction, but a few run up to four in sequence in one test body
 * (for example `verifyModerationCaseInteraction`), and each of those needs its own port too.
 */
export const PORTS_PER_TEST = 4

/**
 * The PactV4 instance every consumer pacttest uses. A `beforeEach` binds a pool of
 * `PORTS_PER_TEST` distinct ports and keeps each listener bound, so no other process can take
 * them while the test runs. Every `addInteraction()` call takes the next pool port: it closes
 * that listener synchronously (Node releases the socket inside `close()`), writes the port into
 * the options object PactV4 hands to `executeTest` (kept by reference), and the interaction
 * chain then reaches `executeTest`, which binds the mock server before its first `await`. Each
 * mock server therefore gets a port no earlier mock server in this process ever had, released
 * only for that synchronous step. An `afterEach` closes any listener the test did not take. A
 * test that starts more interactions than the pool holds fails loudly.
 */
export function createConsumerPact({
  consumer,
  provider = 'CoutureCastApi',
}: ConsumerPactOptions): ConsumerPact {
  const options: PactV4Options = {
    dir: path.resolve(process.cwd(), 'pacts'),
    consumer,
    provider,
    logLevel: 'warn',
    host: LOOPBACK,
  }

  const pool: HeldPort[] = []

  async function releasePool(): Promise<void> {
    const untaken = pool.splice(0)
    await Promise.all(untaken.map((held) => closeServer(held.server)))
  }

  beforeEach(async () => {
    await releasePool()
    for (let index = 0; index < PORTS_PER_TEST; index += 1) {
      pool.push(await holdDistinctPort(LOOPBACK))
    }
    options.port = pool[0]!.port
  })

  afterEach(async () => {
    await releasePool()
    delete options.port
  })

  return new DistinctPortPactV4(
    options,
    () => {
      const held = pool.shift()
      if (held === undefined) {
        throw new Error(
          `createConsumerPact: a test started more than ${PORTS_PER_TEST} interactions; the per-test port pool holds ${PORTS_PER_TEST}. Raise PORTS_PER_TEST or split the test.`
        )
      }
      held.server.close()
      options.port = held.port
    },
    () => pool.map((held) => held.port)
  )
}
