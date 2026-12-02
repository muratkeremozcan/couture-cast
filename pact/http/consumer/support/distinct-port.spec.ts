// Learning path Step 110: contract and integration test reliability (distinct Pact mock ports).
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-110-contract-and-integration-test-reliability
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { createServer } from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { allocateDistinctPort, createConsumerPact } from './distinct-port'

/**
 * 8.7-UNIT-006 and 8.7-UNIT-007: every Pact consumer interaction gets its own mock-server port.
 *
 * PactV4 stands a mock server up and tears it down for every interaction, and before CC-8.7 each
 * one asked the FFI for port 0. Ports recycled inside one process, and under CPU contention a
 * verification could read a torn-down server's registry entry for the same port number, failing a
 * correct interaction with "The following request was expected but not received"
 * (deferred-work.md L584-680). `retry: 1` masked it. The allocator hands each interaction a port
 * no earlier interaction in the process used, and the retry is gone.
 */

const consumerRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const consumerConfig = path.resolve(consumerRoot, '../vitest.consumer.config.mts')

function bindable(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = createServer()
    server.once('error', () => resolve(false))
    server.listen(port, '127.0.0.1', () => server.close(() => resolve(true)))
  })
}

describe('allocateDistinctPort (8.7-UNIT-006)', () => {
  it('never hands out the same port twice in one process', async () => {
    const ports: number[] = []
    for (let index = 0; index < 500; index++) {
      ports.push(await allocateDistinctPort())
    }

    expect(new Set(ports).size).toBe(ports.length)
    for (const port of ports) {
      expect(Number.isInteger(port)).toBe(true)
      expect(port).toBeGreaterThan(1023)
      expect(port).toBeLessThanOrEqual(65535)
    }
  })

  it('returns a port that is free to bind', async () => {
    for (let index = 0; index < 20; index++) {
      const port = await allocateDistinctPort()
      expect(await bindable(port), `port ${port} was handed out while in use`).toBe(true)
    }
  })
})

describe('createConsumerPact (8.7-UNIT-006)', () => {
  // Registered at collection time, as the consumer files do, so its beforeEach runs before each
  // test below. No interaction executes here, so no pact file is written.
  const pact = createConsumerPact({ consumer: 'distinct-port-selfcheck' })
  const seen: number[] = []

  const portOf = () => (pact as unknown as { opts: { port?: number } }).opts.port

  it.each([[1], [2], [3]])('gives interaction %i a port of its own', (attempt) => {
    const port = portOf()
    expect(port, `attempt ${attempt} has an explicit port`).toEqual(expect.any(Number))
    expect(seen, 'no two interactions share a port').not.toContain(port)
    seen.push(port!)
  })
})

describe('createConsumerPact port pool per test (8.7-UNIT-006b)', () => {
  /*
   * Eight interaction helpers call `addInteraction()...executeTest()` two to four times inside
   * one test body (moderation case 4; tag suggestion, recommendation dismiss, theme reset,
   * capsule delete, affiliate click dedupe, onboarding replay, portal session 2 each). One port
   * per beforeEach would hand all of those sequential mock servers the same port, which is the
   * race AC2 removes. Each `addInteraction()` therefore takes the next port from a pool of four
   * distinct ports, and a fifth call fails loudly. No interaction executes here, so no pact file
   * is written.
   */
  const pact = createConsumerPact({ consumer: 'distinct-port-pool-selfcheck' })
  const seenAcrossTests: number[] = []
  const portOf = () => (pact as unknown as { opts: { port?: number } }).opts.port

  it('gives each addInteraction in one test its own port, starting at the test port', () => {
    const testPort = portOf()
    const ports: number[] = []
    for (let call = 0; call < 4; call++) {
      pact.addInteraction()
      ports.push(portOf()!)
    }

    expect(ports[0], 'a single-interaction test keeps its beforeEach port').toBe(testPort)
    expect(new Set(ports).size, `ports ${ports.join(', ')}`).toBe(4)
    for (const port of ports) {
      expect(seenAcrossTests, 'no port repeats from an earlier test').not.toContain(port)
    }
    seenAcrossTests.push(...ports)
  })

  it('starts a fresh pool in the next test', () => {
    pact.addInteraction()
    const first = portOf()!
    pact.addInteraction()
    const second = portOf()!

    expect(second).not.toBe(first)
    expect(seenAcrossTests).not.toContain(first)
    expect(seenAcrossTests).not.toContain(second)
  })

  it('refuses a fifth interaction in one test with a clear error', () => {
    for (let call = 0; call < 4; call++) pact.addInteraction()

    expect(() => pact.addInteraction()).toThrow(/more than 4|4 interactions|pool/i)
  })
})

