// Step 10 step 1 owner: searchable owner anchor
import type { IncomingMessage, RequestOptions } from 'node:http'
import {
  DiagConsoleLogger,
  DiagLogLevel,
  diag,
  type Attributes,
} from '@opentelemetry/api'
import { getNodeAutoInstrumentations } from '@opentelemetry/auto-instrumentations-node'
import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-http'
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http'
import {
  type NodeSDKConfiguration,
  NodeSDK,
  core,
  metrics,
} from '@opentelemetry/sdk-node'
import { redactTripRequestPath } from './logger/private-trip-path.js'
import {
  createTelemetryResource,
  resolveOtlpExporterConfig,
  resolveSignalEndpoint,
} from './otlp-exporter-config.js'

// Story 8.10: the OTLP config moved to `otlp-exporter-config.ts` so the community worker reads the
// same settings without importing the full SDK; these re-exports keep the API's callers unchanged.
export {
  createTelemetryResource,
  normalizeGrafanaOtlpAuthHeader,
  resolveGrafanaOtlpAuthHeader,
  resolveOtlpExporterConfig,
  resolveSignalEndpoint,
} from './otlp-exporter-config.js'

/** Story 0.7 owner file: OpenTelemetry bootstrap and OTLP export configuration.
 * OpenTelemetry (OTEL) in this service:
 * - Why: vendor-neutral observability so traces/metrics/log context are consistent across tools.
 * - Problem solved: fragmented debugging ("logs say one thing, APM says another") and vendor lock-in.
 * - Alternatives: Datadog APM, New Relic, Dynatrace, Elastic APM, Sentry Performance.
 * Ownership anchors:
 * - Story 0.7 Task 4 step 1 owner: define OTLP backend endpoint + auth resolution.
 * - Story 0.7 Task 4 step 2 owner: create OTLP exporters for traces and metrics.
 * - Story 0.7 Task 4 step 3 owner: enable instrumentation + W3C propagation.
 * - Story 0.7 Task 4 step 4 owner: initialize the SDK before app bootstrap.
 */
type EnvVars = Record<string, string | undefined>

type TelemetrySdk = Pick<NodeSDK, 'start' | 'shutdown'>

type InitializeRuntime = {
  createSdk?: (options: Partial<NodeSDKConfiguration>) => TelemetrySdk
}

let telemetrySdk: TelemetrySdk | null = null
let diagnosticsLoggerConfigured = false

export function resolveOtelDiagnosticLogLevel(
  env: EnvVars = process.env
): DiagLogLevel | null {
  const value = env.OTEL_LOG_LEVEL?.toLowerCase().trim()

  switch (value) {
    case 'all':
      return DiagLogLevel.ALL
    case 'debug':
      return DiagLogLevel.DEBUG
    case 'info':
      return DiagLogLevel.INFO
    case 'warn':
      return DiagLogLevel.WARN
    case 'error':
      return DiagLogLevel.ERROR
    case 'verbose':
      return DiagLogLevel.VERBOSE
    case 'none':
      return DiagLogLevel.NONE
    default:
      return null
  }
}

export function configureOpenTelemetryDiagnostics(env: EnvVars = process.env): boolean {
  const logLevel = resolveOtelDiagnosticLogLevel(env)
  if (logLevel === null || diagnosticsLoggerConfigured) {
    return false
  }

  diag.setLogger(new DiagConsoleLogger(), logLevel)
  diagnosticsLoggerConfigured = true
  return true
}

/**
 * Span URL attributes carry no query string. Outgoing provider calls put the API key
 * (`appid`, `key`), the city search text (`q`) and the approximate device position
 * (`lat`, `lon`) in the query; incoming search requests carry the city text. Each hook
 * overrides every attribute the instrumentation fills from the full URL with origin plus
 * path, and empties the query. A URL that cannot be parsed is replaced, never kept.
 */
const REDACTED_URL = 'REDACTED'

function withoutQuery(raw: string, base?: string): { full: string; path: string } {
  try {
    const url = new URL(raw, base)
    const path = redactTripRequestPath(url.pathname)
    return { full: `${url.origin}${path}`, path }
  } catch {
    return { full: REDACTED_URL, path: REDACTED_URL }
  }
}

