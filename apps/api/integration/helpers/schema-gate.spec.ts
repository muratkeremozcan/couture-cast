// Learning path Step 110: contract and integration test reliability (the schema gate).
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-110-contract-and-integration-test-reliability
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  SCHEMA_OPT_OUT_ENV,
  createSchemaGate,
  integrationDatabaseUrl,
  isSchemaOptional,
} from './schema-gate.js'

/**
 * 8.7-UNIT-001..003: the gate every `apps/api/integration` suite opens with.
 *
 * Before CC-8.7 each suite carried its own `probeSchema`/`requireSchema` pair that turned a
 * missing or unmigrated schema into `context.skip()`, so a database that predated a migration
 * reported green with no assertion run (deferred-work.md L400). The gate inverts that default: a
 * failed probe fails the suite, in CI and locally, unless `INTEGRATION_SCHEMA_OPTIONAL` is exactly
 * `true`, and even then every test is skipped with a reason rather than passing.
 *
 * The Prisma double below answers by query text, so these checks hold whether the gate probes
 * through `$queryRaw` or `$queryRawUnsafe`: any query naming a table or column in `absent` is
 * rejected the way PostgreSQL rejects it, and `unreachable` rejects everything the way a refused
 * connection does.
 */

const PASSWORD = 's3cret-pw'
const URL_WITH_PASSWORD = `postgresql://tester:${PASSWORD}@db.internal:5432/couture`

function prismaDouble(options: { absent?: string[]; unreachable?: boolean } = {}) {
  const answer = (...args: unknown[]): Promise<unknown> => {
    const text = JSON.stringify(args)
    if (options.unreachable) {
      return Promise.reject(new Error("Can't reach database server at `127.0.0.1:1`"))
    }
    const missing = (options.absent ?? []).find((name) => text.includes(name))
    if (missing) {
      return Promise.reject(new Error(`relation or column "${missing}" does not exist`))
    }
    return Promise.resolve([{ '?column?': 1 }])
  }
  return { $queryRaw: vi.fn(answer), $queryRawUnsafe: vi.fn(answer) }
}

function testContext() {
  return { skip: vi.fn() }
}

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('schema gate opt-out (8.7-UNIT-002)', () => {
  it('names one documented env var', () => {
    expect(SCHEMA_OPT_OUT_ENV).toBe('INTEGRATION_SCHEMA_OPTIONAL')
  })

  it('is set only by the exact value true', () => {
    expect(isSchemaOptional({ INTEGRATION_SCHEMA_OPTIONAL: 'true' })).toBe(true)
  })

  it.each([['1'], ['yes'], ['TRUE'], ['True'], ['true '], [' true'], [''], ['false']])(
    'treats %j as not set',
    (value) => {
      expect(isSchemaOptional({ INTEGRATION_SCHEMA_OPTIONAL: value })).toBe(false)
    }
  )

  it('treats an absent variable as not set', () => {
    expect(isSchemaOptional({})).toBe(false)
  })
})

describe('integration database URL', () => {
  it('prefers INTEGRATION_TEST_DATABASE_URL, then DATABASE_URL', () => {
    vi.stubEnv('INTEGRATION_TEST_DATABASE_URL', 'postgresql://a@h:1/one')
    vi.stubEnv('DATABASE_URL', 'postgresql://b@h:2/two')
    expect(integrationDatabaseUrl()).toBe('postgresql://a@h:1/one')

    vi.stubEnv('INTEGRATION_TEST_DATABASE_URL', undefined)
    expect(integrationDatabaseUrl()).toBe('postgresql://b@h:2/two')
  })
})