describe('pool ports stay held until taken (review finding 9)', () => {
  /*
   * A port released when the pool is filled can be taken by the OS or another process during the
   * HTTP work of an earlier interaction, and Pact then cannot start its mock server. The pool keeps
   * a listener on every untaken port and releases each one only as `addInteraction()` takes it.
   */
  const pact = createConsumerPact({ consumer: 'distinct-port-hold-selfcheck' })
  const portOf = () => (pact as unknown as { opts: { port?: number } }).opts.port

  it('refuses a bind on every pending port until addInteraction takes it', async () => {
    const pending = [...pact.pendingPorts()]
    expect(pending).toHaveLength(4)
    for (const port of pending) {
      expect(await bindable(port), `pending port ${port} is held`).toBe(false)
    }

    pact.addInteraction()

    expect(portOf()).toBe(pending[0])
    expect(await bindable(pending[0]!), 'the taken port is free for Pact').toBe(true)
    expect(pact.pendingPorts()).toEqual(pending.slice(1))
    for (const port of pact.pendingPorts()) {
      expect(await bindable(port), `pending port ${port} is still held`).toBe(false)
    }
  })
})

describe('the mock server binds the port it took (review finding 9)', () => {
  /*
   * Reading the options object shows what the pool hands out; this shows Pact actually listening
   * there. Each callback throws after its request, so Pact cleans up without writing a pact file.
   */
  const consumer = 'distinct-port-bind-selfcheck'
  const pact = createConsumerPact({ consumer })
  const portOf = () => (pact as unknown as { opts: { port?: number } }).opts.port
  const STOP = 'distinct-port self-check stop'

  it('serves each interaction of one test on its own taken port', async () => {
    const served: { expected: number; actual: number; status: number }[] = []

    for (const route of ['/distinct-port/one', '/distinct-port/two']) {
      const interaction = pact
        .addInteraction()
        .uponReceiving(`distinct-port self-check ${route}`)
        .withRequest('GET', route)
        .willRespondWith(200)
      const expected = portOf()!

      await expect(
        interaction.executeTest(async (server) => {
          const response = await fetch(`${server.url}${route}`)
          served.push({ expected, actual: server.port, status: response.status })
          throw new Error(STOP)
        })
      ).rejects.toThrow(STOP)
    }

    expect(served.map((entry) => entry.actual)).toEqual(
      served.map((entry) => entry.expected)
    )
    expect(served.map((entry) => entry.status)).toEqual([200, 200])
    expect(new Set(served.map((entry) => entry.actual)).size).toBe(2)
    const pactDirectory = path.resolve(process.cwd(), 'pacts')
    expect(
      (existsSync(pactDirectory) ? readdirSync(pactDirectory) : []).filter((name) =>
        name.startsWith(consumer)
      ),
      'a self-check must not leave a pact file for provider verification'
    ).toEqual([])
  })
})

describe('consumer wiring (8.7-UNIT-007)', () => {
  const consumerFiles = readdirSync(consumerRoot)
    .filter((entry) => entry.endsWith('.pacttest.ts'))
    .map((entry) => ({
      name: entry,
      source: readFileSync(path.join(consumerRoot, entry), 'utf8'),
    }))

  it('finds both consumer suites', () => {
    expect(consumerFiles.map((file) => file.name).sort()).toEqual([
      'mobile-api-client.pacttest.ts',
      'web-api-client.pacttest.ts',
    ])
  })

  it('builds every consumer pact through createConsumerPact', () => {
    for (const file of consumerFiles) {
      expect(file.source, `${file.name} constructs PactV4 directly`).not.toMatch(
        /new\s+PactV4\s*\(/
      )
      expect(file.source, `${file.name} uses the distinct-port pact`).toMatch(
        /createConsumerPact\s*\(/
      )
    }
  })

  it('carries no retry, so a race cannot hide behind a second attempt', () => {
    const config = readFileSync(consumerConfig, 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .split('\n')
      .filter((line) => !line.trim().startsWith('//'))
      .join('\n')

    expect(config).not.toMatch(/\bretry\s*:/)
  })
})
