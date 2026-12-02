// Learning path Step 116: Community worker image re-baseline.
// Story 8.10 AC2 (review BH18): the community worker exports traces through OTLP.
// A real OTLP/HTTP receiver on 127.0.0.1 stands in for Grafana, so this proves the request the
// worker sends (path, auth header, service name), not a mock's call log. The image build repeats
// the drill from the pruned tree (`start-community-worker-production.mjs --self-test`).
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { diag, DiagLogLevel, trace } from '@opentelemetry/api'
import { NodeTracerProvider } from '@opentelemetry/sdk-trace-node'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  COMMUNITY_TRACING_ERROR_LOG_INTERVAL_MS,
  COMMUNITY_TRACING_SHUTDOWN_TIMEOUT_MS,
  COMMUNITY_WORKER_SERVICE_NAME,
  createExportErrorHandler,
  startCommunityTracing,
  type CommunityTracing,
} from './community-tracing'
import { resetOpenTelemetryDiagnosticsForTests } from '../otlp-exporter-config'

interface LogEntry {
  level: string
  fields: Record<string, unknown>
  message?: string
}

/** Every pino call the tracing module makes, so a log line's fields can be asserted exactly. */
const logs = vi.hoisted(
  () => [] as { level: string; fields: Record<string, unknown>; message?: string }[]
)

vi.mock('../logger/pino.config.js', async (importOriginal) => {
  const record =
    (level: string) => (fields: Record<string, unknown> | string, message?: string) => {
      if (typeof fields === 'string') logs.push({ level, fields: {}, message: fields })
      else logs.push({ level, fields, message })
    }
  const recorder: Record<string, unknown> = {
    trace: record('trace'),
    debug: record('debug'),
    info: record('info'),
    warn: record('warn'),
    error: record('error'),
    fatal: record('fatal'),
  }
  recorder.child = () => recorder
  return {
    ...(await importOriginal<object>()),
    createBaseLogger: () => recorder,
  }
})

const warnings = (event: string): LogEntry[] =>
  logs.filter((entry) => entry.level === 'warn' && entry.fields.event === event)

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
async function startReceiver(
  options: { hang?: boolean; status?: number } = {}
): Promise<Receiver> {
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
      response.writeHead(options.status ?? 200, { 'content-type': 'application/json' })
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
    logs.length = 0
    resetOpenTelemetryDiagnosticsForTests()
    diag.disable()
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

  it('honours a shutdown bound the caller gives it', async () => {
    // Review R3: the bootstrap hands tracing only the time left before its own deadline.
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
      const stopping = tracing?.shutdown(1_000).then(() => {
        settled = true
      })
      await vi.advanceTimersByTimeAsync(999)
      expect(settled).toBe(false)
      await vi.advanceTimersByTimeAsync(2)
      await stopping
      expect(settled).toBe(true)
    } finally {
      vi.useRealTimers()
      stuck.mockRestore()
      tracing = null
    }
  })

  it('warns when the collector refuses a scheduled export, naming only the error and status', async () => {
    // Review R1: an expired Grafana token must show in the worker log, without the token. In
    // production spans leave on the batch timer, and a failed timer export reaches only the global
    // error handler (forceFlush hands its failure to the caller instead), so drive the timer.
    vi.stubEnv('OTEL_BSP_SCHEDULE_DELAY', '20')
    try {
      receiver = await startReceiver({ status: 401 })
      tracing = startCommunityTracing({
        NODE_ENV: 'production',
        GRAFANA_OTLP_ENDPOINT: receiver.endpoint,
        ...CREDENTIALS,
      })

      trace
        .getTracer('community-tracing-spec')
        .startSpan('community.spec.refused.1')
        .end()
      await vi.waitFor(() =>
        expect(warnings('community_tracing_export_failed')).toHaveLength(1)
      )
      // A second refusal inside the minute is counted, not logged.
      trace
        .getTracer('community-tracing-spec')
        .startSpan('community.spec.refused.2')
        .end()
      await vi.waitFor(() => expect(receiver?.received.length).toBeGreaterThanOrEqual(2))
      await new Promise((resolve) => setTimeout(resolve, 50))

      const failed = warnings('community_tracing_export_failed')
      expect(failed, JSON.stringify(logs)).toHaveLength(1)
      expect(failed[0]?.fields).toEqual({
        event: 'community_tracing_export_failed',
        reason: expect.any(String) as unknown,
        status: 401,
        suppressed: 0,
      })
      const line = JSON.stringify(failed[0])
      for (const secret of [
        'test-token',
        'Basic',
        receiver.endpoint,
        '127.0.0.1',
        '/otlp',
      ])
        expect(line).not.toContain(secret)
      expect(logs.filter((entry) => entry.level === 'error')).toEqual([])
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('logs again after the interval with the count it suppressed', () => {
    let clock = 0
    const handle = createExportErrorHandler(() => clock)
    const refusal = Object.assign(new Error('Unauthorized https://secret.example/otlp'), {
      code: 401,
    })
    handle(refusal)
    clock = COMMUNITY_TRACING_ERROR_LOG_INTERVAL_MS - 1
    handle(refusal)
    handle(refusal)
    clock = COMMUNITY_TRACING_ERROR_LOG_INTERVAL_MS
    handle(new TypeError('socket hang up'))

    const failed = warnings('community_tracing_export_failed').map(
      (entry) => entry.fields
    )
    expect(COMMUNITY_TRACING_ERROR_LOG_INTERVAL_MS).toBe(60_000)
    expect(failed).toEqual([
      {
        event: 'community_tracing_export_failed',
        reason: 'Error',
        status: 401,
        suppressed: 0,
      },
      { event: 'community_tracing_export_failed', reason: 'TypeError', suppressed: 2 },
    ])
    expect(JSON.stringify(logs)).not.toContain('secret.example')
  })

  it('routes OpenTelemetry diagnostics through OTEL_LOG_LEVEL like the API', () => {
    const setLogger = vi.spyOn(diag, 'setLogger')
    try {
      tracing = startCommunityTracing({
        NODE_ENV: 'production',
        OTEL_LOG_LEVEL: 'debug',
        GRAFANA_OTLP_ENDPOINT: 'http://127.0.0.1:9/otlp',
        ...CREDENTIALS,
      })
      expect(setLogger).toHaveBeenCalledTimes(1)
      expect(setLogger.mock.calls[0]?.[1]).toBe(DiagLogLevel.DEBUG)
    } finally {
      setLogger.mockRestore()
    }
  })

  it('refuses an endpoint the exporter cannot parse and keeps the worker running, logging no URL', () => {
    // Review R2: a schemeless endpoint threw inside startCommunityWorkers and exited the worker.
    let started: CommunityTracing | null = null
    expect(() => {
      started = startCommunityTracing({
        NODE_ENV: 'production',
        GRAFANA_OTLP_ENDPOINT: 'otlp-gateway.example.invalid/otlp',
        ...CREDENTIALS,
      })
    }).not.toThrow()
    expect(started).toBeNull()

    const refused = warnings('community_tracing_config_refused')
    expect(refused).toHaveLength(1)
    const line = JSON.stringify(refused[0])
    for (const secret of ['otlp-gateway', 'example.invalid', 'test-token', 'Basic'])
      expect(line).not.toContain(secret)
    // Nothing was registered: spans stay non-recording.
    expect(trace.getTracer('community-tracing-spec').startSpan('x').isRecording()).toBe(
      false
    )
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