describe('schema gate without the opt-out (8.7-UNIT-001, 8.7-UNIT-003)', () => {
  it('runs the suite when every probed table and column resolves', async () => {
    vi.stubEnv('INTEGRATION_SCHEMA_OPTIONAL', undefined)
    const gate = createSchemaGate('gate-ready')

    await gate.probeTables(prismaDouble() as never, ['PresentTable'], {
      PresentTable: ['present_column'],
    })

    const context = testContext()
    expect(gate.ready).toBe(true)
    expect(gate.check(context)).toBe(true)
    expect(context.skip).not.toHaveBeenCalled()
  })

  it('fails on a missing table, naming the table and the suite, with the password redacted', async () => {
    vi.stubEnv('INTEGRATION_SCHEMA_OPTIONAL', undefined)
    vi.stubEnv('INTEGRATION_TEST_DATABASE_URL', URL_WITH_PASSWORD)
    const gate = createSchemaGate('gate-missing-table')

    const failure = await gate
      .probeTables(prismaDouble({ absent: ['AbsentTableZed'] }) as never, [
        'PresentTable',
        'AbsentTableZed',
      ])
      .then(
        () => null,
        (error: unknown) => error as Error
      )

    expect(failure, 'a missing table must fail the suite').toBeInstanceOf(Error)
    expect(failure!.message).toContain('gate-missing-table')
    expect(failure!.message).toContain('AbsentTableZed')
    expect(failure!.message).toContain('db.internal')
    expect(failure!.message).not.toContain(PASSWORD)
    expect(failure!.message).toContain(SCHEMA_OPT_OUT_ENV)
    expect(gate.ready).toBe(false)
  })

  it('fails on a missing column of a present table', async () => {
    vi.stubEnv('INTEGRATION_SCHEMA_OPTIONAL', undefined)
    const gate = createSchemaGate('gate-missing-column')

    await expect(
      gate.probeTables(
        prismaDouble({ absent: ['absent_column_zed'] }) as never,
        ['PresentTable'],
        {
          PresentTable: ['present_column', 'absent_column_zed'],
        }
      )
    ).rejects.toThrow(/absent_column_zed/)
    expect(gate.ready).toBe(false)
  })

  it('fails the same way when the database refuses the connection', async () => {
    vi.stubEnv('INTEGRATION_SCHEMA_OPTIONAL', undefined)
    const gate = createSchemaGate('gate-unreachable')

    await expect(
      gate.probeTables(prismaDouble({ unreachable: true }) as never, ['PresentTable'])
    ).rejects.toThrow(/gate-unreachable/)
    expect(gate.ready).toBe(false)
  })

  it('fails on a custom probe that rejects (Redis, a role, a function)', async () => {
    vi.stubEnv('INTEGRATION_SCHEMA_OPTIONAL', undefined)
    const gate = createSchemaGate('gate-custom')

    await expect(
      gate.probeWith('redis ping', () =>
        Promise.reject(new Error('connect ECONNREFUSED 127.0.0.1:6379'))
      )
    ).rejects.toThrow(/redis ping/)
    expect(gate.ready).toBe(false)
  })

  it('is not ready when one of several probes failed', async () => {
    vi.stubEnv('INTEGRATION_SCHEMA_OPTIONAL', 'true')
    const gate = createSchemaGate('gate-partial')

    await gate.probeTables(prismaDouble() as never, ['PresentTable'])
    await gate.probeWith('redis ping', () =>
      Promise.reject(new Error('connect ECONNREFUSED 127.0.0.1:6379'))
    )

    expect(gate.ready).toBe(false)
  })

  it('throws from check when a probe failed, so a test cannot pass past it', async () => {
    vi.stubEnv('INTEGRATION_SCHEMA_OPTIONAL', undefined)
    const gate = createSchemaGate('gate-check-after-failure')
    await gate
      .probeTables(prismaDouble({ absent: ['AbsentTableZed'] }) as never, [
        'AbsentTableZed',
      ])
      .catch(() => undefined)

    const context = testContext()
    expect(() => gate.check(context)).toThrow(/gate-check-after-failure/)
    expect(context.skip).not.toHaveBeenCalled()
  })

  it('throws from check when no probe ran, so a suite cannot forget its beforeAll', () => {
    const gate = createSchemaGate('gate-never-probed')
    const context = testContext()

    expect(() => gate.check(context)).toThrow(/gate-never-probed/)
    expect(context.skip).not.toHaveBeenCalled()
  })
})

describe('schema gate with the opt-out (8.7-UNIT-002)', () => {
  it('skips every test with a reason instead of passing', async () => {
    vi.stubEnv('INTEGRATION_SCHEMA_OPTIONAL', 'true')
    const gate = createSchemaGate('gate-opted-out')

    await gate.probeTables(prismaDouble({ absent: ['AbsentTableZed'] }) as never, [
      'AbsentTableZed',
    ])

    const context = testContext()
    expect(gate.ready).toBe(false)
    expect(gate.check(context)).toBe(false)
    expect(context.skip).toHaveBeenCalledTimes(1)
    const reason = String(context.skip.mock.calls[0]?.[0] ?? '')
    expect(reason).toContain('gate-opted-out')
    expect(reason).toContain('AbsentTableZed')
  })

  it.each([['1'], ['yes'], ['TRUE']])(
    'still fails with %j, which is not the documented value',
    async (value) => {
      vi.stubEnv('INTEGRATION_SCHEMA_OPTIONAL', value)
      const gate = createSchemaGate(`gate-near-miss-${value}`)

      await expect(
        gate.probeTables(prismaDouble({ absent: ['AbsentTableZed'] }) as never, [
          'AbsentTableZed',
        ])
      ).rejects.toThrow(/AbsentTableZed/)
    }
  )

  it('still runs the suite when the schema is present', async () => {
    vi.stubEnv('INTEGRATION_SCHEMA_OPTIONAL', 'true')
    const gate = createSchemaGate('gate-opted-out-ready')

    await gate.probeTables(prismaDouble() as never, ['PresentTable'])

    const context = testContext()
    expect(gate.check(context)).toBe(true)
    expect(context.skip).not.toHaveBeenCalled()
  })
})