/** `@opentelemetry/instrumentation-undici`: every `fetch` the API makes. */
export function redactUndiciSpanUrl(request: {
  origin: string
  path: string
}): Attributes {
  const { full, path } = withoutQuery(request.path, request.origin)
  return { 'url.full': full, 'url.path': path, 'url.query': '' }
}

/** `@opentelemetry/instrumentation-http`, outgoing: old and stable attribute names alike. */
export function redactOutgoingHttpSpanUrl(options: RequestOptions): Attributes {
  const protocol = options.protocol ?? 'http:'
  const host = options.hostname ?? options.host ?? 'localhost'
  const port = options.port ? `:${options.port}` : ''
  const { full, path } = withoutQuery(options.path ?? '/', `${protocol}//${host}${port}`)
  return { 'url.full': full, 'url.path': path, 'http.url': full, 'http.target': path }
}

/** `@opentelemetry/instrumentation-http`, incoming: the search query never reaches a span. */
export function redactIncomingHttpSpanUrl(request: IncomingMessage): Attributes {
  const host = request.headers.host ?? 'localhost'
  const { full, path } = withoutQuery(request.url ?? '/', `http://${host}`)
  return {
    'url.query': '',
    'url.full': full,
    'url.path': path,
    'http.url': full,
    'http.target': path,
  }
}

export function createNodeAutoInstrumentations() {
  return getNodeAutoInstrumentations({
    // Nest's separate request span records the raw URL without a redaction hook.
    '@opentelemetry/instrumentation-nestjs-core': { enabled: false },
    '@opentelemetry/instrumentation-undici': { startSpanHook: redactUndiciSpanUrl },
    '@opentelemetry/instrumentation-http': {
      startOutgoingSpanHook: redactOutgoingHttpSpanUrl,
      startIncomingSpanHook: redactIncomingHttpSpanUrl,
    },
  })
}

// Flow ref S0.7/T4/2: create OTLP exporters for traces/metrics from the shared
// Grafana config so both signals use the same auth contract.
export function createOpenTelemetrySdkOptions(
  env: EnvVars = process.env
): Partial<NodeSDKConfiguration> | null {
  const exporterConfig = resolveOtlpExporterConfig(env)
  if (!exporterConfig) {
    return null
  }

  const traceExporter = new OTLPTraceExporter({
    ...exporterConfig,
    url: resolveSignalEndpoint(exporterConfig.url, 'traces'),
  })
  const metricExporter = new OTLPMetricExporter({
    ...exporterConfig,
    url: resolveSignalEndpoint(exporterConfig.url, 'metrics'),
  })

  return {
    resource: createTelemetryResource(env),
    traceExporter,
    metricReaders: [
      new metrics.PeriodicExportingMetricReader({
        exporter: metricExporter,
      }),
    ],
    // Flow ref S0.7/T4/3: enable instrumentation + W3C propagation via
    // textMapPropagator + auto-instrumentations.
    textMapPropagator: new core.W3CTraceContextPropagator(),
    instrumentations: [createNodeAutoInstrumentations()],
  }
}

// Flow ref S0.7/T4/4: initialize SDK before app bootstrap so the first request
// path is instrumented instead of starting mid-flight.
export function initializeOpenTelemetry(
  env: EnvVars = process.env,
  runtime: InitializeRuntime = {}
): boolean {
  if (env.NODE_ENV === 'test' || env.OTEL_SDK_DISABLED === 'true' || telemetrySdk) {
    return false
  }

  const options = createOpenTelemetrySdkOptions(env)
  if (!options) {
    return false
  }

  configureOpenTelemetryDiagnostics(env)

  const createSdk =
    runtime.createSdk ??
    ((sdkOptions: Partial<NodeSDKConfiguration>) => new NodeSDK(sdkOptions))
  telemetrySdk = createSdk(options)
  telemetrySdk.start()

  return true
}

export async function shutdownOpenTelemetry(): Promise<void> {
  if (!telemetrySdk) {
    return
  }

  await telemetrySdk.shutdown()
  telemetrySdk = null
}

export function resetOpenTelemetryForTests() {
  telemetrySdk = null
  diagnosticsLoggerConfigured = false
}
