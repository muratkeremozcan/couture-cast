// What the launcher and the fixtures know about the run's own backend: its database, its Auth
// sessions, its sign-in codes, and what a member left behind.
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import pg from 'pg'
import { createClient } from '@supabase/supabase-js'
import { otpFileName } from '../../scripts/e2e-real-session/auth-primitives.mjs'
import {
  extractSignInCode,
  readMailpitCode,
} from '../../scripts/lib/guest-preview-conversion.mjs'
import {
  localDatabaseUrl,
  localMailpitUrl,
  localSupabaseApiUrl,
} from '../../scripts/lib/local-supabase-ports.mjs'
import { story68PublicBuildEnv } from '../../scripts/lib/story68-public-build-env.mjs'
import { cleanupFetch } from '../../scripts/lib/cleanup-fetch.mjs'
import { deleteAuthUser } from '../../scripts/lib/verified-signup.mjs'
import { ownership } from './ownership.mjs'
import { guestAddresses, recordCode } from './owned.mjs'

const require = createRequire(import.meta.url)

/**
 * The code in one of the auth proxy's files if it was issued between a moment and now. A file the
 * proxy is still writing reads as no code yet.
 */
export function readCode(file, since, now = Date.now()) {
  try {
    const { code, issuedAt } = JSON.parse(fs.readFileSync(file, 'utf8'))
    const fresh = issuedAt >= since && issuedAt <= now
    return fresh && /^\d{6,10}$/.test(code) ? code : undefined
  } catch {
    return undefined
  }
}

/**
 * @param {string} directory the run's private directory, filled by `prepare.mjs`
 * @param {{ ended?: boolean }} [options] `ended` also opens a run whose database is gone
 */
export function openBackend(directory, { ended = false } = {}) {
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
    (manifest.cleanedAt && !ended) ||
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

  const ids = (rows, ...kinds) =>
    rows.filter((row) => kinds.includes(row.kind)).map((row) => row.id)

  /** Stored files at a recorded path, or under the id of a recorded member or post. */
  const storedFiles = (rows) =>
    supabase(
      `SELECT bucket_id AS bucket, name AS id FROM storage.objects
       WHERE name = ANY($1::text[]) OR split_part(name, '/', 2) = ANY($2::text[])`,
      [ids(rows, 'file'), ids(rows, 'user', 'post')]
    )
  const authUsers = (rows) =>
    supabase(
      'SELECT id::text, email FROM auth.users WHERE id::text = ANY($1) OR lower(email) = ANY($2)',
      [ids(rows, 'auth'), ids(rows, 'address')]
    )
  const auth = () => ({
    url: env.SUPABASE_URL,
    anonKey: env.SUPABASE_ANON_KEY,
    serviceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY,
  })
  async function removeFile({ bucket, id }) {
    const { storage } = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: cleanupFetch },
    })
    const { error } = await storage.from(bucket).remove([id])
    if (error) throw new Error(`file_not_removed: ${error.message}`)
  }
  const databaseExists = async () => {
    const rows = await supabase('SELECT 1 FROM pg_database WHERE datname = $1', [
      manifest.database,
    ])
    return rows.length === 1
  }

  /**
   * @template T
   * @param {(prisma: import('@prisma/client').PrismaClient) => Promise<T>} work
   * @returns {Promise<T>}
   */
  async function withPrisma(work) {
    const { PrismaClient } = require('@prisma/client')
    const prisma = new PrismaClient({ datasourceUrl: database.href })
    try {
      return await work(prisma)
    } finally {
      await prisma.$disconnect()
    }
  }

  return {
    directory,
    apiBaseUrl: `http://127.0.0.1:${manifest.apiPort}`,
    auth,
    withPrisma,
    /**
     * The Auth sessions of a member, oldest first. Throws unless the Auth user, its address and
     * the app user still belong together.
     * @param {{ authUserId: string, email: string, userId: string }} member
     * @returns {Promise<{ id: string, createdAt: number }[]>}
     */
    async sessions(member) {
      const users = await supabase(
        `SELECT email, raw_app_meta_data->>'app_user_id' AS app_user_id
         FROM auth.users WHERE id = $1`,
        [member.authUserId]
      )
      const bound = await withPrisma((prisma) =>
        prisma.user.findMany({
          where: { auth_user_id: member.authUserId },
          select: { id: true, email: true },
        })
      )
      if (
        users.length !== 1 ||
        users[0].email !== member.email ||
        (users[0].app_user_id ?? member.userId) !== member.userId ||
        bound.length !== 1 ||
        bound[0].id !== member.userId ||
        bound[0].email !== member.email
      )
        throw new Error('identity_unproven')
      const rows = await supabase(
        'SELECT id::text, created_at FROM auth.sessions WHERE user_id = $1 ORDER BY created_at',
        [member.authUserId]
      )
      return rows.map((row) => ({ id: row.id, createdAt: row.created_at.getTime() }))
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
      return readCode(code, since)
    },
    /**
     * The code local Auth mailed to a new address, read from Mailpit.
     * @returns {Promise<string>}
     */
    mailedCode: (email, sinceMs) =>
      readMailpitCode({ mailpitUrl: localMailpitUrl(), email, sinceMs }),
    /** Lists every code mailed to an address of this run, read by a test or not. */
    async recordMailedCodes() {
      const read = async (route) => {
        const response = await cleanupFetch(`${localMailpitUrl()}/api/v1/${route}`)
        if (!response.ok) throw new Error(`mailpit_unreadable: ${response.status}`)
        return response.json()
      }
      for (const email of guestAddresses(directory)) {
        const query = encodeURIComponent(`to:"${email}"`)
        for (const { ID } of (await read(`search?query=${query}`)).messages) {
          const { Text, HTML } = await read(`message/${ID}`)
          const code = extractSignInCode(`${Text ?? ''}\n${HTML ?? ''}`)
          if (code) recordCode(directory, code)
        }
      }
    },
    databaseExists,
    ...ownership({
      authUsers,
      files: storedFiles,
      databaseExists,
      withPrisma,
      removeAuthUser: (id) => deleteAuthUser(auth(), id, { fetchImpl: cleanupFetch }),
      removeFile,
    }),
  }
}
