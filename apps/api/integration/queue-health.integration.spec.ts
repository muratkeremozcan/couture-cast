// Story 8.3 Task 4 test owner: GET /api/v1/health/queues reads real BullMQ counts or reports unavailable
/**
 * Story 8.3 AC4 against a real Redis: a job added to one queue shows up in that queue's
 * `waiting` count, and a Redis that does not answer yields `countsStatus: 'unavailable'` inside
 * the deadline with no connection detail in the body.
 *
 * Both cases go through the HTTP route on a real Nest app. The reachable case gives the service
 * a factory under this run's BullMQ prefix, so the counts it reads are this file's alone on the
 * shared CI Redis. The unreachable case points the same fail-fast options the default factory
 * uses at a port nothing listens on.
 *
 * Learning path: Step 106 (story 8.3).
 */
import 'reflect-metadata'
import { randomUUID } from 'node:crypto'
import { createServer, type AddressInfo, type Socket } from 'node:net'
import { Test } from '@nestjs/testing'
import type { INestApplication } from '@nestjs/common'
import { Queue } from 'bullmq'
import request from 'supertest'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { HealthController } from '../src/controllers/health.controller.js'
import {
  QUEUE_HEALTH_DEADLINE_MS,
  QUEUE_HEALTH_QUEUE_FACTORY,
  QueueHealthService,
  type QueueHealthQueueFactory,
} from '../src/health/queue-health.service.js'
import { queueConfigs } from '../src/config/queues.js'
import { getRedisConfig, redisOptionsFromConfig } from '../src/config/redis.js'
import { queueHealthResponseSchema } from '../src/contracts/http.js'
import { listenHttpApp } from '../src/testing/loopback-http-app.js'
import {
  closeQueueWhenSettled,
  withinFailFastDeadline,
} from '../src/config/fail-fast-queue.js'
import { createSchemaGate } from './helpers/schema-gate.js'

const connection = redisOptionsFromConfig(getRedisConfig())
const prefix = `tea83-health-${randomUUID().slice(0, 8)}`
const names = queueConfigs.map((config) => config.name)

// Redis goes through the shared gate: a failed probe fails the suite unless the run sets
// INTEGRATION_SCHEMA_OPTIONAL=true, the one integration opt-out (CC-8.7).
const redisGate = createSchemaGate('queue-health.integration')
// A configured Redis that accepts TCP and never replies would hang the probe past the hook
// timeout, which the gate cannot turn into a skip, so the probe and its close are bounded.
const REDIS_PROBE_DEADLINE_MS = 5_000

const failFastOptions = {
  enableOfflineQueue: false,
  maxRetriesPerRequest: 1,
  connectTimeout: QUEUE_HEALTH_DEADLINE_MS,
  retryStrategy: () => null,
} as const

/** Fail-fast client options, as the production factory builds them, on the configured Redis. */
function failFast() {
  return { ...connection, ...failFastOptions }
}

/**
 * Fail-fast options for a local outage on this machine's loopback. Only the port and the fail-fast
 * settings: a configured hosted Redis would otherwise lend its TLS settings and credentials, and a
 * TLS handshake against a plain local socket fails for a reason the outage case is not about.
 */
function failFastOutage(port: number) {
  return { host: '127.0.0.1', port, tls: undefined, ...failFastOptions }
}

async function appWith(openQueue: QueueHealthQueueFactory): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({
    controllers: [HealthController],
    providers: [
      QueueHealthService,
      { provide: QUEUE_HEALTH_QUEUE_FACTORY, useValue: openQueue },
    ],
  }).compile()
  return moduleRef.createNestApplication()
}

/** A local port that refuses connections: bound once to learn a free number, then released. */
async function closedPort(): Promise<number> {
  const server = createServer()
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  await new Promise<void>((resolve) => server.close(() => resolve()))
  return port
}

beforeAll(async () => {
  const probe = new Queue(`${prefix}-probe`, { connection: failFast(), prefix })
  probe.on('error', () => undefined)
  try {
    await redisGate.probeWith(
      `Redis at ${connection.host ?? '127.0.0.1'}:${connection.port ?? 6379}`,
      () => withinFailFastDeadline(() => probe.getJobCounts(), REDIS_PROBE_DEADLINE_MS)
    )
  } finally {
    await closeQueueWhenSettled(probe)
  }
})

