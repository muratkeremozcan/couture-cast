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

const connection = redisOptionsFromConfig(getRedisConfig())
const prefix = `tea83-health-${randomUUID().slice(0, 8)}`
const names = queueConfigs.map((config) => config.name)

let redisReady = false

/** Fail-fast client options, as the production factory builds them, at a given port. */
function failFast(port: number) {
  return {
    ...connection,
    port,
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    connectTimeout: QUEUE_HEALTH_DEADLINE_MS,
    retryStrategy: () => null,
  }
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
  const probe = new Queue(`${prefix}-probe`, {
    connection: failFast(connection.port ?? 6379),
    prefix,
  })
  probe.on('error', () => undefined)
  try {
    await probe.getJobCounts()
    redisReady = true
  } catch {
    redisReady = false
  } finally {
    await probe.close().catch(() => undefined)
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
    if (!redisReady) return context.skip()
    const target = names[0]!
    const queue = new Queue(target, { connection, prefix })
    seeded.push(queue)
    await queue.add('health-probe', { at: Date.now() })
    await queue.add('health-probe-delayed', { at: Date.now() }, { delay: 60_000 })

    const app = await appWith(
      (name) => new Queue(name, { connection: failFast(connection.port ?? 6379), prefix })
    )
    try {
      const response = await request(await listenHttpApp(app))
        .get('/api/v1/health/queues')
        .expect(200)
      const body = queueHealthResponseSchema.parse(response.body)

      expect(body.countsStatus).toBe('available')
      expect(body.queues).toEqual(names)
      expect(body.queueCounts?.[target]).toEqual({
        waiting: 1,
        active: 0,
        completed: 0,
        failed: 0,
        delayed: 1,
        paused: 0,
      })
      for (const name of names.slice(1))
        expect(body.queueCounts?.[name]).toEqual({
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

  it('8.3-INT-033 answers 200 unavailable within the deadline when Redis refuses connections', async () => {
    const port = await closedPort()
    // A client closed while its connection is still failing rejects a BullMQ-internal promise
    // nobody handles; under Node's default that crashes the API on every health hit while Redis
    // is down. Collected here so the failure names itself.
    const unhandled: unknown[] = []
    const collect = (reason: unknown) => unhandled.push(reason)
    process.on('unhandledRejection', collect)
    const app = await appWith((name) => new Queue(name, { connection: failFast(port) }))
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
  it('8.3-INT-034 answers unavailable within the deadline and closes every socket when Redis accepts but never replies', async () => {
    // A Redis that hangs (a stalled proxy, a frozen instance) connects and then never answers,
    // so the deadline decides, not a refused connection. Every client must still be closed:
    // a health route polled while Redis hangs must not grow one open socket per queue per hit.
    const sockets = new Set<Socket>()
    const silent = createServer((socket) => {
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
    const app = appWith((name) => new Queue(name, { connection: failFast(port) }))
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
