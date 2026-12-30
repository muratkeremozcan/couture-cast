// What the launcher and the fixtures know about the run's own backend: its database, its Auth
// sessions, its sign-in codes, and what a member left behind.
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import pg from 'pg'
import { createClient } from '@supabase/supabase-js'
import { otpFileName } from '../../scripts/e2e-real-session/auth-primitives.mjs'
import {
  localDatabaseUrl,
  localSupabaseApiUrl,
} from '../../scripts/lib/local-supabase-ports.mjs'
import { story68PublicBuildEnv } from '../../scripts/lib/story68-public-build-env.mjs'
import { readMembers } from './members.mjs'

const require = createRequire(import.meta.url)

/** @param {string} directory the run's private directory, filled by `prepare.mjs` */
export function openBackend(directory) {
  const read = (name) =>
    JSON.parse(fs.readFileSync(path.join(directory, name + '.json'), 'utf8'))
  const manifest = read('resources')
  const env = read('owned-env')
  const database = new URL(localDatabaseUrl())
  database.pathname = '/' + manifest.database
  if (
    manifest.owner !== 'cc68-impl' ||
    !/^tea_community_[a-f0-9]{32}$/.test(manifest.database) ||
    !manifest.createdDatabase ||
    manifest.cleanedAt ||
    env.DATABASE_URL !== database.href ||
    env.SUPABASE_URL !== localSupabaseApiUrl() ||
    JSON.stringify(read('public-build-env')) !==
      JSON.stringify(story68PublicBuildEnv(env.SUPABASE_ANON_KEY))
  )
    throw new Error('invalid_local_backend')

  /** Reads Supabase's own tables. The run's rows are always in its own database. */
  async function supabase(sql, args) {
    const db = new pg.Client({
      connectionString: localDatabaseUrl(),
      connectionTimeoutMillis: 5000,
      statement_timeout: 5000,
    })
    await db.connect()
    try {
      return (await db.query(sql, args)).rows
    } finally {
      await db.end()
    }
  }

  const storedObjects = (userIds) =>
    supabase(
      `SELECT bucket_id, name FROM storage.objects
       WHERE split_part(name, '/', 2) = ANY($1::text[])`,
      [userIds]
    )

  return {
    directory,
    apiBaseUrl: `http://127.0.0.1:${manifest.apiPort}`,
    auth: () => ({
      url: env.SUPABASE_URL,
      anonKey: env.SUPABASE_ANON_KEY,
      serviceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY,
    }),
    /**
     * @template T
     * @param {(prisma: import('@prisma/client').PrismaClient) => Promise<T>} work
     * @returns {Promise<T>}
     */
    async withPrisma(work) {
      const { PrismaClient } = require('@prisma/client')
      const prisma = new PrismaClient({ datasourceUrl: database.href })
      try {
        return await work(prisma)
      } finally {
        await prisma.$disconnect()
      }
    },
    /**
     * When each of the member's Auth sessions began, oldest first.
     * @returns {Promise<number[]>}
     */
    async sessions(authUserId) {
      const rows = await supabase(
        'SELECT created_at FROM auth.sessions WHERE user_id = $1 ORDER BY created_at',
        [authUserId]
      )
      return rows.map((row) => row.created_at.getTime())
    },
    /**
     * The requests the auth proxy answered with 200 since a moment, as `path mode`.
     * @returns {string[]}
     */
    authRequests: (since) =>
      read('auth-observations')
        .filter((row) => row.at >= since && row.status === 200)
        .map((row) => `${row.path} ${row.mode}`),
    /**
     * The member's newest sign-in code since a moment, or undefined while none was issued.
     * @returns {string | undefined}
     */
    signInCode(email, since) {
      const code = path.join(read('auth-harness').otpDir, otpFileName(email))
      if (!fs.existsSync(code)) return undefined
      const { code: value, issuedAt } = JSON.parse(fs.readFileSync(code, 'utf8'))
      return issuedAt >= since && /^\d{6,10}$/.test(value) ? value : undefined
    },
    /** Deletes a member's files. Deleting a garment only asks a worker to do that later. */
    async removeStoredObjects(userId) {
      const { storage } = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
        auth: { persistSession: false, autoRefreshToken: false },
      })
      for (const { bucket_id, name } of await storedObjects([userId])) {
        const { error } = await storage.from(bucket_id).remove([name])
        if (error) throw error
      }
    },
    /**
     * The labels of listed members that still have an Auth user, a stored file or, while the run's
     * database exists, an app user.
     * @returns {Promise<string[]>}
     */
    async leftovers(rows = readMembers(directory)) {
      const ids = rows.flatMap((row) => row.appUserId ?? [])
      const authUsers = await supabase(
        'SELECT email FROM auth.users WHERE email = ANY($1)',
        [rows.map((row) => row.email)]
      )
      const objects = await storedObjects(ids)
      const appUsers = read('resources').cleanedAt
        ? []
        : await this.withPrisma((prisma) =>
            prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true } })
          )
      const left = new Set([
        ...authUsers.map((row) => row.email),
        ...objects.map((row) => row.name.split('/')[1]),
        ...appUsers.map((row) => row.id),
      ])
      return rows
        .filter((row) => left.has(row.email) || left.has(row.appUserId))
        .map((row) => row.label)
    },
    /** Whether the run's database is gone. */
    async databaseRemoved() {
      const rows = await supabase('SELECT 1 FROM pg_database WHERE datname = $1', [
        manifest.database,
      ])
      return rows.length === 0
    },
  }
}
