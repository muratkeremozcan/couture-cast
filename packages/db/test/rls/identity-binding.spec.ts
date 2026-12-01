// Learning path Step 104: Email signup and database identity safety.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-104-email-signup-and-database-identity-safety
// Story 8.1 AC5: the RLS identity function binds the app user to the Auth identity.
//
// Before this story `private.current_app_user_id()` fell back to the `User` row whose address
// matched the JWT's verified email, so any Auth identity holding that address became that row.
// The function now resolves the `app_user_id` claim, then the row whose `auth_user_id` equals
// `sub`, then `sub` itself. Plan: _bmad-output/test-artifacts/test-design/
// cc81-email-signup-identity-safety-test-design.md (8.1-RLS-01 to 8.1-RLS-04).
import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  adminPool,
  authUserIdFor,
  buildClaims,
  scenarioTest,
  useRlsDatabase,
  withRole,
} from './harness.js'

/** Calls the function as the database owner with these claims; the result is what every policy sees. */
const currentAppUserId = async (claims: Record<string, unknown>) => {
  const client = await adminPool.connect()
  try {
    await client.query('BEGIN')
    await client.query('SELECT set_config($1, $2, true)', [
      'request.jwt.claims',
      JSON.stringify(claims),
    ])
    const result = await client.query<{ id: string | null }>(
      'SELECT private.current_app_user_id() AS "id"'
    )
    return result.rows[0]?.id ?? null
  } finally {
    await client.query('ROLLBACK').catch(() => undefined)
    client.release()
  }
}

const verifiedClaims = (sub: string, email: string) => ({
  sub,
  email,
  email_verified: true,
  role: 'authenticated',
  app_metadata: { role: 'teen' },
})

describe.concurrent('Story 8.1 RLS identity binding', () => {
  useRlsDatabase()

  scenarioTest(
    '8.1-RLS-01a: a verified email alone does not resolve the row that owns the address',
    async ({ scenario: seeded }) => {
      const stranger = randomUUID()
      const claims = verifiedClaims(stranger, seeded.teenEmail)

      expect(await currentAppUserId(claims)).toBe(stranger)

      await withRole('authenticated', claims, async (client) => {
        const garments = await client.query(
          'SELECT "id" FROM public."GarmentItem" WHERE "user_id" = $1',
          [seeded.teenId]
        )
        expect(garments.rows).toHaveLength(0)
        const profile = await client.query(
          'SELECT "id" FROM public."UserProfile" WHERE "user_id" = $1',
          [seeded.teenId]
        )
        expect(profile.rows).toHaveLength(0)
      })
    }
  )

  scenarioTest(
    '8.1-RLS-01b: a sub bound to one row wins over a verified email naming another row',
    async ({ scenario: seeded }) => {
      const claims = verifiedClaims(
        authUserIdFor(seeded.otherTeenEmail),
        seeded.teenEmail
      )

      expect(await currentAppUserId(claims)).toBe(seeded.otherTeenId)

      await withRole('authenticated', claims, async (client) => {
        const garments = await client.query(
          'SELECT "id" FROM public."GarmentItem" WHERE "user_id" = $1',
          [seeded.teenId]
        )
        expect(garments.rows).toHaveLength(0)
      })
    }
  )

  scenarioTest(
    '8.1-RLS-01c: a sub that is not a UUID resolves to itself without raising inside a policy',
    async ({ scenario: seeded }) => {
      const claims = verifiedClaims('not-a-uuid', seeded.teenEmail)

      expect(await currentAppUserId(claims)).toBe('not-a-uuid')

      await withRole('authenticated', claims, async (client) => {
        const garments = await client.query(
          'SELECT "id" FROM public."GarmentItem" WHERE "user_id" = $1',
          [seeded.teenId]
        )
        expect(garments.rows).toHaveLength(0)
      })
    }
  )

  scenarioTest(
    '8.1-RLS-02: the bound sub resolves its own row and reads its own data',
    async ({ scenario: seeded }) => {
      expect(await currentAppUserId(buildClaims(seeded.teenEmail, 'teen'))).toBe(
        seeded.teenId
      )

      await withRole(
        'authenticated',
        buildClaims(seeded.teenEmail, 'teen'),
        async (client) => {
          const garments = await client.query(
            'SELECT "id" FROM public."GarmentItem" WHERE "user_id" = $1',
            [seeded.teenId]
          )
          expect(garments.rows.length).toBeGreaterThan(0)
        }
      )
    }
  )

  scenarioTest(
    '8.1-RLS-03: the app_user_id claim still wins over the bound sub',
    async ({ scenario: seeded }) => {
      expect(
        await currentAppUserId({
          ...buildClaims(seeded.teenEmail, 'teen'),
          app_user_id: seeded.otherTeenId,
        })
      ).toBe(seeded.otherTeenId)
      expect(
        await currentAppUserId({
          ...buildClaims(seeded.teenEmail, 'teen'),
          app_metadata: { role: 'teen', app_user_id: seeded.otherTeenId },
        })
      ).toBe(seeded.otherTeenId)
    }
  )

  it('8.1-RLS-04: the function body no longer reads an email claim', async () => {
    const result = await adminPool.query<{ definition: string }>(
      'SELECT pg_get_functiondef(\'private.current_app_user_id()\'::regprocedure) AS "definition"'
    )
    const definition = result.rows[0]?.definition ?? ''
    expect(definition).toContain('auth_user_id')
    expect(definition.toLowerCase()).not.toContain('email')
  })
})