describe('schema gate diagnostics carry no credentials (review finding 6)', () => {
  /*
   * The gate puts the database into thrown errors, warnings and skip reasons, all of which land
   * in CI logs. Only `host:port/database` may appear: never the user, the password, or a query
   * parameter such as Prisma's `sslpassword` for a client certificate.
   */
  const SECRETS = [
    'tester',
    's3cret-pw',
    'p4ss-cert',
    'sslpassword',
    'client.p12',
    'leaked-pw',
  ]
  const URL_WITH_QUERY_SECRET =
    'postgresql://tester:s3cret-pw@db.internal:5432/couture?sslpassword=p4ss-cert&sslcert=/certs/client.p12&connection_limit=9'

  function expectClean(text: string) {
    expect(text).toContain('db.internal:5432/couture')
    for (const secret of SECRETS) {
      expect(text, `diagnostic leaks ${secret}`).not.toContain(secret)
    }
  }

  it('keeps userinfo and query credentials out of the failure message', async () => {
    vi.stubEnv('INTEGRATION_SCHEMA_OPTIONAL', undefined)
    vi.stubEnv('INTEGRATION_TEST_DATABASE_URL', URL_WITH_QUERY_SECRET)
    const gate = createSchemaGate('gate-redaction-failure')

    const failure = await gate
      .probeTables(prismaDouble({ absent: ['AbsentTableZed'] }) as never, [
        'AbsentTableZed',
      ])
      .then(
        () => null,
        (error: unknown) => error as Error
      )

    expect(failure).toBeInstanceOf(Error)
    expectClean(failure!.message)
  })

  it('keeps them out of the opt-out warning and skip reason', async () => {
    vi.stubEnv('INTEGRATION_SCHEMA_OPTIONAL', 'true')
    vi.stubEnv('INTEGRATION_TEST_DATABASE_URL', URL_WITH_QUERY_SECRET)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    try {
      const gate = createSchemaGate('gate-redaction-skip')
      await gate.probeTables(prismaDouble({ absent: ['AbsentTableZed'] }) as never, [
        'AbsentTableZed',
      ])
      const context = testContext()
      gate.check(context)

      expectClean(String(context.skip.mock.calls[0]?.[0] ?? ''))
      expect(warn).toHaveBeenCalled()
      expectClean(warn.mock.calls.map((call) => call.join(' ')).join('\n'))
    } finally {
      warn.mockRestore()
    }
  })

  it('strips a credentialed URL that the driver echoes in its own error', async () => {
    vi.stubEnv('INTEGRATION_SCHEMA_OPTIONAL', undefined)
    vi.stubEnv('INTEGRATION_TEST_DATABASE_URL', URL_WITH_QUERY_SECRET)
    const gate = createSchemaGate('gate-redaction-driver')
    const echoing = {
      $queryRawUnsafe: () =>
        Promise.reject(
          new Error(
            'connect failed for postgresql://tester:leaked-pw@db.internal:5432/couture?sslpassword=p4ss-cert'
          )
        ),
    }

    const failure = await gate.probeTables(echoing, ['PresentTable']).then(
      () => null,
      (error: unknown) => error as Error
    )

    expect(failure).toBeInstanceOf(Error)
    expectClean(failure!.message)
  })
})

describe('schema gate refuses an empty probe (review finding 7)', () => {
  it('rejects a probe with no tables and no columns, with or without the opt-out', async () => {
    for (const optOut of [undefined, 'true']) {
      vi.stubEnv('INTEGRATION_SCHEMA_OPTIONAL', optOut)
      const prisma = prismaDouble()
      const gate = createSchemaGate(`gate-empty-${optOut ?? 'default'}`)

      await expect(gate.probeTables(prisma as never, [])).rejects.toThrow(/no tables/)
      await expect(gate.probeTables(prisma as never, [], {})).rejects.toThrow(/no tables/)
      expect(gate.ready).toBe(false)
      expect(prisma.$queryRawUnsafe).not.toHaveBeenCalled()
    }
  })

  it('still probes a columns-only request', async () => {
    vi.stubEnv('INTEGRATION_SCHEMA_OPTIONAL', undefined)
    const prisma = prismaDouble()
    const gate = createSchemaGate('gate-columns-only')

    await gate.probeTables(prisma as never, [], { PresentTable: ['present_column'] })

    expect(gate.ready).toBe(true)
    expect(prisma.$queryRawUnsafe).toHaveBeenCalledTimes(1)
  })
})
