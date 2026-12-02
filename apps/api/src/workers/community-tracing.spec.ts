// Learning path Step 116: Community worker image re-baseline.
// Story 8.10 AC2 (review BH18): the community worker exports traces through OTLP.
// A real OTLP/HTTP receiver on 127.0.0.1 stands in for Grafana, so this proves the request the
// worker sends (path, auth header, service name), not a mock's call log. The image build repeats
// the drill from the pruned tree (`start-community-worker-production.mjs --self-test`).
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { trace } from '@opentelemetry/api'
import { NodeTracerProvider } from '@opentelemetry/sdk-trace-node'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  COMMUNITY_TRACING_SHUTDOWN_TIMEOUT_MS,
  COMMUNITY_WORKER_SERVICE_NAME,
  startCommunityTracing,
  type CommunityTracing,
} from './community-tracing'

interface Received {
  path: string
  headers: IncomingHttpHeaders
  body: string
}

interface Receiver {
  endpoint: string
  received: Received[]
  close: () => Promise<void>
}

/** An OTLP/HTTP collector that records each request; `hang` never answers. */
async function startReceiver(options: { hang?: boolean } = {}): Promise<Receiver> {
  const received: Received[] = []
  const server: Server = createServer((request, response) => {
    const chunks: Buffer[] = []
    request.on('data', (chunk: Buffer) => chunks.push(chunk))
    request.on('end', () => {
      received.push({
        path: request.url ?? '',
        headers: request.headers,
        body: Buffer.concat(chunks).toString('utf8'),
      })
      if (options.hang) return
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end('{}')
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  return {
    endpoint: `http://127.0.0.1:${port}/otlp`,
    received,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections()
        server.close(() => resolve())
      }),
  }
}

/** The resource attribute `key` from an OTLP/JSON trace export body. */
function resourceAttribute(body: string, key: string): string | undefined {
  const payload = JSON.parse(body) as {
    resourceSpans: {
      resource: { attributes: { key: string; value: { stringValue?: string } }[] }
    }[]
  }
  return payload.resourceSpans[0]?.resource.attributes.find((a) => a.key === key)?.value
    .stringValue
}

function spanNames(body: string): string[] {
  const payload = JSON.parse(body) as {
    resourceSpans: { scopeSpans: { spans: { name: string }[] }[] }[]
  }
  return payload.resourceSpans.flatMap((r) =>
    r.scopeSpans.flatMap((s) => s.spans.map((span) => span.name))
  )
}

const CREDENTIALS = { GRAFANA_INSTANCE_ID: '1555123', GRAFANA_API_KEY: 'test-token' }
const BASIC_AUTH = `Basic ${Buffer.from('1555123:test-token').toString('base64')}`

describe('startCommunityTracing', () => {
  let receiver: Receiver | undefined
  let tracing: CommunityTracing | null = null

  afterEach(async () => {
    await tracing?.shutdown()
    tracing = null
    trace.disable()
    await receiver?.close()
    receiver = undefined
  })

  it('starts nothing under test, when disabled, or without a complete Grafana config', () => {
    const endpoint = 'http://127.0.0.1:9/otlp'
    expect(
      startCommunityTracing({
        NODE_ENV: 'test',
        GRAFANA_OTLP_ENDPOINT: endpoint,
        ...CREDENTIALS,
      })
    ).toBeNull()
    expect(
      startCommunityTracing({
        NODE_ENV: 'production',
        OTEL_SDK_DISABLED: 'true',
        GRAFANA_OTLP_ENDPOINT: endpoint,
        ...CREDENTIALS,
      })
    ).toBeNull()
    expect(startCommunityTracing({ NODE_ENV: 'production', ...CREDENTIALS })).toBeNull()
    // An endpoint without credentials would export unauthenticated; the shared resolver refuses.
    expect(
      startCommunityTracing({ NODE_ENV: 'production', GRAFANA_OTLP_ENDPOINT: endpoint })
    ).toBeNull()
  })

  it('exports a span to /v1/traces with the Grafana auth header and the worker service name', async () => {
    receiver = await startReceiver()
    tracing = startCommunityTracing({
      NODE_ENV: 'production',
      GRAFANA_OTLP_ENDPOINT: receiver.endpoint,
      ...CREDENTIALS,
    })
    expect(tracing).not.toBeNull()

    // The worker's own spans go through the global tracer, so the provider must be registered.
    trace.getTracer('community-tracing-spec').startSpan('community.spec.export').end()
    await tracing?.forceFlush()

    expect(receiver.received).toHaveLength(1)
    const request = receiver.received[0] as Received
    expect(request.path).toBe('/otlp/v1/traces')
    expect(request.headers.authorization).toBe(BASIC_AUTH)
    expect(request.headers['content-type']).toMatch(/application\/json/)
    expect(spanNames(request.body)).toEqual(['community.spec.export'])
    expect(COMMUNITY_WORKER_SERVICE_NAME).toBe('couturecast-community-worker')
    expect(resourceAttribute(request.body, 'service.name')).toBe(
      'couturecast-community-worker'
    )
    expect(resourceAttribute(request.body, 'deployment.environment.name')).toBe(
      'production'
    )
    // The token travels in the header only.
    expect(request.body).not.toContain('test-token')
  })

  it('takes OTEL_SERVICE_NAME over the default service name', async () => {
    receiver = await startReceiver()
    tracing = startCommunityTracing({
      NODE_ENV: 'production',
      OTEL_SERVICE_NAME: 'couturecast-community-worker-canary',
      GRAFANA_OTLP_ENDPOINT: receiver.endpoint,
      ...CREDENTIALS,
    })

    trace.getTracer('community-tracing-spec').startSpan('community.spec.rename').end()
    await tracing?.forceFlush()

    expect(resourceAttribute(receiver.received[0]?.body ?? '{}', 'service.name')).toBe(
      'couturecast-community-worker-canary'
    )
  })

  it('gives up on a collector that never answers inside the shutdown bound', async () => {
    receiver = await startReceiver({ hang: true })
    tracing = startCommunityTracing({
      NODE_ENV: 'production',
      GRAFANA_OTLP_ENDPOINT: receiver.endpoint,
      ...CREDENTIALS,
    })
    expect(COMMUNITY_TRACING_SHUTDOWN_TIMEOUT_MS).toBe(5_000)

    trace.getTracer('community-tracing-spec').startSpan('community.spec.hang').end()
    const startedAt = Date.now()
    const outcome = await Promise.allSettled([tracing?.shutdown()])
    const elapsed = Date.now() - startedAt
    tracing = null

    // Settles (either way) inside the bound plus scheduling slack, so a dead collector
    // cannot hold SIGTERM past the bootstrap's own shutdown deadline.
    expect(outcome).toHaveLength(1)
    expect(elapsed).toBeLessThan(COMMUNITY_TRACING_SHUTDOWN_TIMEOUT_MS + 1_500)
    expect(receiver.received.length).toBeGreaterThanOrEqual(1)
  }, 15_000)

  it('abandons a provider shutdown that never settles at the shutdown bound', async () => {
    // The exporter's own request timeout bounds a dead collector; this bounds everything else
    // the provider waits on, so SIGTERM never waits on telemetry past the bound.
    receiver = await startReceiver()
    tracing = startCommunityTracing({
      NODE_ENV: 'production',
      GRAFANA_OTLP_ENDPOINT: receiver.endpoint,
      ...CREDENTIALS,
    })
    const stuck = vi
      .spyOn(NodeTracerProvider.prototype, 'shutdown')
      .mockImplementation(() => new Promise<void>(() => undefined))
    vi.useFakeTimers()
    try {
      let settled = false
      const stopping = tracing?.shutdown().then(() => {
        settled = true
      })
      await vi.advanceTimersByTimeAsync(COMMUNITY_TRACING_SHUTDOWN_TIMEOUT_MS - 1)
      expect(settled).toBe(false)
      await vi.advanceTimersByTimeAsync(2)
      await stopping
      expect(settled).toBe(true)
      expect(stuck).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
      stuck.mockRestore()
      tracing = null
    }
  })

  it('loads no OpenTelemetry package the community image forbids', () => {
    // The pruned image fails its build on these (scripts/lib/worker-prune.mjs); the API's
    // instrumentation module loads them, so the worker reaches the shared config another way.
    for (const file of ['community-tracing.ts', '../otlp-exporter-config.ts']) {
      const code = readFileSync(join(__dirname, file), 'utf8').replace(
        /^\s*(\/\/|\*|\/\*).*$/gm,
        ''
      )
      expect(code, file).not.toMatch(
        /@opentelemetry\/(sdk-node|auto-instrumentations-node|exporter-metrics-otlp-http)/
      )
      expect(code, file).not.toMatch(/from ['"](\.\.?\/)+instrumentation(\.js)?['"]/)
    }
  })
})
