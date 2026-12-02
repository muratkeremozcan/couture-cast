// Learning path Step 108: Premium state resilience.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-108-premium-state-resilience
import type { PrismaClient } from '@prisma/client'

/**
 * Story CC-8.5 (CodeRabbit review): whether an integration suite's database is here, read once
 * before its tests. The tier's policy (integration/global-setup.ts) lets a suite skip itself in
 * exactly two cases: no database answers at the configured address (the year-ahead unit lane
 * points at an address nothing listens on, on purpose), or the database has not been migrated
 * to the tables the suite reads. Both skips print the original error. Anything else, a refused
 * login or a permission error, is a broken database and fails the suite with that error.
 */
export async function probeIntegrationSchema(
  prisma: Pick<PrismaClient, '$queryRawUnsafe'>,
  suite: string,
  tables: readonly string[]
): Promise<boolean> {
  try {
    for (const table of tables)
      await prisma.$queryRawUnsafe(`SELECT 1 FROM "${table}" LIMIT 1`)
    return true
  } catch (error) {
    const reason = skippableReason(error)
    if (!reason) throw error
    // eslint-disable-next-line no-console
    console.warn(
      `[${suite}] Skipped: ${reason}. Run \`npm run db:migrate\` against INTEGRATION_TEST_DATABASE_URL ` +
        `to execute this suite. Original error: ${firstLine(error)}`
    )
    return false
  }
}

function skippableReason(error: unknown): string | null {
  const message = error instanceof Error ? error.message : String(error)
  if (
    error instanceof Error &&
    error.constructor.name === 'PrismaClientInitializationError' &&
    /database server is running|Can't reach database server/.test(message)
  )
    return 'no integration database answers at the configured address'
  const meta = (error as { code?: string; meta?: { code?: string } }) ?? {}
  if (meta.code === 'P2010' && meta.meta?.code === '42P01')
    return 'the integration database is missing a table this suite reads'
  return null
}

function firstLine(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  return (
    message
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .pop() ?? message
  )
}
