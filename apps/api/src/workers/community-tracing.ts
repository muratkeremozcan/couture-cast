// Story 8.10 tracing owner: export the community worker's job spans over OTLP inside the 150 MB image budget in `apps/api/src/workers/community-tracing.ts`
import { trace, type Tracer } from '@opentelemetry/api'
import { setGlobalErrorHandler } from '@opentelemetry/core'
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http'
import { resourceFromAttributes } from '@opentelemetry/resources'
import { BatchSpanProcessor } from '@opentelemetry/sdk-trace-base'
import { NodeTracerProvider } from '@opentelemetry/sdk-trace-node'
import { ATTR_SERVICE_VERSION } from '@opentelemetry/semantic-conventions'
import { createBaseLogger } from '../logger/pino.config.js'
import { COMMUNITY_JOB_TRACER_NAME } from '../modules/community/community-job-span.js'
import {
  configureOpenTelemetryDiagnostics,
  createTelemetryResource,
  resolveOtlpExporterConfig,
  resolveSignalEndpoint,
} from '../otlp-exporter-config.js'

/**
 * OTLP trace export for the hosted community worker (Story 8.10, closing Story 6.2b review BH18).
 *
 * WHY NOT THE API'S SDK. `instrumentation.ts` starts `@opentelemetry/sdk-node` with the
 * auto-instrumentations and a metric exporter; together they did not fit the worker image's 150 MB
 * pruned `node_modules`, so the worker shipped with no exporter at all. This module starts a
 * trace-only provider instead: `NodeTracerProvider`, a batch span processor and the OTLP/HTTP
 * trace exporter, with no instrumentation patching. The spans are the ones the worker creates
 * itself, one per moderation or comment job (`community-moderation.worker.ts`), and pino stamps
 * the active trace and span ids on every log line written inside one. The prune library forbids
 * `sdk-node`, the auto-instrumentations and the metric exporter in this image
 * (`scripts/lib/worker-prune.mjs`), and the build-time self-test exports one span from the pruned
 * tree (`scripts/start-community-worker-production.mjs`).
 *
 * SAME SETTINGS AS THE API. `GRAFANA_OTLP_ENDPOINT` plus `GRAFANA_OTLP_AUTH_HEADER` (or
 * `GRAFANA_INSTANCE_ID` and `GRAFANA_API_KEY`), resolved by `otlp-exporter-config.ts`. With no
 * endpoint, or credentials missing, nothing starts and nothing connects. Like the API it stays off
 * under `NODE_ENV=test` and `OTEL_SDK_DISABLED=true`.
 */
type EnvVars = Record<string, string | undefined>

const logger = createBaseLogger().child({ feature: 'community-tracing' })

/** The worker's `service.name` unless `OTEL_SERVICE_NAME` names another. */
export const COMMUNITY_WORKER_SERVICE_NAME = 'couturecast-community-worker'

/**
 * The longest shutdown waits for the last spans to export, and the exporter's own request
 * timeout. The bootstrap passes less when its 20-second deadline (`COMMUNITY_SHUTDOWN_TIMEOUT_MS`)
 * has less left (`communityTracingShutdownBudgetMs`), so a collector that never answers costs the
 * last batch, never the shutdown.
 */
export const COMMUNITY_TRACING_SHUTDOWN_TIMEOUT_MS = 5_000

/** How often a failing export may log; a collector that rejects every batch logs once a minute. */
export const COMMUNITY_TRACING_ERROR_LOG_INTERVAL_MS = 60_000

export interface CommunityTracing {
  readonly tracer: Tracer
  /** Exports every ended span now. */
  forceFlush(): Promise<void>
  /**
   * Exports what is left and stops, giving up after `timeoutMs` (default
   * `COMMUNITY_TRACING_SHUTDOWN_TIMEOUT_MS`). The first call's bound holds for every later call.
   */
  shutdown(timeoutMs?: number): Promise<void>
}

let active: CommunityTracing | null = null

/**
 * Starts the worker's trace export and registers it as the global tracer provider, or returns
 * null when export is off. A second call returns the running export. A configuration the exporter
 * refuses, such as an endpoint with no scheme, logs a warning and returns null: telemetry must
 * never stop the only process that screens posts.
 */
