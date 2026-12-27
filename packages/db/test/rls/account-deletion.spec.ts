// Learning path Step 129: Delete my account.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-129-delete-my-account
// Story 8.17 AC7: a session that is still valid at Supabase reads and writes nothing directly once
// its account deletion is accepted, staff sessions included.
import { randomUUID } from 'node:crypto'
import { describe, expect } from 'vitest'
import { adminPool, scenarioTest, useRlsDatabase, withRole } from './harness.js'

const acceptDeletion = (authUserId: string) =>
  adminPool.query(
    `INSERT INTO public."AccountDeletionRequest"
       ("id", "reference", "auth_user_id", "next_attempt_at", "requested_at", "complete_by")
     VALUES ($1::text, $1::uuid, $2, NOW(), NOW(), NOW())`,
    [randomUUID(), authUserId]
  )

const staffClaims = (sub: string, role: string, appUserId?: string) => ({
  sub,
  role: 'authenticated',
  app_metadata: { app_role: role, ...(appUserId ? { app_user_id: appUserId } : {}) },
})

describe.concurrent('Story 8.17 direct access after an accepted deletion', () => {
  useRlsDatabase()

  scenarioTest(
    '[8.17-RLS-01] denies shared rows to a deleted admin and moderator and to nobody else',
    async ({ scenario: seeded }) => {
      const garments = (claims: Record<string, unknown>) =>
        withRole('authenticated', claims, async (client) => {
          const { rowCount } = await client.query(
            'SELECT 1 FROM public."GarmentItem" WHERE "user_id" = $1',
            [seeded.teenId]
          )
          return rowCount ?? 0
        })
      const profileWrites = (claims: Record<string, unknown>) =>
        withRole('authenticated', claims, async (client) => {
          const { rowCount } = await client.query(
            'UPDATE public."UserProfile" SET "updated_at" = NOW() WHERE "user_id" = $1',
            [seeded.teenId]
          )
          return rowCount ?? 0
        })
      const [admin, moderator, colleague] = [randomUUID(), randomUUID(), randomUUID()]
      const leaving = [
        staffClaims(admin, 'admin'),
        // Names its account in the token, so the binding on `User` is never read.
        staffClaims(moderator, 'moderator', seeded.teenId),
      ]
      for (const claims of leaving) {
        expect(await garments(claims)).toBeGreaterThan(0)
        expect(await profileWrites(claims)).toBe(1)
      }

      await acceptDeletion(admin)
      await acceptDeletion(moderator)
      const denied = async () => {
        for (const claims of leaving) {
          expect(await garments(claims)).toBe(0)
          expect(await profileWrites(claims)).toBe(0)
        }
        expect(await garments(staffClaims(colleague, 'moderator'))).toBeGreaterThan(0)
      }
      try {
        await denied()
        // The deletion completes: the request forgets the identity, and the same tokens live on.
        await adminPool.query(
          `INSERT INTO public."RevokedAuthIdentity" ("auth_user_id", "expires_at")
           SELECT id, NOW() + INTERVAL '1 hour' FROM unnest($1::text[]) AS id`,
          [[admin, moderator]]
        )
        await adminPool.query(
          `UPDATE public."AccountDeletionRequest"
              SET "step" = 'done', "state" = 'complete', "completed_at" = NOW(), "auth_user_id" = NULL
            WHERE "auth_user_id" = ANY($1)`,
          [[admin, moderator]]
        )
        await denied()
      } finally {
        await adminPool.query(
          'DELETE FROM public."RevokedAuthIdentity" WHERE "auth_user_id" = ANY($1)',
          [[admin, moderator]]
        )
        await adminPool.query(
          'DELETE FROM public."AccountDeletionRequest" WHERE "auth_user_id" = ANY($1)',
          [[admin, moderator]]
        )
      }
    }
  )
})