describe('8.3 queue health counts', () => {
  const seeded: Queue[] = []

  afterAll(async () => {
    for (const queue of seeded) {
      await queue.obliterate({ force: true }).catch(() => undefined)
      await queue.close().catch(() => undefined)
    }
  })

  it('8.3-INT-032 reports a job added to one queue in that queue and in the sum', async (context) => {
    if (!redisGate.check(context)) return
    const target = names[0]!
    const queue = new Queue(target, { connection, prefix })
    seeded.push(queue)
    await queue.add('health-probe', { at: Date.now() })
    await queue.add('health-probe-delayed', { at: Date.now() }, { delay: 60_000 })

    const app = await appWith(
      (name) => new Queue(name, { connection: failFast(), prefix })
    )
    try {
      const response = await request(await listenHttpApp(app))
        .get('/api/v1/health/queues')
        .expect(200)
      const body = queueHealthResponseSchema.parse(response.body)

      if (body.countsStatus !== 'available')
        throw new Error(`expected available counts, got ${body.countsStatus}`)
      expect(body.queues).toEqual(names)
      expect(body.queueCounts[target]).toEqual({
        waiting: 1,
        active: 0,
        completed: 0,
        failed: 0,
        delayed: 1,
        paused: 0,
      })
      for (const name of names.slice(1))
        expect(body.queueCounts[name]).toEqual({
          waiting: 0,
          active: 0,
          completed: 0,
          failed: 0,
          delayed: 0,
          paused: 0,
        })
      expect(body.metrics).toEqual({
        waiting: 1,
        active: 0,
        completed: 0,
        failed: 0,
        delayed: 1,
        paused: 0,
      })
    } finally {
      await app.close()
    }
  })

  // schema-gate: no database: drives a refused local port, never the configured Redis.
  it('8.3-INT-033 answers 200 unavailable within the deadline when Redis refuses connections', async () => {
    const port = await closedPort()
    // A client closed while its connection is still failing rejects a BullMQ-internal promise
    // nobody handles; under Node's default that crashes the API on every health hit while Redis
    // is down. Collected here so the failure names itself.
    const unhandled: unknown[] = []
    const collect = (reason: unknown) => unhandled.push(reason)
    process.on('unhandledRejection', collect)
    const app = await appWith(
      (name) => new Queue(name, { connection: failFastOutage(port) })
    )
    try {
      const started = Date.now()
      const response = await request(await listenHttpApp(app))
        .get('/api/v1/health/queues')
        .expect(200)
      const elapsed = Date.now() - started

      expect(elapsed).toBeLessThan(QUEUE_HEALTH_DEADLINE_MS + 1000)
      expect(response.body).toEqual({
        status: 'ok',
        queues: names,
        countsStatus: 'unavailable',
        metrics: {},
      })
      const text = JSON.stringify(response.body)
      for (const leak of ['127.0.0.1', String(port), 'ECONNREFUSED', 'redis'])
        expect(text).not.toContain(leak)

      // Every short-lived client has settled its refused connection well inside this.
      await new Promise((resolve) => setTimeout(resolve, 500))
      expect(unhandled, 'unhandled rejections after the health read').toEqual([])
    } finally {
      process.off('unhandledRejection', collect)
      await app.close()
    }
  })
  // schema-gate: no database: drives a local server that never replies, never the configured Redis.
  it('8.3-INT-034 answers unavailable within the deadline and closes every socket when Redis accepts but never replies', async () => {
    // A Redis that hangs (a stalled proxy, a frozen instance) connects and then never answers,
    // so the deadline decides, not a refused connection. Every client must still be closed:
    // a health route polled while Redis hangs must not grow one open socket per queue per hit.
    const sockets = new Set<Socket>()
    let accepted = 0
    const silent = createServer((socket) => {
      accepted += 1
      sockets.add(socket)
      // Read and discard, as Redis would: a paused socket never sees the client's FIN.
      socket.resume()
      socket.on('close', () => sockets.delete(socket))
      socket.on('error', () => undefined)
    })
    await new Promise<void>((resolve) => silent.listen(0, '127.0.0.1', resolve))
    const { port } = silent.address() as AddressInfo
    const unhandled: unknown[] = []
    const collect = (reason: unknown) => unhandled.push(reason)
    process.on('unhandledRejection', collect)
    const app = appWith((name) => new Queue(name, { connection: failFastOutage(port) }))
    try {
      const started = Date.now()
      const response = await request(await listenHttpApp(await app))
        .get('/api/v1/health/queues')
        .expect(200)
      expect(Date.now() - started).toBeLessThan(QUEUE_HEALTH_DEADLINE_MS + 1000)
      expect(response.body).toEqual({
        status: 'ok',
        queues: names,
        countsStatus: 'unavailable',
        metrics: {},
      })

      // The deadline must have decided against a live connection, not a refused one: without
      // this, a client that never reached the server would pass the socket check below vacuously.
      expect(accepted, 'connections the silent server accepted').toBeGreaterThan(0)
      const closeBy = Date.now() + 5000
      while (sockets.size > 0 && Date.now() < closeBy)
        await new Promise((resolve) => setTimeout(resolve, 100))
      expect(sockets.size, 'sockets the health read left open').toBe(0)
      expect(unhandled, 'unhandled rejections after the health read').toEqual([])
    } finally {
      process.off('unhandledRejection', collect)
      for (const socket of sockets) socket.destroy()
      await (await app).close()
      await new Promise<void>((resolve) => silent.close(() => resolve()))
    }
  }, 20_000)
})