export function startCommunityTracing(
  env: EnvVars = process.env
): CommunityTracing | null {
  if (active) return active
  if (env.NODE_ENV === 'test' || env.OTEL_SDK_DISABLED === 'true') return null
  const exporterConfig = resolveOtlpExporterConfig(env)
  if (!exporterConfig) return null

  let provider: NodeTracerProvider
  try {
    provider = createProvider(env, exporterConfig)
  } catch (error) {
    // The message can quote the endpoint; only the error's name is logged.
    logger.warn(
      {
        event: 'community_tracing_config_refused',
        reason: error instanceof Error ? error.name : 'unknown',
      },
      'Trace export configuration refused; the worker runs without trace export'
    )
    return null
  }
  configureOpenTelemetryDiagnostics(env)
  setGlobalErrorHandler(createExportErrorHandler())
  provider.register()

  let stopping: Promise<void> | undefined
  const tracing: CommunityTracing = {
    tracer: trace.getTracer(COMMUNITY_JOB_TRACER_NAME),
    forceFlush: () => provider.forceFlush(),
    shutdown: (timeoutMs = COMMUNITY_TRACING_SHUTDOWN_TIMEOUT_MS) =>
      (stopping ??= withDeadline(provider.shutdown(), timeoutMs)
        .catch((error: unknown) => {
          logger.warn(
            {
              event: 'community_tracing_shutdown_failed',
              reason: error instanceof Error ? error.name : 'unknown',
            },
            'Trace export did not finish before shutdown'
          )
        })
        .finally(() => {
          trace.disable()
          if (active === tracing) active = null
        })),
  }
  active = tracing
  logger.info(
    { event: 'community_tracing_started', serviceName: resourceServiceName(env) },
    'Community worker trace export started'
  )
  return tracing
}

/**
 * The tracing shutdown's bound inside the bootstrap's shutdown: the full
 * `COMMUNITY_TRACING_SHUTDOWN_TIMEOUT_MS`, or less when the deadline has less left once the
 * workers drained, keeping `marginMs` for the database disconnect after it. Never negative.
 */
export function communityTracingShutdownBudgetMs(
  remainingMs: number,
  marginMs: number
): number {
  return Math.max(
    0,
    Math.min(COMMUNITY_TRACING_SHUTDOWN_TIMEOUT_MS, remainingMs - marginMs)
  )
}

function createProvider(
  env: EnvVars,
  exporterConfig: NonNullable<ReturnType<typeof resolveOtlpExporterConfig>>
): NodeTracerProvider {
  const commitSha = env.COMMUNITY_WORKER_COMMIT_SHA?.trim()
  const resource = createTelemetryResource(env, COMMUNITY_WORKER_SERVICE_NAME).merge(
    commitSha ? resourceFromAttributes({ [ATTR_SERVICE_VERSION]: commitSha }) : null
  )
  const exporter = new OTLPTraceExporter({
    ...exporterConfig,
    url: resolveSignalEndpoint(exporterConfig.url, 'traces'),
    timeoutMillis: COMMUNITY_TRACING_SHUTDOWN_TIMEOUT_MS,
  })
  return new NodeTracerProvider({
    resource,
    spanProcessors: [
      new BatchSpanProcessor(exporter, {
        exportTimeoutMillis: COMMUNITY_TRACING_SHUTDOWN_TIMEOUT_MS,
      }),
    ],
  })
}

/**
 * OpenTelemetry reports a failed export through its global error handler, whose default writes
 * to a diagnostics logger the worker does not set unless `OTEL_LOG_LEVEL` asks for one. This one
 * logs a pino warning with the error's name and HTTP status only (never its message, headers or
 * body, which can carry the endpoint or a credential), at most once per
 * `COMMUNITY_TRACING_ERROR_LOG_INTERVAL_MS`, with the count suppressed since the last line.
 */
export function createExportErrorHandler(
  now: () => number = Date.now
): (error: unknown) => void {
  let lastLoggedAt: number | undefined
  let suppressed = 0
  return (error: unknown) => {
    const at = now()
    if (
      lastLoggedAt !== undefined &&
      at - lastLoggedAt < COMMUNITY_TRACING_ERROR_LOG_INTERVAL_MS
    ) {
      suppressed += 1
      return
    }
    lastLoggedAt = at
    const code = (error as { code?: unknown } | null)?.code
    logger.warn(
      {
        event: 'community_tracing_export_failed',
        reason: error instanceof Error ? error.name : typeof error,
        ...(typeof code === 'number' ? { status: code } : {}),
        suppressed,
      },
      'Trace export failed'
    )
    suppressed = 0
  }
}

function resourceServiceName(env: EnvVars): string {
  return env.OTEL_SERVICE_NAME ?? COMMUNITY_WORKER_SERVICE_NAME
}

class TracingShutdownTimeoutError extends Error {
  override readonly name = 'TracingShutdownTimeoutError'
}

function withDeadline(work: Promise<void>, timeoutMs: number): Promise<void> {
  let timer: NodeJS.Timeout | undefined
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new TracingShutdownTimeoutError()), timeoutMs)
    timer.unref()
  })
  return Promise.race([work, deadline]).finally(() => clearTimeout(timer))
}
