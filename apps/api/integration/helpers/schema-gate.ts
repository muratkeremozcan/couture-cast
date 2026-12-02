/**
 * Story CC-8.7 AC3 (deferred-work.md L400): the one schema gate every `apps/api/integration`
 * suite opens with.
 *
 * Before this, 28 suites each carried a `probeSchema`/`requireSchema` copy that turned a missing
 * table, a missing column or a refused connection into `context.skip()` on every test, so an
 * unmigrated database reported green with no assertion run. The gate fails instead, in CI and
 * locally. The one way to skip is `INTEGRATION_SCHEMA_OPTIONAL=true` (exactly that value), and
 * even then each test is skipped with a reason that names the suite and what was missing. No
 * workflow sets it (`src/testing/integration-schema-gate.guard.spec.ts` pins that).
 *
 * `integration/global-setup.ts` still tolerates an unreachable database, so `vitest run src`
 * needs no database: the failure lives here, in the suites that actually need one.
 *
 * Usage:
 *
 *   const schema = createSchemaGate('premium-theme.integration')
 *   beforeAll(async () => {
 *     if (!(await schema.probeTables(prisma, ['PremiumEntitlement']))) return
 *     // seed rows
 *   })
 *   afterAll(async () => { if (schema.ready) { cleanup } })
 *   it('...', async (context) => {
 *     if (!schema.check(context)) return
 *   })
 */

export const SCHEMA_OPT_OUT_ENV = 'INTEGRATION_SCHEMA_OPTIONAL'

const LOCAL_SUPABASE_URL = 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'
const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/
const MISSING_OBJECT = /does not exist|\b42P01\b|\b42703\b/

/** The database every integration suite talks to: the same chain `vitest.config.ts` pins. */
export function integrationDatabaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  return env.INTEGRATION_TEST_DATABASE_URL ?? env.DATABASE_URL ?? LOCAL_SUPABASE_URL
}

/** True only for the exact value `true`: `1`, `yes`, `TRUE` or padding do not opt out. */
export function isSchemaOptional(env: NodeJS.ProcessEnv = process.env): boolean {
  return env[SCHEMA_OPT_OUT_ENV] === 'true'
}

/**
 * Describes a connection URL as `host:port/database` only. User info and query parameters
 * (a password, `sslpassword`, any other credential) never reach a diagnostic.
 */
export function describeDatabase(url: string): string {
  try {
    const parsed = new URL(url)
    if (!parsed.hostname) return '<unparseable database URL>'
    const port = parsed.port ? `:${parsed.port}` : ''
    return `${parsed.hostname}${port}${parsed.pathname}`
  } catch {
    return '<unparseable database URL>'
  }
}

/** Replaces every `scheme://...` URL in `text` with its `describeDatabase` form. */
export function redactDatabaseUrls(text: string): string {
  return text.replace(/[a-z][a-z0-9+.-]*:\/\/[^\s'"`<>]+/gi, (url) =>
    describeDatabase(url)
  )
}

export interface SchemaProbeClient {
  $queryRawUnsafe(query: string): Promise<unknown>
}

export interface SchemaGateContext {
  skip: (note?: string) => void
}

export interface SchemaGate {
  /** True once at least one probe ran and none failed. */
  readonly ready: boolean
  /**
   * Probes each table (`SELECT 1 FROM "Table"`) and each listed column. Resolves `true` when all
   * exist. On any failure it rejects with the missing objects and the redacted database URL, or,
   * under the opt-out, logs that reason and resolves `false`.
   */
  probeTables(
    prisma: SchemaProbeClient,
    tables: readonly string[],
    columns?: Readonly<Record<string, readonly string[]>>
  ): Promise<boolean>
  /** Runs any other readiness probe (Redis, a role, a migration step) under the same rule. */
  probeWith(label: string, probe: () => Promise<unknown>): Promise<boolean>
  /**
   * Call first in every test. `true` when ready. Under the opt-out a failed probe skips the test
   * with its reason; otherwise a failed probe, or no probe at all, throws.
   */
  check(context: SchemaGateContext): boolean
}

function quoted(identifier: string): string {
  if (!IDENTIFIER.test(identifier)) {
    throw new Error(
      `schema gate: refusing to probe the identifier ${JSON.stringify(identifier)}`
    )
  }
  return `"${identifier}"`
}

function messageOf(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error)
  return redactDatabaseUrls(text.replace(/\s+/g, ' ').trim())
}

export function createSchemaGate(label: string): SchemaGate {
  let probes = 0
  const failures: string[] = []
  // Only a table or column probe points at migrations; a probeWith failure (PostgreSQL
  // reachability, Redis) names its own target in its label.
  let schemaFailed = false

  function reason(): string {
    if (schemaFailed) {
      return (
        `[${label}] integration schema not ready at ${describeDatabase(integrationDatabaseUrl())}: ` +
        `${failures.join('; ')}. Run \`node scripts/prisma-migrate-deploy.mjs\` against that ` +
        `database, or set ${SCHEMA_OPT_OUT_ENV}=true to skip these tests instead.`
      )
    }
    return (
      `[${label}] integration dependency not ready: ${failures.join('; ')}. Start it, or set ` +
      `${SCHEMA_OPT_OUT_ENV}=true to skip these tests instead.`
    )
  }

  function settle(newFailures: string[], fromSchemaProbe: boolean): boolean {
    probes += 1
    if (newFailures.length === 0) return true
    failures.push(...newFailures)
    if (fromSchemaProbe) schemaFailed = true
    if (!isSchemaOptional()) {
      throw new Error(reason())
    }
    console.warn(`${reason()} Skipping: ${SCHEMA_OPT_OUT_ENV}=true.`)
    return false
  }

  return {
    get ready() {
      return probes > 0 && failures.length === 0
    },

    async probeTables(prisma, tables, columns = {}) {
      const found: string[] = []
      const targets: { object: string; sql: string }[] = []
      for (const table of tables) {
        targets.push({
          object: `table "${table}"`,
          sql: `SELECT 1 FROM ${quoted(table)} LIMIT 1`,
        })
      }
      for (const [table, names] of Object.entries(columns)) {
        for (const column of names) {
          targets.push({
            object: `column "${table}"."${column}"`,
            sql: `SELECT ${quoted(column)} FROM ${quoted(table)} LIMIT 1`,
          })
        }
      }

      if (targets.length === 0) {
        throw new Error(
          `[${label}] probeTables was given no tables and no columns, so it would certify the schema without a query.`
        )
      }

      for (const target of targets) {
        try {
          await prisma.$queryRawUnsafe(target.sql)
        } catch (error) {
          const message = messageOf(error)
          if (MISSING_OBJECT.test(message)) {
            found.push(`missing ${target.object} (${message})`)
            continue
          }
          // A refused connection or any other error fails every later probe the same way.
          found.push(`probe of ${target.object} failed (${message})`)
          break
        }
      }
      return settle(found, true)
    },

    async probeWith(probeLabel, probe) {
      try {
        await probe()
        return settle([], false)
      } catch (error) {
        return settle([`${probeLabel} failed (${messageOf(error)})`], false)
      }
    },

    check(context) {
      if (probes > 0 && failures.length === 0) return true
      if (probes === 0) {
        throw new Error(
          `[${label}] schema gate checked before any probe ran: call probeTables or probeWith in beforeAll.`
        )
      }
      if (!isSchemaOptional()) {
        throw new Error(reason())
      }
      context.skip(reason())
      return false
    },
  }
}
