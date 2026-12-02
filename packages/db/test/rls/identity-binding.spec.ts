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
  expectPermissionDenied,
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

  // Review finding 1: Supabase grants client roles default privileges on public tables and
  // "User" had no RLS, so the public anon key could have rewritten auth_user_id over PostgREST.
  scenarioTest(
    '8.1-RLS-05: no client role reads or writes "User", its binding included',
    async ({ scenario: seeded }) => {
      const attempts: [string, unknown[]][] = [
        [
          'SELECT "id", "auth_user_id" FROM public."User" WHERE "id" = $1',
          [seeded.teenId],
        ],
        [
          'UPDATE public."User" SET "auth_user_id" = $1 WHERE "id" = $2',
          ['attacker-identity', seeded.otherTeenId],
        ],
        [
          'INSERT INTO public."User" ("id", "email", "auth_user_id", "updated_at") VALUES ($1, $2, $3, NOW())',
          [
            `forged-${randomUUID()}`,
            `forged-${randomUUID()}@synthetic.test`,
            'attacker-identity',
          ],
        ],
        ['DELETE FROM public."User" WHERE "id" = $1', [seeded.otherTeenId]],
      ]
      for (const [role, claims] of [
        ['anon', null],
        ['authenticated', buildClaims(seeded.teenEmail, 'teen')],
        ['authenticated', buildClaims(seeded.guardianFullAccessEmail, 'guardian')],
      ] as const)
        await withRole(role, claims, async (client) => {
          for (const [sql, params] of attempts)
            await expectPermissionDenied(client, sql, params)
        })

      const rows = await adminPool.query<{ id: string; auth_user_id: string | null }>(
        'SELECT "id", "auth_user_id" FROM public."User" WHERE "id" = ANY($1)',
        [[seeded.teenId, seeded.otherTeenId]]
      )
      expect(
        Object.fromEntries(rows.rows.map((row) => [row.id, row.auth_user_id]))
      ).toEqual({
        [seeded.teenId]: authUserIdFor(seeded.teenEmail),
        [seeded.otherTeenId]: authUserIdFor(seeded.otherTeenEmail),
      })
      // The binding still resolves for the policies through the SECURITY DEFINER function.
      expect(await currentAppUserId(buildClaims(seeded.teenEmail, 'teen'))).toBe(
        seeded.teenId
      )
    }
  )

  it('8.1-RLS-06: "User" has row level security on and no client grant', async () => {
    const rls = await adminPool.query<{ relrowsecurity: boolean }>(
      'SELECT relrowsecurity FROM pg_class WHERE oid = \'public."User"\'::regclass'
    )
    expect(rls.rows[0]?.relrowsecurity).toBe(true)
    const grants = await adminPool.query<{ grantee: string; privilege_type: string }>(
      `SELECT grantee, privilege_type FROM information_schema.role_table_grants
       WHERE table_schema = 'public' AND table_name = 'User'
         AND grantee IN ('PUBLIC', 'anon', 'authenticated')`
    )
    expect(grants.rows).toEqual([])
  })

  // Review B1 and B2 (AC8): a password set on the identity before its owner confirmed the
  // address can mint a session whose amr lists only `password`; it never resolves the binding.
  scenarioTest(
    '8.1-RLS-07: a password-only session does not resolve the bound row',
    async ({ scenario: seeded }) => {
      const base = buildClaims(seeded.teenEmail, 'teen')
      const password = { ...base, amr: [{ method: 'password', timestamp: 1 }] }

      expect(await currentAppUserId(password)).toBe(base.sub)
      await withRole('authenticated', password, async (client) => {
        const garments = await client.query(
          'SELECT "id" FROM public."GarmentItem" WHERE "user_id" = $1',
          [seeded.teenId]
        )
        expect(garments.rows).toHaveLength(0)
      })
      // An empty amr proves nothing either.
      expect(await currentAppUserId({ ...base, amr: [] })).toBe(base.sub)

      // Email code, a code after a password, and a token with no amr (the harness default)
      // all resolve the member.
      for (const amr of [
        [{ method: 'otp', timestamp: 1 }],
        [
          { method: 'password', timestamp: 1 },
          { method: 'otp', timestamp: 2 },
        ],
      ])
        expect(await currentAppUserId({ ...base, amr })).toBe(seeded.teenId)
      expect(await currentAppUserId(base)).toBe(seeded.teenId)

      // A role alone exempts nothing: password claims above already carry app_metadata.role.
      // A service-set app_user_id wins before the binding is read, so it still resolves.
      expect(
        await currentAppUserId({
          ...password,
          app_metadata: { role: 'moderator', app_role: 'moderator' },
        })
      ).toBe(base.sub)
      expect(
        await currentAppUserId({
          ...password,
          app_metadata: { role: 'teen', app_user_id: seeded.teenId },
        })
      ).toBe(seeded.teenId)

      // Operators provision some identities with a password on purpose.
      expect(
        await currentAppUserId({
          ...password,
          app_metadata: { role: 'teen', provisioned_by: 'couturecast-ops' },
        })
      ).toBe(seeded.teenId)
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
