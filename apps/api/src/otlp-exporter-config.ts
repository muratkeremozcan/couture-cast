// Story 8.10 OTLP config owner: one Grafana OTLP endpoint, auth and resource contract for the API and the community worker in `apps/api/src/otlp-exporter-config.ts`
import { DiagConsoleLogger, DiagLogLevel, diag } from '@opentelemetry/api'
import { resourceFromAttributes } from '@opentelemetry/resources'
import {
  ATTR_SERVICE_NAME,
  ATTR_SERVICE_VERSION,
} from '@opentelemetry/semantic-conventions'

/**
 * Story 0.7 Task 4 step 1, moved out of `instrumentation.ts` by Story 8.10: where OTLP data goes
 * and how it authenticates. This module imports no SDK, so the hosted community worker, whose
 * pruned image cannot carry `@opentelemetry/sdk-node`, resolves the same settings the API does.
 */
type EnvVars = Record<string, string | undefined>

export type OtlpExporterConfig = {
  headers: Record<string, string>
  url: string
}

const DEPLOYMENT_ENVIRONMENT_ATTRIBUTE = 'deployment.environment.name'

let diagnosticsLoggerConfigured = false

/** The API's service name, used when neither `OTEL_SERVICE_NAME` nor a caller default is given. */
export const API_SERVICE_NAME = 'couturecast-api'

export function normalizeGrafanaOtlpAuthHeader(header: string): string {
  const trimmed = header.trim()

  if (trimmed.startsWith('Authorization=')) {
    const rawValue = trimmed.slice('Authorization='.length).trim()

    try {
      return decodeURIComponent(rawValue).trim()
    } catch {
      return rawValue.replace(/%20/g, ' ').trim()
    }
  }

  return trimmed
}

function isGrafanaOtlpAuthDisabled(header: string): boolean {
  const normalized = normalizeGrafanaOtlpAuthHeader(header).toLowerCase()
  return normalized === 'disabled' || normalized === 'none'
}

export function resolveGrafanaOtlpAuthHeader(env: EnvVars): string | null {
  const directHeader = env.GRAFANA_OTLP_AUTH_HEADER
  if (directHeader) {
    if (isGrafanaOtlpAuthDisabled(directHeader)) {
      return null
    }
    return normalizeGrafanaOtlpAuthHeader(directHeader)
  }

  const instanceId = env.GRAFANA_INSTANCE_ID
  const apiKey = env.GRAFANA_API_KEY

  if (!instanceId || !apiKey) {
    return null
  }

  const encoded = Buffer.from(`${instanceId}:${apiKey}`).toString('base64')
  return `Basic ${encoded}`
}

export function resolveSignalEndpoint(
  baseUrl: string,
  signal: 'traces' | 'metrics'
): string {
  const trimmed = baseUrl.replace(/\/+$/, '')
  const suffix = `/v1/${signal}`

  if (trimmed.endsWith(suffix)) {
    return trimmed
  }

  return `${trimmed}${suffix}`
}

export function createTelemetryResource(
  env: EnvVars = process.env,
  defaultServiceName: string = API_SERVICE_NAME
) {
  const deploymentEnvironment =
    env.APP_ENV ?? env.DEPLOY_ENV ?? env.VERCEL_ENV ?? env.NODE_ENV ?? 'local'

  return resourceFromAttributes({
    [ATTR_SERVICE_NAME]: env.OTEL_SERVICE_NAME ?? defaultServiceName,
    [ATTR_SERVICE_VERSION]: env.npm_package_version ?? '0.0.1',
    [DEPLOYMENT_ENVIRONMENT_ATTRIBUTE]: deploymentEnvironment,
  })
}

// Flow ref S0.7/T4/1: define backend endpoint + auth before any exporter is
// created so missing creds can no-op safely.
export function resolveOtlpExporterConfig(
  env: EnvVars = process.env
): OtlpExporterConfig | null {
  const url = env.GRAFANA_OTLP_ENDPOINT
  const directHeader = env.GRAFANA_OTLP_AUTH_HEADER

  if (!url) {
    return null
  }

  if (directHeader && isGrafanaOtlpAuthDisabled(directHeader)) {
    return {
      url,
      headers: {},
    }
  }

  const authHeader = resolveGrafanaOtlpAuthHeader(env)
  if (!authHeader) {
    return null
  }

  return {
    url,
    headers: {
      Authorization: authHeader,
    },
  }
}

/** OpenTelemetry's own diagnostics level from `OTEL_LOG_LEVEL`, or null when unset or unknown. */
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

export function resetOpenTelemetryDiagnosticsForTests() {
  diagnosticsLoggerConfigured = false
}
